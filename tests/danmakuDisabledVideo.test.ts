import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {parseDanmakuViewMeta} from "../src/web/core/http/dmViewProto.ts";

/**
 * 弹幕元数据解析与弹幕关闭状态请求测试：
 * x/v2/dm/web/view 返回 protobuf，字段 1 state 为 1 表示 UP 主已关闭弹幕。
 */

const gmStore = new Map<string, unknown>();

beforeEach(() => {
    gmStore.clear();
    vi.stubGlobal("GM_getValue", (key: string, def: unknown) => gmStore.has(key) ? gmStore.get(key) : def);
    vi.stubGlobal("GM_setValue", (key: string, value: unknown) => gmStore.set(key, value));
});

const toBytes = (bytes: number[]): Uint8Array => Uint8Array.from(bytes);

/** 构造一个 protobuf 二进制响应 */
const protoResponse = (bytes: number[]) => ({
    status: 200,
    headers: {get: () => "application/octet-stream"},
    arrayBuffer: async () => toBytes(bytes).buffer,
});

describe("弹幕元数据 protobuf 解析", () => {
    it("字段1为1时表示禁止弹幕", () => {
        expect(parseDanmakuViewMeta(toBytes([0x08, 0x01]))).toEqual({state: 1});
    });

    it("字段1缺省时表示开放弹幕", () => {
        expect(parseDanmakuViewMeta(toBytes([]))).toEqual({state: 0});
        expect(parseDanmakuViewMeta(toBytes([0x22, 0x02, 0x08, 0x00]))).toEqual({state: 0});
    });

    it("跳过未知字段后仍能读取state", () => {
        expect(parseDanmakuViewMeta(toBytes([0x20, 0x01, 0x08, 0x01]))).toEqual({state: 1});
    });

    it("数据损坏或长度越界时返回null", () => {
        expect(parseDanmakuViewMeta(toBytes([0x08, 0x80]))).toBeNull();
        expect(parseDanmakuViewMeta(toBytes([0x12, 0x05, 0x01]))).toBeNull();
    });
});

describe("fetchGetVideoDanmakuState", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it("state=1时返回disabled", async () => {
        const fetchMock = vi.fn().mockResolvedValue(protoResponse([0x08, 0x01]));
        vi.stubGlobal("fetch", fetchMock);
        const {default: bFetch} = await import("../src/web/core/http/bFetch.ts");
        const res = await bFetch.fetchGetVideoDanmakuState("BV1vm4f6bETN", 41479966374);
        expect(res.state).toBe(true);
        expect(res.disabled).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("state=0时返回未禁用", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(protoResponse([])));
        const {default: bFetch} = await import("../src/web/core/http/bFetch.ts");
        const res = await bFetch.fetchGetVideoDanmakuState("BV1xx411c7mD", 62131);
        expect(res.state).toBe(true);
        expect(res.disabled).toBe(false);
    });

    it("缺少cid时通过分P接口兜底获取", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({
                status: 200,
                headers: {get: () => "application/json"},
                json: async () => ({code: 0, data: [{cid: 41479966374}]}),
            })
            .mockResolvedValueOnce(protoResponse([0x08, 0x01]));
        vi.stubGlobal("fetch", fetchMock);
        const {default: bFetch} = await import("../src/web/core/http/bFetch.ts");
        const res = await bFetch.fetchGetVideoDanmakuState("BV1vm4f6bETN");
        expect(res.disabled).toBe(true);
        expect(fetchMock).toHaveBeenNthCalledWith(1, expect.stringContaining("/x/player/pagelist?bvid=BV1vm4f6bETN"));
        expect(fetchMock).toHaveBeenNthCalledWith(2, expect.stringContaining("oid=41479966374"), expect.anything());
    });

    it("接口返回JSON错误时放行", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            status: 200,
            headers: {get: () => "application/json; charset=utf-8"},
            json: async () => ({code: -101, message: "账号未登录"}),
        }));
        const {default: bFetch} = await import("../src/web/core/http/bFetch.ts");
        const res = await bFetch.fetchGetVideoDanmakuState("BV1xx411c7mD", 62131);
        expect(res.state).toBe(false);
        expect(res.message).toBe("账号未登录");
    });

    it("请求队列把cid传给弹幕状态请求", async () => {
        const fetchMock = vi.fn().mockResolvedValue(protoResponse([0x08, 0x01]));
        vi.stubGlobal("fetch", fetchMock);
        const {default: bvRequestQueue} = await import("../src/web/core/http/bvRequestQueue.ts");
        const res = await bvRequestQueue.videoDanmakuStateRequestQueue.addBv("BV1vm4f6bETN", 41479966374);
        expect(res.state).toBe(true);
        expect(res.disabled).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("oid=41479966374"), expect.anything());
    });
});
