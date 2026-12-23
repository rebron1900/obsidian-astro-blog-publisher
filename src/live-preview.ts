/**
 * CodeMirror 6 Live Preview 插件：
 * - 不含任何块级短代码替换：6 类 fenced 短代码块统一交给 Obsidian 官方
 *   `registerMarkdownCodeBlockProcessor`（Reading View 与 Live Preview 通用），
 *   避免与原生渲染机制两套块级替换冲突；
 * - 只保留普通 Markdown 远程图片（![]()）的单行行内 Widget 预览；
 * - 仅在 Obsidian Live Preview 模式生效，Source Mode 保持纯源码；
 * - 派发 refreshLivePreviewEffect 可让已打开笔记立即重建图片预览。
 */
import { Decoration, EditorView, ViewPlugin, WidgetType, type ViewUpdate, type DecorationSet } from '@codemirror/view';
import { RangeSetBuilder, StateEffect, type EditorState, type Extension } from '@codemirror/state';
import { findMarkdownImages, type PreviewContext } from './preview';
import { findFencedBlocks } from './shortcodes';
import { sanitizeMediaUrl } from './security';

export interface LivePreviewContext {
    getPreviewContext(): PreviewContext;
    getVersion(): number;
    showNotice?(message: string): void;
    /** 由 main.ts 注入 Obsidian editorLivePreviewField 判断；未提供时默认按 Live Preview 处理。 */
    isLivePreviewEnabled?: (state: EditorState) => boolean;
}

/** 异步数据加载完成或手动刷新后派发，让已打开笔记的行内图片预览立即重建。 */
export const refreshLivePreviewEffect = StateEffect.define<null>();

class ImageWidget extends WidgetType {
    constructor(
        private readonly alt: string,
        private readonly src: string,
        private readonly raw: string
    ) {
        super();
    }

    eq(other: ImageWidget): boolean {
        return this.raw === other.raw;
    }

    toDOM(): HTMLElement {
        const wrap = document.createElement('span');
        wrap.className = 'abp-live-image';
        const img = document.createElement('img');
        img.alt = this.alt;
        img.src = this.src;
        img.loading = 'lazy';
        img.addEventListener('error', () => {
            img.remove();
            wrap.classList.add('is-missing');
            wrap.textContent = '图片加载失败';
        });
        wrap.appendChild(img);
        return wrap;
    }
}

function intersects(from: number, to: number, ranges: readonly { from: number; to: number }[]): boolean {
    return ranges.some((range) => from <= range.to && to >= range.from);
}

function isLivePreviewEnabled(state: EditorState, context: LivePreviewContext): boolean {
    const predicate = context.isLivePreviewEnabled;
    if (!predicate) return true;
    try {
        return Boolean(predicate(state));
    } catch {
        // 扩展状态不可用（例如极老版本 Obsidian）时不阻断编辑，按 Live Preview 降级。
        return true;
    }
}

export function buildImageDecorations(
    state: EditorState,
    context: LivePreviewContext,
    visibleRanges: readonly { from: number; to: number }[] = [{ from: 0, to: state.doc.length }]
): DecorationSet {
    try {
        if (!isLivePreviewEnabled(state, context)) return Decoration.none;
        const docText = state.doc.toString();
        const selection = state.selection.main;
        const blockRanges = findFencedBlocks(docText).map((block) => {
            const start = state.doc.line(block.startLine + 1).from;
            const end = state.doc.line(block.endLine + 1).to;
            return { from: start, to: end };
        });
        const items: Array<{ from: number; to: number; decoration: Decoration }> = [];
        for (const image of findMarkdownImages(docText)) {
            if (intersects(image.start, image.end, blockRanges)) continue;
            if (selection.from <= image.end && selection.to >= image.start) continue;
            const src = sanitizeMediaUrl(image.url);
            if (!src) continue;
            if (!intersects(image.start, image.end, visibleRanges)) continue;
            items.push({
                from: image.start,
                to: image.end,
                decoration: Decoration.replace({ widget: new ImageWidget(image.alt, src, image.url) })
            });
        }
        items.sort((a, b) => a.from - b.from || a.to - b.to);
        const builder = new RangeSetBuilder<Decoration>();
        for (const item of items) builder.add(item.from, item.to, item.decoration);
        return builder.finish();
    } catch {
        return Decoration.none;
    }
}

export function createLivePreviewExtension(context: LivePreviewContext): Extension {
    const imagePlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            livePreview: boolean;
            constructor(view: EditorView) {
                this.livePreview = isLivePreviewEnabled(view.state, context);
                this.decorations = buildImageDecorations(view.state, context, view.visibleRanges);
            }
            update(update: ViewUpdate) {
                const livePreview = isLivePreviewEnabled(update.state, context);
                const refreshed = update.transactions.some((transaction) =>
                    transaction.effects.some((effect) => effect.is(refreshLivePreviewEffect))
                );
                if (
                    update.docChanged ||
                    update.selectionSet ||
                    update.viewportChanged ||
                    refreshed ||
                    livePreview !== this.livePreview
                ) {
                    this.livePreview = livePreview;
                    this.decorations = buildImageDecorations(update.state, context, update.view.visibleRanges);
                }
            }
        },
        {
            decorations: (value) => value.decorations
        }
    );

    return imagePlugin;
}
