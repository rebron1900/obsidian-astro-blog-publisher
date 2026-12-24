import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 0.1.4 回归守卫：插件把 <button> 当照片卡片 / 卡片行 / chip 容器用，
 * Obsidian 全局 button 规则（display:inline-flex; height:32px; white-space:nowrap）
 * 会把它们压成扁横条。必须以 `.abp-modal button.abp-*` 提高优先级逐类覆盖。 */
const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const photosSrc = readFileSync(fileURLToPath(new URL('../src/ui/PhotosPickerModal.ts', import.meta.url)), 'utf8');

function blocks(source: string): Map<string, string> {
    const map = new Map<string, string>();
    const cleaned = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(cleaned))) {
        const body = match[2];
        for (const part of match[1].split(',')) {
            const selector = part.trim().replace(/\s+/g, ' ');
            if (selector) map.set(selector, body);
        }
    }
    return map;
}

const rules = blocks(css);
const body = (selector: string) => rules.get(selector) ?? '';

describe('Obsidian 全局 button 样式污染（0.1.4 回归守卫）', () => {
    it('照片卡片按钮纵向 flex 大图：覆盖 inline-flex / 32px 固定高度', () => {
        const b = body('.abp-modal button.abp-photo-card');
        expect(b).toContain('display: flex');
        expect(b).toContain('flex-direction: column');
        expect(b).toContain('align-items: stretch');
        expect(b).toContain('justify-content: flex-start');
        expect(b).toContain('width: 100%');
        expect(b).toContain('height: auto');
        expect(b).toContain('padding: 0');
        expect(b).toContain('white-space: normal');
        expect(b).toContain('box-shadow: none');
        expect(b).toContain('overflow: hidden');
    });

    it('选中态修复环优先级高于 base reset', () => {
        expect(body('.abp-modal button.abp-photo-card.is-selected')).toContain('box-shadow: 0 0 0 2px var(--abp-accent)');
    });

    it('缩略图 4:3 容器撑满卡片宽度、标题日期在图下方整行', () => {
        const wrap = body('.abp-modal .abp-photo-img-wrap');
        expect(wrap).toContain('aspect-ratio: 4 / 3');
        expect(wrap).toContain('width: 100%');
        expect(wrap).toContain('flex: 0 0 auto');
        expect(body('.abp-photo-meta')).toContain('width: 100%');
        expect(body('.abp-photo-title')).toContain('display: block');
        expect(body('.abp-photo-sub')).toContain('white-space: nowrap');
    });

    it('卡片行按钮恢复横向排版与自适应高度', () => {
        const b = body('.abp-modal button.abp-card-row');
        expect(b).toContain('flex-direction: row');
        expect(b).toContain('align-items: flex-start');
        expect(b).toContain('width: 100%');
        expect(b).toContain('height: auto');
        expect(b).toContain('white-space: normal');
        expect(b).toContain('box-shadow: none');
        expect(body('.abp-card-row-body')).toContain('flex: 1 1 auto');
        expect(body('.abp-modal button.abp-card-row.is-active')).toContain('box-shadow: var(--abp-lift)');
    });

    it('其余 button 类显式重置高度 / 行高 / box-shadow', () => {
        expect(body('.abp-modal button.abp-btn')).toContain('height: auto');
        expect(body('.abp-modal button.abp-chip')).toContain('height: auto');
        expect(body('.abp-modal button.abp-quick-chip')).toContain('height: auto');
        const suggest = body('.abp-modal button.abp-suggest-item');
        expect(suggest).toContain('display: block');
        expect(suggest).toContain('height: auto');
        expect(suggest).toContain('white-space: normal');
        const remove = body('.abp-modal button.abp-chip-remove');
        expect(remove).toContain('height: auto');
        expect(remove).toContain('min-height: 0');
        expect(body('.abp-chip-remove')).toContain('height: auto');
        expect(body('.abp-settings button.abp-status-refresh')).toContain('min-height: 26px');
    });

    it('重置 box-shadow 后仍保留键盘焦点环', () => {
        expect(body('.abp-modal button.abp-btn:focus-visible')).toContain('box-shadow: var(--abp-focus-ring)');
        expect(body('.abp-modal button.abp-chip:focus-visible')).toContain('box-shadow: var(--abp-focus-ring)');
    });

    it('标签区去掉内层滚动条（避免左栏内外双滚动）', () => {
        const tagRow = body('.abp-tag-row');
        expect(tagRow).not.toContain('max-height');
        expect(tagRow).not.toContain('overflow');
    });

    it('限高 flex 列容器内的卡片行不参与压缩（40 行超出一屏时走滚动而非压扁）', () => {
        for (const selector of ['.abp-card-row', '.abp-modal button.abp-card-row']) {
            const b = body(selector);
            expect(b).toContain('flex: 0 0 auto');
        }
        expect(body('.abp-card-list > *')).toContain('flex: 0 0 auto');
        expect(body('.abp-photos-filters > *')).toContain('flex: 0 0 auto');
        expect(body('.abp-form-body > *')).toContain('flex: 0 0 auto');
        expect(body('.abp-suggest-item')).toContain('flex: 0 0 auto');
    });

    it('Live Preview / 阅读视图 6 类短代码容器不溢出、图片与视频封面有合理比例', () => {
        const live = body('.abp-live-widget');
        expect(live).toContain('width: 100%');
        expect(live).toContain('max-width: 100%');
        expect(live).toContain('overflow: hidden');
        expect(body('.abp-gallery')).toContain('flex-direction: column');
        expect(body('.abp-gallery-row')).toContain('display: flex');
        // 0.1.9：photos 预览改为胶片横卷（固定舞台高 + 透明底缩略图），不再有 4:3 cover 宫格
        const compactCss = css.replace(/\s+/g, ' ');
        expect(compactCss).toMatch(/\.abp-preview \.abp-reel-stage \{[^}]*height: 400px/);
        expect(compactCss).toMatch(/@container \(max-width: 34rem\) \{[\s\S]*?\.abp-preview \.abp-reel-stage \{ height: 300px/);
        expect(compactCss).toMatch(/\.abp-preview \.abp-reel-thumb \{[^}]*background: transparent/);
        expect(body('.abp-preview .abp-reel-main')).toContain('object-fit: contain');
        expect(body('.abp-video-poster-wrap')).toContain('aspect-ratio: 16 / 9');
        expect(body('.abp-video-poster')).toContain('object-fit: cover');
        expect(body('.abp-bookmark-body')).toContain('min-width: 0');
    });

    it('照片选择器搜索占位文案精简', () => {
        expect(photosSrc).toContain("'搜索标题 / 城市 / 相机…'");
        expect(photosSrc).not.toContain('搜索标题/描述/城市');
    });

    it('0.1.7：模式切换 / 编辑按钮不被 Obsidian 全局 button 样式压扁', () => {
        const edit = body('.abp-preview-edit-btn');
        expect(edit).toContain('height: auto');
        expect(edit).toContain('min-height: 24px');
        expect(edit).toContain('white-space: nowrap');
        const modeBtn = body('.abp-modal button.abp-mode-btn');
        expect(modeBtn).toContain('display: inline-flex');
        expect(modeBtn).toContain('height: auto');
        expect(modeBtn).toContain('min-height: 0');
        expect(modeBtn).toContain('white-space: nowrap');
        expect(body('.abp-modal button.abp-mode-btn.is-active')).toContain('background: var(--abp-accent)');
        expect(body('.abp-cards-filters > *')).toContain('flex: 0 0 auto');
        expect(body('.abp-cards-right .abp-pager')).toContain('flex: 0 0 auto');
        expect(body('.abp-photos-right .abp-pager')).toContain('flex: 0 0 auto');
        expect(body('.abp-badge.is-current')).toContain('margin-left: auto');
        expect(body('.abp-modal button.abp-card-row.is-current')).toContain('border-color: var(--abp-accent)');
    });

    it('0.1.7：照片选择器不再有独立锁定按钮，底栏固定为清空 + 1 个主按钮', () => {
        expect(photosSrc).not.toContain('锁定选中');
        expect(photosSrc).not.toContain('data-lock-button');
        expect(photosSrc).toContain('abp-mode-switch');
        expect(photosSrc).toContain('data-clear-button');
        expect(photosSrc).toContain('data-primary-button');
        expect(photosSrc).toContain('PHOTOS_PAGE_SIZE');
        expect(photosSrc).not.toContain('matched.slice(0, Math.min(this.limit');
    });
});