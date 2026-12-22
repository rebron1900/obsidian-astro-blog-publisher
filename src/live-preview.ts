/**
 * CodeMirror 6 Live Preview：
 * - 光标在 ```gallery/photos/card/... 块内时保留源码可编辑；
 * - 光标移出后替换成安全的预览 Widget；
 * - 普通 Markdown 远程图片（![]()）也替换成带失败占位的图片预览；
 * - 数据未加载时显示占位，不阻塞打字。
 */
import { Decoration, EditorView, ViewPlugin, WidgetType, type ViewUpdate, type DecorationSet } from '@codemirror/view';
import { RangeSetBuilder } from '@codemirror/state';
import { buildPreviewModel, findMarkdownImages, isCursorInsideBlock, type PreviewContext, type PreviewModel } from './preview';
import { renderPreviewModel } from './preview-dom';
import { findFencedBlocks, isShortcodeLang, parseShortcodeBlock } from './shortcodes';
import { sanitizeMediaUrl } from './security';

export interface LivePreviewContext {
    getPreviewContext(): PreviewContext;
    getVersion(): number;
    showNotice?(message: string): void;
}

class ShortcodeWidget extends WidgetType {
    constructor(
        private readonly model: PreviewModel,
        private readonly raw: string,
        private readonly version: number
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

function buildDecorations(view: EditorView, context: LivePreviewContext): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    const docText = view.state.doc.toString();
    const selection = view.state.selection.main;
    const previewContext = context.getPreviewContext();
    const version = context.getVersion();
    const decorations: Array<{ from: number; to: number; decoration: Decoration }> = [];

    for (const block of findFencedBlocks(docText)) {
        if (!isShortcodeLang(block.lang)) continue;
        if (isCursorInsideBlock(block, selection.from, selection.to)) continue;
        const startLine = view.state.doc.line(block.startLine + 1);
        const endLine = view.state.doc.line(block.endLine + 1);
        if (!intersects(startLine.from, endLine.to, view.visibleRanges)) continue;
        const parsed = parseShortcodeBlock(block.lang, block.body);
        if (!parsed) continue;
        const model = buildPreviewModel(parsed, previewContext);
        const raw = docText.slice(startLine.from, endLine.to);
        decorations.push({
            from: startLine.from,
            to: endLine.to,
            decoration: Decoration.replace({ widget: new ShortcodeWidget(model, raw, version), block: true })
        });
    }

    const blockRanges = findFencedBlocks(docText).map((block) => {
        const start = view.state.doc.line(block.startLine + 1).from;
        const end = view.state.doc.line(block.endLine + 1).to;
        return { from: start, to: end };
    });
    const images = findMarkdownImages(docText);
    for (const image of images) {
        if (intersects(image.start, image.end, blockRanges)) continue;
        if (selection.from <= image.end && selection.to >= image.start) continue;
        const src = sanitizeMediaUrl(image.url);
        if (!src) continue;
        if (!intersects(image.start, image.end, view.visibleRanges)) continue;
        decorations.push({
            from: image.start,
            to: image.end,
            decoration: Decoration.replace({ widget: new ImageWidget(image.alt, src, image.url) })
        });
    }

    decorations.sort((a, b) => a.from - b.from || a.to - b.to);
    for (const item of decorations) builder.add(item.from, item.to, item.decoration);
    return builder.finish();
}

export function createLivePreviewExtension(context: LivePreviewContext) {
    let lastVersion = -1;
    return ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            constructor(view: EditorView) {
                this.decorations = buildDecorations(view, context);
                lastVersion = context.getVersion();
            }
            update(update: ViewUpdate) {
                const versionChanged = context.getVersion() !== lastVersion;
                if (update.docChanged || update.selectionSet || update.viewportChanged || versionChanged) {
                    this.decorations = buildDecorations(update.view, context);
                    lastVersion = context.getVersion();
                }
            }
        },
        {
            decorations: (value) => value.decorations
        }
    );
}
