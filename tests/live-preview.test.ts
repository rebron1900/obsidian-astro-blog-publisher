import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, StateField } from '@codemirror/state';
import { EditorView, type DecorationSet } from '@codemirror/view';
import {
    buildImageDecorations,
    createLivePreviewExtension,
    refreshLivePreviewEffect,
    type LivePreviewContext
} from '../src/live-preview';
import type { PreviewContext } from '../src/preview';

const CARD = ['```card', 'kind: "post"', 'id: "post-1"', '```'].join('\n');
const PHOTOS = ['```photos', 'kind: "photos"', 'limit: 2', '```'].join('\n');
const GALLERY = ['```gallery', 'https://photos.996288.xyz/a.jpg | 第一张', 'https://photos.996288.xyz/b.jpg | 第二张', '```'].join('\n');
const BOOKMARK = ['```bookmark', 'url: "https://example.com/a"', 'title: "书签标题"', '```'].join('\n');
const EMBED = ['```embed', 'src: "https://example.com/embed"', 'title: "嵌入标题"', '```'].join('\n');
const VIDEO = ['```video', 'src: "https://example.com/a.mp4"', 'poster: "https://photos.996288.xyz/p.jpg"', '```'].join('\n');

const DOC = ['# 测试笔记', '', '开头段落。', '', CARD, '', PHOTOS, '', GALLERY, '', BOOKMARK, '', EMBED, '', VIDEO, '', '结尾段落。'].join('\n');

const previewContext: PreviewContext = {
    cards: [],
    photoData: null
};

function makeContext(live = true) {
    const harness = {
        live,
        setLive(next: boolean) {
            harness.live = next;
        },
        context: {
            getPreviewContext: () => previewContext,
            getVersion: () => 0,
            isLivePreviewEnabled: () => harness.live
        } as LivePreviewContext
    };
    return harness;
}

interface FoundDecoration {
    from: number;
    to: number;
    spec: { block?: boolean; widget?: unknown };
}

function decorationsOf(state: EditorState): FoundDecoration[] {
    const found: FoundDecoration[] = [];
    const values = state.facet(EditorView.decorations) as unknown[];
    for (const entry of values) {
        // 函数型装饰来自 ViewPlugin；这里只应在测试中验证不存在 StateField 块级替换。
        if (typeof entry === 'function') continue;
        const set = entry as DecorationSet;
        set.between(0, state.doc.length, (from, to, value) => {
            found.push({ from, to, spec: value.spec as FoundDecoration['spec'] });
        });
    }
    return found.sort((a, b) => a.from - b.from || a.to - b.to);
}

describe('CodeMirror 6 Live Preview（0.1.6：不再接管 fenced 短代码块）', () => {
    it('扩展仅由单行图片 ViewPlugin 组成，不含 StateField，文档含 6 类短代码不抛错且无块级装饰', () => {
        const { context } = makeContext(true);
        const extension = createLivePreviewExtension(context);
        expect(extension).not.toBeInstanceOf(StateField);

        let state!: EditorState;
        expect(() => {
            state = EditorState.create({ doc: DOC, extensions: [extension] });
        }).not.toThrow();
        // StateField 已被移除：状态 facet 中不存在直接提供的 DecorationSet
        expect(decorationsOf(state)).toHaveLength(0);
    });

    it('行内 Markdown 图片仍由 ViewPlugin 装饰，且不替换 fenced 短代码块内部', () => {
        const doc = ['开头', '', '![封面](https://photos.996288.xyz/a.jpg)', '', CARD].join('\n');
        const { context } = makeContext(true);
        const extension = createLivePreviewExtension(context);
        const state = EditorState.create({ doc, extensions: [extension] });

        const images = buildImageDecorations(state, context);
        const found: FoundDecoration[] = [];
        images.between(0, state.doc.length, (from, to, value) => {
            found.push({ from, to, spec: value.spec as FoundDecoration['spec'] });
        });
        const imageStart = doc.indexOf('![封面]');
        expect(found).toHaveLength(1);
        expect(found[0].from).toBe(imageStart);
        expect(found[0].spec.block).toBeUndefined();
        expect(found[0].spec.widget).toBeTruthy();
    });

    it('光标在图片区间内或 Source Mode（isLivePreviewEnabled=false）时不渲染行内图片', () => {
        const doc = '开头\n\n![封面](https://photos.996288.xyz/a.jpg)';
        const harness = makeContext(true);
        const state = EditorState.create({ doc });
        expect(buildImageDecorations(state, harness.context).size).toBe(1);

        const imagePos = doc.indexOf('!');
        const inside = state.update({ selection: EditorSelection.cursor(imagePos + 2) }).state;
        expect(buildImageDecorations(inside, harness.context).size).toBe(0);

        harness.setLive(false);
        expect(buildImageDecorations(state, harness.context).size).toBe(0);
    });

    it('refreshLivePreviewEffect 可正常定义并派发', () => {
        const state = EditorState.create({ doc: 'hello' });
        const effect = refreshLivePreviewEffect.of(null);
        expect(effect.is(refreshLivePreviewEffect)).toBe(true);
        expect(() => state.update({ effects: effect })).not.toThrow();
    });
});
