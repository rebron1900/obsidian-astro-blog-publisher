import { describe, expect, it } from 'vitest';
import { parseFrontmatter } from '../../astro-book-photos/scripts/lib/blog-sync.mjs';
import { beijingParts, buildArticleTemplate, slugifyTitle } from '../src/templates';

describe('文章模板与 slug', () => {
    it('英文标题生成连字符 slug；中文/空标题用时间 + 哈希兜底且为 ASCII', () => {
        expect(slugifyTitle('Hello Obsidian World', new Date('2026-12-22T01:02:03Z'))).toBe('hello-obsidian-world');
        const cn = slugifyTitle('我的新文章', new Date('2026-12-22T01:02:03Z'));
        expect(cn).toMatch(/^post-20261222-090203-[0-9a-f]{8}$/);
        expect(slugifyTitle('!!!', new Date('2026-12-22T01:02:03Z'))).toMatch(/^post-/);
    });

    it('东八区时间正确，跨 UTC 日期不偏', () => {
        expect(beijingParts(new Date('2026-12-21T16:30:00Z'))).toMatchObject({
            date: '2026-12-22',
            time: '00:30:00',
            iso: '2026-12-22T00:30:00+08:00'
        });
    });

    it('frontmatter 可被一期 parseFrontmatter 解析，字段齐全', () => {
        const date = new Date('2026-12-22T01:02:03Z');
        const markdown = buildArticleTemplate({
            title: '标题 "引号"',
            date,
            status: 'draft',
            tags: ['随笔', '读书'],
            places: ['康定'],
            fullwidth: true
        });
        const parsed = parseFrontmatter(markdown) as { data: Record<string, unknown>; body: string };
        expect(parsed.data.title).toBe('标题 "引号"');
        expect(parsed.data.slug).toBe('post-20261222-090203-' + String(parsed.data.slug).split('-').pop());
        expect(parsed.data.published_at).toBe('2026-12-22T09:02:03+08:00');
        expect(parsed.data.status).toBe('draft');
        expect(parsed.data.tags).toEqual(['随笔', '读书']);
        expect(parsed.data.places).toEqual(['康定']);
        expect(parsed.data.fullwidth).toBe(true);
        expect(parsed.body).toContain('# 标题 "引号"');
    });
});
