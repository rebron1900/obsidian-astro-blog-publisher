import { describe, expect, it } from 'vitest';
import { computeBlockReplacement, REPLACE_BLOCK_ERROR } from '../src/block-replace';

const DOC = (block: string) => ['# 标题', '', block, '', '结尾段落。'].join('\n');

describe('computeBlockReplacement（围栏块原地替换范围校验）', () => {
    it('正常 fenced 块：返回从开围栏行首到闭围栏行尾的范围', () => {
        const text = DOC(['```card', 'kind: "neodb"', 'id: "book-1"', '```'].join('\n'));
        const result = computeBlockReplacement({ lineStart: 2, lineEnd: 5, text }, 'card');
        expect(result).toEqual({
            ok: true,
            from: { line: 2, ch: 0 },
            to: { line: 5, ch: 3 }
        });
        const lines = text.split('\n');
        expect(lines[result.ok ? result.from.line : 0]).toBe('```card');
        expect(lines[result.ok ? result.to.line : 0]).toBe('```');
    });

    it('无尾换行 / 尾部带空行（文本以换行结束）都能正确计算', () => {
        const noTrailing = ['```gallery', 'https://cdn.1900.live/a.jpg', '```'].join('\n');
        expect(computeBlockReplacement({ lineStart: 0, lineEnd: 2, text: noTrailing }, 'gallery')).toEqual({
            ok: true,
            from: { line: 0, ch: 0 },
            to: { line: 2, ch: 3 }
        });

        const trailing = ['开头', '', '```photos', 'limit: 12', '```', ''].join('\n');
        const result = computeBlockReplacement({ lineStart: 2, lineEnd: 4, text: trailing }, 'photos');
        expect(result).toEqual({ ok: true, from: { line: 2, ch: 0 }, to: { line: 4, ch: 3 } });
    });

    it('围栏被改坏 / 语言不符 / 行越界 / 缺失 sectionInfo 时安全拒绝', () => {
        const brokenClose = ['开头', '```card', 'kind: "post"', 'id: "x"'].join('\n');
        for (const [info, lang] of [
            [{ lineStart: 1, lineEnd: 3, text: brokenClose }, 'card'],
            [{ lineStart: 1, lineEnd: 2, text: ['开头', '```photos', '```'].join('\n') }, 'card'],
            [{ lineStart: 0, lineEnd: 0, text: '```card\n```' }, 'card'],
            [{ lineStart: 2, lineEnd: 9, text: '```card\nx\n```' }, 'card'],
            [{ lineStart: -1, lineEnd: 1, text: '```card\nx\n```' }, 'card'],
            [{ lineStart: 1.5, lineEnd: 2, text: '```card\nx\n```' }, 'card'],
            [null, 'card'],
            [undefined, 'card'],
            [{ lineStart: 0, lineEnd: 2, text: '```card\nx\n```' }, '']
        ] as Array<[ConstructorParameters<typeof computeBlockReplacement>[0], string]>) {
            const result = computeBlockReplacement(info, lang);
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.error).toBe(REPLACE_BLOCK_ERROR);
        }
    });

    it('拒绝范围必须与任何行无关（不返回错误 range）', () => {
        const result = computeBlockReplacement({ lineStart: 0, lineEnd: 2, text: '普通段落\n不是围栏\n```' }, 'card');
        expect(result).toEqual({ ok: false, error: REPLACE_BLOCK_ERROR });
        expect('from' in result).toBe(false);
        expect('to' in result).toBe(false);
    });
});
