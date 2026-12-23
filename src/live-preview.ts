/**
 * CodeMirror 6 Live Preview：
 * - 光标在 ```gallery/photos/card/... 块内时保留源码可编辑；
 * - 光标移出后替换成安全的预览 Widget；
 * - 块级 `Decoration.replace(..., block: true)` 必须由 StateField 提供
 *   （CM6 禁止 ViewPlugin 提供 block / 跨行替换装饰，否则抛 RangeError）；
 * - 普通 Markdown 远程图片（![]()）也替换成带失败占位的图片预览（单行行内替换，保留在 ViewPlugin）；
 * - 仅在 Obsidian Live Preview 模式渲染，Source Mode 保持纯源码；
 * - 数据未加载时显示占位，不阻塞打字。
 */
import { Decoration, EditorView, ViewPlugin, WidgetType, type ViewUpdate, type DecorationSet } from '@codemirror/view';
import { RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { buildPreviewModel, findMarkdownImages, isCursorInsideBlock, type PreviewContext, type PreviewModel } from './preview';
import { renderPreviewModel } from './preview-dom';
import { findFencedBlocks, isShortcodeLang, parseShortcodeBlock } from './shortcodes';
import { sanitizeMediaUrl } from './security';

export interface LivePreviewContext {
    getPreviewContext(): PreviewContext;
    getVersion(): number;
    showNotice?(message: string): void;
    /** 由 main.ts 注入 Obsidian editorLivePreviewField 判断；未提供时默认按 Live Preview 处理。 */
    isLivePreviewEnabled?: (state: EditorState) => boolean;
}

/** 异步数据加载完成或手动刷新后派发，让已打开笔记的 StateField 立即重建预览装饰。 */
export const refreshLivePreviewEffect = StateEffect.define<null>();

class ShortcodeWidget extends WidgetType {
    constructor(
        readonly model: PreviewModel,
        readonly raw: string,
        readonly version: number
    ) {
        super();
    }

    eq(other: ShortcodeWidget): boolean {
        return this.raw === other.raw && this.version === other.version;
    }

    toDOM(): HTMLElement {
        const host = document.createElement('div');
        host.className = 'abp-live-widget';
        try {
            renderPreviewModel(this.model, host);
        } catch {
            host.textContent = '预览渲染失败（源码仍可编辑）';
        }
        return host;
    }

    ignoreEvent(): boolean {
        return false;
    }
}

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

function buildShortcodeDecorations(state: EditorState, context: LivePreviewContext): DecorationSet {
    try {
        const docText = state.doc.toString();
        const selection = state.selection.main;
        const previewContext = context.getPreviewContext();
        const version = context.getVersion();
        const items: Array<{ from: number; to: number; decoration: Decoration }> = [];

        for (const block of findFencedBlocks(docText)) {
            if (!isShortcodeLang(block.lang)) continue;
            if (isCursorInsideBlock(block, selection.from, selection.to)) continue;
            const startLine = state.doc.line(block.startLine + 1);
            const endLine = state.doc.line(block.endLine + 1);
            try {
                const parsed = parseShortcodeBlock(block.lang, block.body);
                if (!parsed) continue;
                const model = buildPreviewModel(parsed, previewContext);
                const raw = docText.slice(startLine.from, endLine.to);
                items.push({
                    from: startLine.from,
                    to: endLine.to,
                    decoration: Decoration.replace({ widget: new ShortcodeWidget(model, raw, version), block: true })
                });
            } catch {
                // 单个块解析/建模失败就保留源码展示，不影响其它块与编辑器。
                continue;
            }
        }

        items.sort((a, b) => a.from - b.from || a.to - b.to);
        const builder = new RangeSetBuilder<Decoration>();
        for (const item of items) builder.add(item.from, item.to, item.decoration);
        return builder.finish();
    } catch {
        return Decoration.none;
    }
}

function buildImageDecorations(view: EditorView, context: LivePreviewContext): DecorationSet {
    try {
        const state = view.state;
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
            if (!intersects(image.start, image.end, view.visibleRanges)) continue;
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
    const shortcodeField = StateField.define<{ decorations: DecorationSet; livePreview: boolean; version: number }>({
        create(state) {
            return {
                decorations: buildShortcodeDecorations(state, context),
                livePreview: isLivePreviewEnabled(state, context),
                version: context.getVersion()
            };
        },
        update(value, transaction) {
            const livePreview = isLivePreviewEnabled(transaction.state, context);
            const version = context.getVersion();
            const refreshed = transaction.effects.some((effect) => effect.is(refreshLivePreviewEffect));
            if (
                !transaction.docChanged &&
                !transaction.selection &&
                !refreshed &&
                livePreview === value.livePreview &&
                version === value.version
            ) {
                return value;
            }
            return {
                decorations: buildShortcodeDecorations(transaction.state, context),
                livePreview,
                version
            };
        },
        provide: (field) => EditorView.decorations.from(field, (value) => (value.livePreview ? value.decorations : Decoration.none))
    });

    const imagePlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            livePreview: boolean;
            constructor(view: EditorView) {
                this.livePreview = isLivePreviewEnabled(view.state, context);
                this.decorations = buildImageDecorations(view, context);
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
                    this.decorations = buildImageDecorations(update.view, context);
                }
            }
        },
        {
            decorations: (value) => value.decorations
        }
    );

    return [shortcodeField, imagePlugin];
}
