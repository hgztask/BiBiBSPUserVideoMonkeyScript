import video_zoneData from "../../config/video_zoneData.ts"
import {eventEmitter} from "../EventEmitter.ts"
import {bilibiliEncoder} from "../BilibiliEncoder.ts"
import type {
    BarrageRule,
    BarrageBlockingResult,
    AttentionResult,
    VideoStat,
    VideoInfo,
    UserInfo,
    FetchVideoInfoResult,
    ReplyBoxResult,
    DanmakuViewResult,
} from "@/types/http";
import {parseDanmakuViewMeta} from "./dmViewProto.ts";

/** 请求获取B站弹幕屏蔽词，过滤掉type=2的用户屏蔽规则 */
const fetchGetBarrageBlockingWords = (): Promise<BarrageBlockingResult> => {
    return new Promise((resolve, reject) => {
        fetch('https://api.bilibili.com/x/dm/filter/user', {
            credentials: 'include'
        })
            .then(response => response.json())
            .then(({code, data, message}: { code: number; data: any; message: string }) => {
                if (code !== 0) {
                    reject({state: false, msg: `请求相应内容失败：msg=${message} code=` + code})
                    return
                }
                const {rule} = data
                const list: BarrageRule[] = []
                for (let r of rule) {
                    const {type, filter, ctime} = r
                    if (type === 2) {
                        continue
                    }
                    list.push({type, filter, ctime})
                }
                resolve({state: true, data, list, msg: '获取成功'})
            })
    })
}

/** 请求获取用户关注信息，返回对方与当前用户的关注关系 */
const fetchGetAttentionInfo = (uid: string | number): Promise<AttentionResult> => {
    return new Promise((resolve, reject) => {
        fetch('https://api.bilibili.com/x/space/acc/relation?mid=' + uid, {credentials: 'include'}
        ).then(response => response.json())
            .then(data => {
                if (data.code === 0) {
                    resolve({state: true, data: data.data, msg: '获取成功'})
                }
                reject({state: false, data, msg: '获取失败'})
            }).catch(error => {
            reject({state: false, msg: '请求失败', error})
        })

    })
}

/** 通过BV号发起网络请求获取视频详情，包含视频信息、用户信息、标签等完整数据 */
const fetchGetVideoInfo = async (bvId: string): Promise<FetchVideoInfoResult> => {
    const response = await fetch(`https://api.bilibili.com/x/web-interface/view/detail?bvid=${bvId}`)
    if (response.status !== 200) {
        eventEmitter.send('请求获取视频信息失败', response, bvId)
        return {state: false, msg: '网络请求失败', data: response as any}
    }
    const {code, data, message} = await response.json()
    const defData: FetchVideoInfoResult = {state: false, msg: '默认失败信息'}
    if (code !== 0) {
        defData.msg = message
        return defData
    }
    defData.state = true
    defData.msg = '获取成功'
    const {
        View: {
            staff,
            cid,
            tname,
            tname_v2,
            desc,
            pubdate,
            ctime,
            copyright,
            is_upower_exclusive,
            duration,
            dimension,
            stat: {
                view,
                danmaku,
                reply,
                favorite,
                coin,
                share,
                like
            },
            argue_info: {
                argue_msg
            },
        }, Card: {
            follower,
            like_num,
            archive_count,
            following,
            article_count, card: {
                friend,
                mid: uid,
                name,
                sex, level_info: {
                    current_level
                },
                pendant,
                nameplate,
                Official,
                official_verify,
                vip,
                sign,
                is_senior_member
            }
        }, Tags,
        participle
    } = data

    const videoInfo: VideoInfo = {
        staff,
        cid,
        tname,
        tname_v2,
        desc,
        pubdate,
        ctime,
        copyright,
        is_upower_exclusive,
        duration,
        view,
        danmaku,
        reply,
        favorite,
        coin,
        share,
        participle,
        dimension,
        like,
        argue_msg,
    }

    const userInfo: UserInfo = {
        follower,
        friend,
        like_num,
        archive_count,
        article_count,
        Official,
        official_verify,
        vip,
        uid: parseInt(uid),
        name,
        sex,
        current_level,
        pendant,
        nameplate,
        following,
        sign,
        is_senior_member
    }
    let tags: string[] = []
    for (let tag of Tags) {
        tags.push(tag['tag_name'])
    }
    tags.unshift(tname, tname_v2)
    const findKey = video_zoneData.findKey(tname)
    if (findKey) {
        tags.unshift(findKey)
    }
    tags = tags.filter(tag => tag)
    defData.data = {videoInfo, userInfo, tags}
    return defData
}

/** 请求获取视频评论区输入框描述信息，用于判断评论限制类型 */
const fetchGetVideoReplyBoxDescription = async (bv: string): Promise<ReplyBoxResult> => {
    const avid = bilibiliEncoder.bv2av(bv)
    return new Promise((resolve, reject) => {
        fetch(`https://api.bilibili.com/x/v2/reply/subject/description?oid=${avid}&type=1`, {credentials: 'include'}
        ).then(response => response.json()).then(res => {
            try {
                const {data, code, message} = res
                const {child_text, disabled = false} = data['base']['input']
                if (code !== 0) {
                    reject({state: false, message})
                    return
                }
                resolve({state: true, message, childText: child_text, disabled})
            } catch (e) {
                reject({state: false, e})
            }
        }).catch(e => {
            reject({state: false, e})
        })
    })
}

/** 通过bv号获取视频第一P的cid，用于旧缓存缺少cid时兜底 */
const fetchGetVideoFirstCid = async (bv: string): Promise<number | null> => {
    try {
        const response = await fetch(`https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(bv)}`)
        if (response.status !== 200) return null
        const {code, data} = await response.json()
        if (code !== 0 || !Array.isArray(data) || data.length === 0) return null
        const cid = Number(data[0]?.cid)
        return Number.isFinite(cid) && cid > 0 ? cid : null
    } catch {
        return null
    }
}

/**
 * 请求视频弹幕元数据，判断UP主是否关闭了弹幕（禁止发送）
 * @param bv {string} 视频bv号
 * @param cid {number} 视频cid（第一P），缺省时通过分P接口获取，兼容旧缓存
 */
const fetchGetVideoDanmakuState = async (bv: string, cid?: number): Promise<DanmakuViewResult> => {
    let videoCid = cid
    if (typeof videoCid !== 'number' || videoCid <= 0) {
        const resolvedCid = await fetchGetVideoFirstCid(bv)
        if (resolvedCid === null) return {state: false, message: '获取视频cid失败'}
        videoCid = resolvedCid
    }
    try {
        const response = await fetch(`https://api.bilibili.com/x/v2/dm/web/view?type=1&oid=${videoCid}`, {credentials: 'include'})
        if (response.status !== 200) {
            return {state: false, message: `网络请求失败，状态码：${response.status}`}
        }
        const contentType = response.headers.get('content-type') ?? ''
        if (contentType.includes('json')) {
            const res = await response.json()
            return {state: false, message: res?.message || `接口返回错误，code=${res?.code}`}
        }
        const meta = parseDanmakuViewMeta(await response.arrayBuffer())
        if (meta === null) return {state: false, message: '弹幕元数据解析失败'}
        return {state: true, message: '获取成功', disabled: meta.state === 1}
    } catch {
        return {state: false, message: '请求失败'}
    }
}

/** 通过uid请求用户信息（昵称、等级），无效uid或请求失败返回 null */
const userInfoCache = new Map<string, { uid: string, name: string, level: number } | null>();
const fetchUserInfoByMid = async (mid: string | number): Promise<{ uid: string, name: string, level: number } | null> => {
    const uid = String(mid);
    if (userInfoCache.has(uid)) return userInfoCache.get(uid) ?? null;
    try {
        const response = await fetch(`https://api.bilibili.com/x/web-interface/card?mid=${uid}`, {credentials: 'include'})
        const {code, data} = await response.json()
        const cardMid = data?.card?.mid;
        if (code !== 0 || !data?.card?.name || (cardMid !== undefined && String(cardMid) !== uid)) {
            userInfoCache.set(uid, null);
            return null;
        }
        const userInfo = {
            uid,
            name: data.card.name,
            level: data.card.level_info?.current_level ?? -1,
        };
        userInfoCache.set(uid, userInfo);
        return userInfo;
    } catch {
        return null
    }
}

declare global {
    interface Window {
        fetchGetVideoInfo: typeof fetchGetVideoInfo
        fetchGetVideoReplyBoxDescription: typeof fetchGetVideoReplyBoxDescription
        fetchGetVideoDanmakuState: typeof fetchGetVideoDanmakuState
    }
}

window.fetchGetVideoInfo = fetchGetVideoInfo
window.fetchGetVideoReplyBoxDescription = fetchGetVideoReplyBoxDescription
window.fetchGetVideoDanmakuState = fetchGetVideoDanmakuState

export default {
    fetchGetVideoInfo,
    fetchGetBarrageBlockingWords,
    fetchGetAttentionInfo,
    fetchUserInfoByMid,
    fetchGetVideoReplyBoxDescription,
    fetchGetVideoDanmakuState
}
