import { describe, expect, it } from 'vitest';
import { collectBlogMeta, filterSuggestions, isInternalTag, parseFrontmatterLists, splitValues } from '../src/vault-meta';

describe('parseFrontmatterLists', () => {
    it('解析内联数组写法', () => {
        const md = `---\ntitle: "hi"\ntags: ["随笔", "读书"]\nplaces: [成都, 重庆]\nalbums: []\n---\n正文`;
        expect(parseFrontmatterLists(md)).toEqual({ tags: ['随笔', '读书'], places: ['成都', '重庆'], albums: [] });
    });

    it('解析 YAML 短横线列表', () => {
        const md = [
            '---',
            'tags:',
            '  - 徒步',
            '  - 摄影',
            'places:',
            'albums:',
            '  - "jincheng"',
            '---',
            ''
        ].join('\n');
        expect(parseFrontmatterLists(md)).toEqual({ tags: ['徒步', '摄影'], places: [], albums: ['jincheng'] });
    });

    it('没有 frontmatter 返回空', () => {
        expect(parseFrontmatterLists('正文')).toEqual({ tags: [], places: [], albums: [] });
        expect(parseFrontmatterLists('')).toEqual({ tags: [], places: [], albums: [] });
    });

    it('引号内含逗号不拆错', () => {
        const md = '---\ntags: ["a, b", c]\n---';
        expect(parseFrontmatterLists(md).tags).toEqual(['a, b', 'c']);
    });
});

describe('isInternalTag', () => {
    it('过滤 # 开头与内部标记', () => {
        expect(isInternalTag('#相册-jiadao')).toBe(true);
        expect(isInternalTag('#post-toc')).toBe(true);
        expect(isInternalTag('相册-jiadao')).toBe(true);
        expect(isInternalTag('album-x')).toBe(true);
        expect(isInternalTag('随笔')).toBe(false);
        expect(isInternalTag('')).toBe(true);
    });
});

describe('collectBlogMeta', () => {
    it('按频次降序并过滤内部标记', () => {
        const docs = [
            '---\ntags: ["随笔", "#相册-jiadao", "读书"]\nplaces: ["成都"]\nalbums: ["trips"]\n---',
            '---\ntags: ["随笔"]\nplaces: ["成都", "重庆"]\nalbums: ["trips"]\n---',
            '---\ntags: ["读书", "post-toc"]\n---'
        ];
        const meta = collectBlogMeta(docs);
        expect(meta.tags).toEqual(['读书', '随笔']);
        expect(meta.places).toEqual(['成都', '重庆']);
        expect(meta.albums).toEqual(['trips']);
    });
});

describe('filterSuggestions 与 splitValues', () => {
    it('输入即筛并限量', () => {
        const values = ['随笔', '读书', '随笔手记', '工具箱'];
        expect(filterSuggestions(values, '', 3)).toEqual(['随笔', '读书', '随笔手记']);
        expect(filterSuggestions(values, '随笔')).toEqual(['随笔', '随笔手记']);
        expect(filterSuggestions(values, '不存在的', 5)).toEqual([]);
    });

    it('splitValues 支持中英文分隔符并去重', () => {
        expect(splitValues('随笔, 读书、随笔')).toEqual(['随笔', '读书']);
        expect(splitValues('')).toEqual([]);
    });
});
