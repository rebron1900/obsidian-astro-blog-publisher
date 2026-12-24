import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 0.1.3 回归守卫：弹窗宽度必须写在 .modal 外壳上，内层 .modal-content 不得写死宽度，
 * 否则内容会溢出 Obsidian 默认窄框被裁切、并出现横向滚动条（1900 实机截图问题）。 */
const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');

function rule(selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css);
    return match ? match[2] : '';
}

describe('弹窗宽度写在外壳 .modal 上（防右侧裁切）', () => {
    const cases: Array<[string, string, number]> = [
        ['abp-modal-wide', '--dialog-width', 1080],
        ['abp-modal-cards', '--dialog-width', 1080],
        ['abp-modal-form', '--dialog-width', 600]
    ];

    for (const [modifier, variable, px] of cases) {
        it(`.modal.${modifier} 同时设置 ${variable} 与 width/min/max`, () => {
            const body = rule(`.modal.${modifier}`);
            expect(body).toContain(`${variable}: min(${px}px, 92vw)`);
            expect(body).toContain(`width: min(${px}px, 92vw)`);
            expect(body).toContain('max-width: 92vw');
            expect(body).toContain('--dialog-max-width: 92vw');
            expect(body).toContain('box-sizing: border-box');
        });
    }

    it('不再把 600/880/1080px 写到 .abp-modal-* .modal-content 上', () => {
        expect(css).not.toMatch(/\.abp-modal-(wide|cards|form)\s+\.modal-content\s*\{[^}]*width:\s*min\(/);
    });

    it('.modal.abp-modal .modal-content 改为跟随外壳宽度', () => {
        const body = rule('.modal.abp-modal .modal-content');
        expect(body).toContain('width: 100%');
        expect(body).toContain('max-width: 100%');
        expect(body).toContain('min-width: 0');
    });

    it('输入控件与主要区块可收缩，不会撑出横向滚动条', () => {
        const controls = rule('.abp-modal input,');
        expect(controls).toBe('');
        const inputRule = /\.abp-modal input,\s*\n\.abp-modal select,[\s\S]*?\{([^}]*)\}/.exec(css);
        expect(inputRule).not.toBeNull();
        expect(inputRule?.[1]).toContain('box-sizing: border-box');
        expect(inputRule?.[1]).toContain('max-width: 100%');
        expect(inputRule?.[1]).toContain('min-width: 0');

        const blocks = /\.abp-modal \.abp-modal-head,[\s\S]*?\{([^}]*)\}/.exec(css);
        expect(blocks).not.toBeNull();
        expect(blocks?.[1]).toContain('max-width: 100%');
        expect(blocks?.[1]).toContain('min-width: 0');
    });

    it('卡片选择器改为左筛右两列：与照片选择器同宽 1080px 的双栏布局', () => {
        const layout = rule('.abp-cards-layout');
        expect(layout).toContain('display: grid');
        expect(layout).toContain('grid-template-columns: minmax(220px, 260px) minmax(0, 1fr)');
        expect(layout).toContain('height: min(66vh, 620px)');
        const right = rule('.abp-cards-right');
        expect(right).toContain('display: flex');
        expect(right).toContain('flex-direction: column');
        expect(right).toContain('min-height: 0');
        const list = rule('.abp-card-list');
        expect(list).toContain('display: grid');
        expect(list).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
        expect(list).toContain('grid-auto-rows: max-content');
        expect(list).toContain('overflow: auto');
        expect(list).toContain('align-content: start');
        const filters = rule('.abp-cards-filters');
        expect(filters).toContain('flex-direction: column');
        expect(filters).toContain('overflow: auto');
    });

    it('窄屏 <=720px 双栏退化为单列上下堆叠', () => {
        const media = /@media \(max-width: 720px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
        expect(media).toMatch(/\.abp-cards-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
        expect(media).toMatch(/\.abp-card-list\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
    });

    it('预览「编辑」按钮固定在右上角，标题/照片头部留出右侧内边距不被遮挡', () => {
        const btn = rule('.abp-preview-edit-btn');
        expect(btn).toContain('position: absolute');
        expect(btn).toContain('top: 0.45rem');
        expect(btn).toContain('right: 0.45rem');
        expect(rule('.abp-reading-preview .abp-card-head')).toContain('padding-right: 3.4rem');
        // photos 预览已无顶部徽章栏，编辑按钮定位在卡片内右上角且不遮挡底部信息条
        expect(rule('.abp-preview[data-preview-type="photos"] .abp-preview-edit-btn')).toContain('top: 0.85rem');
    });
});
