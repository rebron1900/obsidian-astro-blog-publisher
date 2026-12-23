/**
 * 6 类短代码块（gallery / photos / card / bookmark / embed / video）在
 * Reading View 与 Live Preview 中的统一渲染器（单一渲染源）。
 *
 * Obsidian 官方 `registerMarkdownCodeBlockProcessor` 同时负责 Reading View 与
 * Live Preview（光标移入自动展开源码、移出重绘），插件只负责把解析结果渲染进
 * 传入的 `el`；首帧 `el` 可能尚未挂载（`isConnected === false`），仍必须立即渲染，
 * 并随 `MarkdownRenderChild` 生命周期在卸载后停止重绘。
 */
import { buildPreviewModel, type PreviewContext } from './preview';
import { clearElement, renderPreviewModel } from './preview-dom';
import { parseShortcodeBlock } from './shortcodes';

export interface ShortcodeRenderer {
    readonly el: HTMLElement;
    /** 已卸载后调用 render() 不产生任何 DOM 变化。 */
    render(): void;
    dispose(): void;
    isDisposed(): boolean;
}

export interface ShortcodeRendererOptions {
    /** 点击预览右上角「编辑」时回调（仅 card / photos / gallery 会渲染按钮）。 */
    onEdit?: () => void;
}

export function createShortcodeRenderer(
    language: string,
    source: string,
    el: HTMLElement,
    getPreviewContext: () => PreviewContext,
    options: ShortcodeRendererOptions = {}
): ShortcodeRenderer {
    let disposed = false;
    let parsed: ReturnType<typeof parseShortcodeBlock> | null | undefined;
    el.classList.add('abp-reading-preview');

    const showError = (message: string) => {
        clearElement(el);
        el.textContent = message;
    };

    return {
        el,
        render() {
            if (disposed) return;
            try {
                if (parsed === undefined) parsed = parseShortcodeBlock(language, source);
                if (!parsed) {
                    showError('短代码无法解析，请检查字段格式。');
                    return;
                }
                renderPreviewModel(buildPreviewModel(parsed, getPreviewContext()), el, options.onEdit ? { onEdit: options.onEdit } : {});
            } catch (error) {
                showError(`预览失败：${error instanceof Error ? error.message : String(error)}`);
            }
        },
        dispose() {
            disposed = true;
        },
        isDisposed() {
            return disposed;
        }
    };
}
