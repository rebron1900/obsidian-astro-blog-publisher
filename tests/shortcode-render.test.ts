import { describe, expect, it } from 'vitest';
import { createShortcodeRenderer } from '../src/shortcode-render';
import type { PreviewContext } from '../src/preview';
import { findAll, installDomStub, type StubNode } from './helpers/dom-stub';

const SAMPLE_ID = '2bZJgDLOgKS1QcjL996NnP';
const CARD_SOURCE = ['kind: "neodb"', `id: "${SAMPLE_ID}"`, 'fallback: "过了好一会儿，太安静了，我走下车"'].join('\n');
const REAL_CARD = {
    kind: 'neodb' as const,
    id: SAMPLE_ID,
    title: '北方的空地',
    snippet: '过了好一会儿，太安静了，我走下车，见车与回民帐篷之间横亘着一条宽河',
    date: '2026-11-24T16:42:02.871Z',
    thumb: 'https://neodb.social/m/book/2021/09/168253d731-6513-4f4c-993e-2f363ef2afa8.jpg',
    url: `https://neodb.social/book/${SAMPLE_ID}`,
    visibility: 'PUBLIC'
};

function stubEl(): HTMLElement {
    return (document.createElement('div') as unknown) as HTMLElement & StubNode;
}

describe('registerMarkdownCodeBlockProcessor 统一渲染器（0.1.6 回归守卫）', () => {
    it('detached el（isConnected 为 false/undefined）首帧仍渲染 fallback，不跳过', () => {
        const restore = installDomStub();
        try {
            const el = stubEl();
            expect((el as unknown as { isConnected?: boolean }).isConnected).toBeFalsy();
            const renderer = createShortcodeRenderer('card', CARD_SOURCE, el, () => ({ cards: [], photoData: null }));
            renderer.render();
            expect(el.classList.contains('abp-reading-preview')).toBe(true);
            expect(el.classList.contains('abp-preview')).toBe(true);
            expect(el.getAttribute('data-preview-type')).toBe('card');
            expect(el.children.length).toBeGreaterThan(0);
            const snippets = findAll(el as unknown as StubNode, 'abp-card-snippet');
            expect(snippets).toHaveLength(1);
            expect(snippets[0].textContent).toContain('过了好一会儿');
        } finally {
            restore();
        }
    });

    it('数据异步加载完成后重绘《北方的空地》+ 封面 + 日期 + 链接，且不重复叠加', () => {
        const restore = installDomStub();
        try {
            const el = stubEl();
            const context: PreviewContext = { cards: [], photoData: null };
            const renderer = createShortcodeRenderer('card', CARD_SOURCE, el, () => context);
            renderer.render();
            const root = el as unknown as StubNode;
            const firstChildCount = root.children.length;
            expect(findAll(root, 'abp-card-title')[0].textContent).toMatch(/北方的空地|$|.*/);

            // 模拟卡片索引加载完成
            context.cards = [REAL_CARD];
            renderer.render();
            expect(root.children.length).toBe(firstChildCount);
            expect(findAll(root, 'abp-card-title')).toHaveLength(1);

            const titles = findAll(root, 'abp-card-title');
            expect(titles[0].textContent).toBe('北方的空地');
            const dates = findAll(root, 'abp-card-date');
            expect(dates[0].textContent).toBe('2026-11-24');
            const thumbs = findAll(root, 'abp-card-thumb');
            expect(thumbs).toHaveLength(1);
            expect(thumbs[0].getAttribute('src') ?? (thumbs[0] as unknown as { src?: string }).src).toContain('neodb.social');
            const links = findAll(root, 'abp-link');
            expect(links).toHaveLength(1);
            expect((links[0] as unknown as { href?: string }).href).toBe(REAL_CARD.url);

            // 再渲染一次仍不重复叠加
            renderer.render();
            expect(findAll(root, 'abp-card-thumb')).toHaveLength(1);
            expect(root.children.length).toBe(firstChildCount);
        } finally {
            restore();
        }
    });

    it('dispose 后不再重绘（MarkdownRenderChild.onunload 语义）', () => {
        const restore = installDomStub();
        try {
            const el = stubEl();
            const context: PreviewContext = { cards: [], photoData: null };
            const renderer = createShortcodeRenderer('card', CARD_SOURCE, el, () => context);
            renderer.render();
            const root = el as unknown as StubNode;
            const before = root.children.length;
            renderer.dispose();
            expect(renderer.isDisposed()).toBe(true);
            context.cards = [REAL_CARD];
            renderer.render();
            expect(root.children.length).toBe(before);
            expect(findAll(root, 'abp-card-thumb')).toHaveLength(0);
        } finally {
            restore();
        }
    });

    it('无法解析的短代码块显示清晰错误提示而非静默留空', () => {
        const restore = installDomStub();
        try {
            const el = stubEl();
            const renderer = createShortcodeRenderer('card', 'kind: "neodb"', el, () => ({ cards: [], photoData: null }));
            renderer.render();
            expect(el.textContent).toContain('短代码无法解析');
        } finally {
            restore();
        }
    });
});

describe('预览卡片「编辑」按钮（0.1.7）', () => {
    const GALLERY_SOURCE = 'https://photos.996288.xyz/a.jpg | 图一\nhttps://photos.996288.xyz/b.jpg | 图二';
    const PHOTOS_SOURCE = 'album: "jieqi"\nlimit: 6';

    it('card / photos / gallery 只渲染 1 个编辑按钮，连续重绘 3 次不重复也不丢失', () => {
        const restore = installDomStub();
        try {
            const cases: Array<[string, string]> = [
                ['card', CARD_SOURCE],
                ['photos', PHOTOS_SOURCE],
                ['gallery', GALLERY_SOURCE]
            ];
            for (const [language, source] of cases) {
                const el = stubEl();
                const root = el as unknown as StubNode;
                const renderer = createShortcodeRenderer(language, source, el, () => ({ cards: [REAL_CARD], photoData: null }), { onEdit: () => undefined });
                renderer.render();
                expect(findAll(root, 'abp-preview-edit-btn'), language).toHaveLength(1);
                renderer.render();
                renderer.render();
                expect(findAll(root, 'abp-preview-edit-btn'), language).toHaveLength(1);
            }
        } finally {
            restore();
        }
    });

    it('bookmark / embed / video 不渲染编辑按钮', () => {
        const restore = installDomStub();
        try {
            const sources: Array<[string, string]> = [
                ['bookmark', 'url: "https://example.com/a"\ntitle: "书签"'],
                ['embed', 'src: "https://example.com/embed"\ntitle: "嵌入"'],
                ['video', 'src: "https://example.com/a.mp4"']
            ];
            for (const [language, source] of sources) {
                const el = stubEl();
                const root = el as unknown as StubNode;
                const renderer = createShortcodeRenderer(language, source, el, () => ({ cards: [], photoData: null }), { onEdit: () => undefined });
                renderer.render();
                expect(findAll(root, 'abp-preview-edit-btn'), language).toHaveLength(0);
            }
        } finally {
            restore();
        }
    });

    it('点击编辑按钮触发回调并阻止默认行为/冒泡；未提供回调时不渲染按钮', () => {
        const restore = installDomStub();
        try {
            const el = stubEl();
            const root = el as unknown as StubNode;
            let clicks = 0;
            let prevented = 0;
            let stopped = 0;
            const renderer = createShortcodeRenderer('card', CARD_SOURCE, el, () => ({ cards: [REAL_CARD], photoData: null }), {
                onEdit: () => {
                    clicks += 1;
                }
            });
            renderer.render();
            const button = findAll(root, 'abp-preview-edit-btn')[0];
            button.dispatch('click', {
                preventDefault: () => {
                    prevented += 1;
                },
                stopPropagation: () => {
                    stopped += 1;
                }
            });
            expect(clicks).toBe(1);
            expect(prevented).toBe(1);
            expect(stopped).toBe(1);

            const plainEl = stubEl();
            const plain = createShortcodeRenderer('card', CARD_SOURCE, plainEl, () => ({ cards: [REAL_CARD], photoData: null }));
            plain.render();
            expect(findAll(plainEl as unknown as StubNode, 'abp-preview-edit-btn')).toHaveLength(0);
        } finally {
            restore();
        }
    });
});
