import {afterEach, describe, expect, it, vi} from "vitest";

/**
 * bFetch 默认导出回归测试：
 * bvRequestQueue 通过默认导出对象调用请求函数，函数漏导出会在运行时变成 undefined，
 * 导致评论限制类开关静默失效。
 */
describe("bFetch 默认导出", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it("包含评论输入框描述与弹幕状态请求函数", async () => {
        const {default: bFetch} = await import("../src/web/core/http/bFetch.ts");
        expect(typeof bFetch.fetchGetVideoReplyBoxDescription).toBe("function");
        expect(typeof bFetch.fetchGetVideoDanmakuState).toBe("function");
    });
});
