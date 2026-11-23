import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

/**
 * 视频播放页「屏蔽标签」按钮开关回归测试：
 * 开关开启时不应插入按钮；关闭时插入且 hover 显示；运行中切换开关后 hover 不再显示。
 */

const gmStore = new Map<string, unknown>();

/** 打桩 GM 全局：未设置的键返回调用方传入的默认值 */
const stubGmGlobals = (): void => {
    vi.stubGlobal("GM_getValue", (key: string, def: unknown) =>
        gmStore.has(key) ? gmStore.get(key) : def
    );
    vi.stubGlobal("GM_setValue", (key: string, value: unknown): void => {
        gmStore.set(key, value);
    });
    vi.stubGlobal("GM_deleteValue", (key: string): void => {
        gmStore.delete(key);
    });
};

/** 构造视频播放页标签栏结构，返回标签容器 */
const buildTagContainer = (): HTMLElement => {
    document.body.innerHTML = `
        <div id="biliMainHeader"><div id="nav-searchform"></div></div>
        <div class="video-tag-container"><div class="tag-list"></div></div>
    `;
    return document.querySelector('.video-tag-container') as HTMLElement;
};

/** 动态导入，保证在 GM 打桩之后加载模块 */
const importPlayCommon = async () => {
    const mod = await import("../src/web/pages/video/playCommon.ts");
    return mod.default;
};

beforeEach(() => {
    gmStore.clear();
    stubGmGlobals();
    document.body.innerHTML = '';
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe("视频播放页「屏蔽标签」按钮开关", () => {
    it("开关开启时不插入按钮", async () => {
        gmStore.set('hide_tag_shield_button_gm', true);
        const playCommon = await importPlayCommon();
        buildTagContainer();

        await playCommon.insertTagShieldButton();

        expect(document.querySelector('.gz_tag_shield_button')).toBeNull();
    });

    it("开关关闭时插入按钮，hover 显示、移出隐藏，重复调用不重复插入", async () => {
        const playCommon = await importPlayCommon();
        const container = buildTagContainer();

        await playCommon.insertTagShieldButton();
        await playCommon.insertTagShieldButton();

        const buttons = document.querySelectorAll('.gz_tag_shield_button');
        expect(buttons).toHaveLength(1);
        const button = buttons[0] as HTMLButtonElement;
        expect(button.textContent).toBe('屏蔽标签');
        expect(button.style.display).toBe('none');

        container.dispatchEvent(new Event('mouseover'));
        expect(button.style.display).toBe('');

        container.dispatchEvent(new Event('mouseout'));
        expect(button.style.display).toBe('none');
    });

    it("运行中开启开关后 hover 不再显示按钮", async () => {
        const playCommon = await importPlayCommon();
        const container = buildTagContainer();
        await playCommon.insertTagShieldButton();
        const button = document.querySelector('.gz_tag_shield_button') as HTMLButtonElement;

        // 模拟面板开关：写入 GM 并隐藏已插入按钮
        gmStore.set('hide_tag_shield_button_gm', true);
        button.style.display = 'none';
        container.dispatchEvent(new Event('mouseover'));

        expect(button.style.display).toBe('none');
    });
});
