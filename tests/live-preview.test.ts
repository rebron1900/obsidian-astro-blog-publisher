import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, StateField } from '@codemirror/state';
import { EditorView, type DecorationSet } from '@codemirror/view';
import { createLivePreviewExtension, refreshLivePreviewEffect } from '../src/live-preview';
import { findFencedBlocks } from '../src/shortcodes';
import type { PreviewContext } from '../src/preview';

const CARD = ['```card', 'kind: "post"', 'id: "post-1"', '```'].join('\n');
const PHOTOS = ['```photos', 'kind: "photos"', 'limit: 2', '```'].join('\n');
const GALLERY = ['```gallery', 'https://photos.996288.xyz/a.jpg | 第一张', 'https://photos.996288.xyz/b.jpg | 第二张', '```'].join('\n');
const BOOKMARK = ['```bookmark', 'url: "https://example.com/a"', 'title: "书签标题"', '```'].join('\n');
const EMBED = ['```embed', 'src: "https://example.com/embed"', 'title: "嵌入标题"', '```'].join('\n');
const VIDEO = ['```video', 'src: "https://example.com/a.mp4"', 'poster: "https://photos.996288.xyz/p.jpg"', '```'].join('\n');

const DOC = ['# 测试笔记', '', '开头段落。', '', CARD, '', PHOTOS, '', GALLERY, '', BOOKMARK, '', EMBED, '', VIDEO, '', '结尾段落。'].join('\n');

const previewContext: PreviewContext = {
    cards: [
        {
            kind: 'post',
            id: 'post-1',
            title: '一篇公开文章',
            snippet: '这是摘要',
            date: '2026-12-23',
            thumb: 'https://photos.996288.xyz/thumb.jpg',
            url: 'https://1900.live/post-1',
            visibility: 'public'
        }
    ],
    photoData: {
        manifest: {
            albums: [],
            photos: [
                {
                    id: 'photo-1',
                    albumIds: [],
                    albumSlugs: [],
                    title: '照片一',
                    width: 4000,
                    height: 3000,
                    dateTaken: '2026-12-01',
                    thumbUrl: 'https://photos.996288.xyz/1.jpg',
                    originalUrl: 'https://photos.996288.xyz/1.jpg',
                    visibility: 'public'
                }
            ]
        },
        ratings: {},
        ratingsAvailable: true
    }
};

function makeContext(live = true, initialVersion = 0) {
    let version = initialVersion;
    const harness = {
        live,
        setLive(next: boolean) {
            harness.live = next;
        },
        setVersion(next: number) {
            version = next;
        },
        context: {
            getPreviewContext: () => previewContext,
            getVersion: () => version,
            isLivePreviewEnabled: () => harness.live
        }
    };
    return harness;
}

interface FoundDecoration {
    from: number;
    to: number;
    spec: { block?: boolean; widget?: { version?: number; raw?: string; model?: { type?: string } } };
}

function decorationsOf(state: EditorState): FoundDecoration[] {
    const found: FoundDecoration[] = [];
    const values = state.facet(EditorView.decorations) as unknown[];
    for (const entry of values) {
        // 函数型装饰来自 ViewPlugin（仅允许行内替换，不含块级装饰）；StateField 提供的直接是 DecorationSet。
        if (typeof entry === 'function') continue;
        const set = entry as DecorationSet;
        set.between(0, state.doc.length, (from, to, value) => {
            found.push({ from, to, spec: value.spec as FoundDecoration['spec'] });
        });
    }
    return found.sort((a, b) => a.from - b.from || a.to - b.to);
}

function statesFor(doc: string, live = true) {
    const harness = makeContext(live);
    const extension = createLivePreviewExtension(harness.context);
    const state = EditorState.create({ doc, extensions: [extension] });
    return { harness, extension, state };
}

describe('CodeMirror 6 Live Preview 短代码（0.1.5 回归守卫）', () => {
    it('真实 EditorState 创建含 6 类短代码的文档不抛 RangeError，且由 StateField 提供 6 个跨行 block 替换', () => {
        let state!: EditorState;
        expect(() => {
            state = statesFor(DOC).state;
        }).not.toThrow();

        const decos = decorationsOf(state);
        expect(decos).toHaveLength(6);
        const blocks = findFencedBlocks(DOC).filter((block) => ['gallery', 'photos', 'card', 'bookmark', 'embed', 'video'].includes(block.lang));
        expect(blocks).toHaveLength(6);

        for (const block of blocks) {
            const from = state.doc.line(block.startLine + 1).from;
            const to = state.doc.line(block.endLine + 1).to;
            const hit = decos.find((item) => item.from === from && item.to === to);
            expect(hit, `缺少 ${block.lang} 的块级装饰`).toBeTruthy();
            expect(hit!.spec.block).toBe(true);
            expect(hit!.spec.widget).toBeTruthy();
            expect(hit!.spec.widget!.model?.type).toBe(block.lang);
            // 多行替换必须覆盖整个围栏块（从开围栏到闭合围栏结束）
            expect(hit!.to).toBeGreaterThan(hit!.from + block.body.length);
        }
    });

    it('扩展由 StateField + ViewPlugin 组成，块级替换只来自 StateField provide', () => {
        const { extension, state } = statesFor(DOC);
        const extensions = extension as unknown[];
        expect(Array.isArray(extensions)).toBe(true);
        expect(extensions).toHaveLength(2);
        expect(extensions[0]).toBeInstanceOf(StateField);
        // 状态层直接提供 DecorationSet（函数型装饰来自 ViewPlugin，不允许含块级装饰）
        const facetValues = state.facet(EditorView.decorations) as unknown[];
        expect(facetValues.some((entry) => typeof entry !== 'function' && entry !== null)).toBe(true);
    });

    it('光标移入短代码块（含围栏行）时移除该块装饰，移出后恢复', () => {
        const { state: initial } = statesFor(DOC);
        const cardBlock = findFencedBlocks(DOC).find((block) => block.lang === 'card')!;

        const blockStart = initial.doc.line(cardBlock.startLine + 1).from;
        const blockEnd = initial.doc.line(cardBlock.endLine + 1).to;
        for (const pos of [blockStart, blockStart + 3, blockEnd - 3, blockEnd]) {
            const moved = initial.update({ selection: EditorSelection.cursor(pos) }).state;
            const cardDecos = decorationsOf(moved).filter((item) => item.from === blockStart && item.to === blockEnd);
            expect(cardDecos, `光标 ${pos} 时仍渲染了源码编辑块`).toHaveLength(0);
            // 其余 5 块仍保持预览
            expect(decorationsOf(moved)).toHaveLength(5);
        }

        // 移到闭合围栏下一行开头（insertText 后光标位置）立刻恢复 6 块预览
        const after = initial.update({ selection: EditorSelection.cursor(blockEnd + 1) }).state;
        expect(decorationsOf(after)).toHaveLength(6);
    });

    it('Source Mode（isLivePreviewEnabled=false）下不渲染任何短代码装饰', () => {
        const { state } = statesFor(DOC, false);
        expect(decorationsOf(state)).toHaveLength(0);
    });

    it('从 Source Mode 切回 Live Preview 后装饰恢复', () => {
        const harness = makeContext(false);
        const extension = createLivePreviewExtension(harness.context);
        let state = EditorState.create({ doc: DOC, extensions: [extension] });
        expect(decorationsOf(state)).toHaveLength(0);
        // 模拟 editorLivePreviewField 从 false → true 触发的状态事务
        harness.setLive(true);
        state = state.update({ effects: refreshLivePreviewEffect.of(null) }).state;
        expect(decorationsOf(state)).toHaveLength(6);
    });

    it('派发 refreshLivePreviewEffect 后按新 version 重建装饰（异步卡片/照片加载完成）', () => {
        const harness = makeContext(true, 0);
        const extension = createLivePreviewExtension(harness.context);
        let state = EditorState.create({ doc: DOC, extensions: [extension] });
        const before = decorationsOf(state);
        expect(before).toHaveLength(6);
        const beforeWidget = before[0].spec.widget!;
        expect(beforeWidget.version).toBe(0);

        harness.setVersion(1);
        state = state.update({ effects: refreshLivePreviewEffect.of(null) }).state;
        const after = decorationsOf(state);
        expect(after).toHaveLength(6);
        expect(after[0].spec.widget!.version).toBe(1);
        expect(after[0].spec.widget).not.toBe(beforeWidget);
    });
});
