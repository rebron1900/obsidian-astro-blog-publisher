/**
 * 预览卡片「编辑」按钮：校验 Obsidian `ctx.getSectionInfo(el)` 给出的行范围仍是
 * 一个完整的 ```` ```{language} ... ``` ```` 围栏块，并返回可直接交给
 * `Editor.replaceRange` 的起止位置；任何异常都拒绝，避免误改相邻行。
 *
 * 纯函数，不依赖 Obsidian 或 DOM，便于单测。
 */

export const REPLACE_BLOCK_ERROR = '请在可编辑的 Markdown 视图中修改此代码块';

export interface SectionInfoLike {
    lineStart: number;
    lineEnd: number;
    text: string;
}

export interface ReplacementPosition {
    line: number;
    ch: number;
}

export type BlockReplacementResult =
    | { ok: true; from: ReplacementPosition; to: ReplacementPosition }
    | { ok: false; error: string };

function fail(): BlockReplacementResult {
    return { ok: false, error: REPLACE_BLOCK_ERROR };
}

export function computeBlockReplacement(
    info: SectionInfoLike | null | undefined,
    language: string
): BlockReplacementResult {
    if (!info || typeof info !== 'object') return fail();
    const { lineStart, lineEnd, text } = info;
    if (!Number.isInteger(lineStart) || !Number.isInteger(lineEnd)) return fail();
    if (lineStart < 0 || lineEnd <= lineStart) return fail();
    if (typeof text !== 'string') return fail();

    const lines = text.split('\n');
    if (lineStart >= lines.length || lineEnd >= lines.length) return fail();

    const lang = String(language ?? '').trim().toLowerCase();
    if (!lang) return fail();
    const open = lines[lineStart].trim().toLowerCase();
    if (open !== '```' + lang) return fail();
    const close = lines[lineEnd].trim();
    if (close !== '```') return fail();

    return {
        ok: true,
        from: { line: lineStart, ch: 0 },
        to: { line: lineEnd, ch: lines[lineEnd].length }
    };
}
