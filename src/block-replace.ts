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

export type BlockWithCaptionResult =
    | {
        ok: true;
        from: ReplacementPosition;
        to: ReplacementPosition;
        /** 代码块后紧跟的 `*介绍*` 行里的文字（若有，编辑弹窗用于回填） */
        existingCaption?: string;
    }
    | { ok: false; error: string };

/**
 * 在 computeBlockReplacement 基础上，把代码块后紧跟（或隔一个空行）的 `*介绍*` 行纳入替换范围：
 * 编辑提交后新文本自带最新介绍，旧斜体行不会残留成重复图注；清空介绍提交也会一并移除旧图注。
 */
export function computeBlockWithCaptionReplacement(
    info: SectionInfoLike | null | undefined,
    language: string
): BlockWithCaptionResult {
    const base = computeBlockReplacement(info, language);
    if (!base.ok) return { ok: false, error: base.error };
    const lines = String(info!.text).split('\n');
    const lineEnd = base.to.line;
    const isBlank = (idx: number) => idx < lines.length && lines[idx].trim() === '';
    const candidateIdx = isBlank(lineEnd + 1) && !isBlank(lineEnd + 2) ? lineEnd + 2 : lineEnd + 1;
    const lineText = candidateIdx < lines.length ? lines[candidateIdx].trim() : '';
    const match = lineText.match(/^\*([^*]+)\*$/);
    if (!match || !match[1].trim()) return base;
    const unescaped = match[1].replace(/\\\*/g, '*').replace(/\\\\/g, '\\').trim();
    return {
        ok: true,
        from: base.from,
        to: { line: candidateIdx, ch: lines[candidateIdx].length },
        existingCaption: unescaped || undefined
    };
}
