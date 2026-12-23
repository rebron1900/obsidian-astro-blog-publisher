import { describe, expect, it } from 'vitest';
import { cardPickerFacets, filterCardsAdvanced } from '../src/cards';
import type { PickerCard } from '../src/types';

function card(partial: Partial<PickerCard> & { id: string; kind: PickerCard['kind'] }): PickerCard {
    return {
        title: partial.id,
        tags: [],
        visibility: 'PUBLIC',
        ...partial
    };
}

const ITEMS: PickerCard[] = [
    card({ id: 'p1', kind: 'post', date: '2025-03-01', tags: ['随笔', '工具'] }),
    card({ id: 'p2', kind: 'post', date: '2024-07-10', tags: ['随笔'] }),
    card({ id: 'm1', kind: 'memo', date: '2025-08-20', tags: ['日常'] }),
    card({ id: 'n1', kind: 'neodb', date: '2024-02-02', tags: ['书'] }),
    card({ id: 's1', kind: 'strava', date: '2025-01-15', tags: ['Run'] })
];

describe('cardPickerFacets：kind 计数随搜索/年份/标签联动', () => {
    it('无筛选时的计数', () => {
        const facets = cardPickerFacets(ITEMS, { kind: 'all', query: '', year: '', tag: '' });
        expect(facets.kinds.map((k) => `${k.kind}:${k.count}`)).toEqual(['all:5', 'post:2', 'memo:1', 'neodb:1', 'strava:1', 'reading:0', 'media:0', 'health:0', 'music:0']);
        expect(facets.total).toBe(5);
    });

    it('搜索词变化时 kind 计数同步变化', () => {
        const facets = cardPickerFacets(ITEMS, { kind: 'all', query: 'p1', year: '', tag: '' });
        expect(facets.kinds.find((k) => k.kind === 'post')?.count).toBe(1);
        expect(facets.kinds.find((k) => k.kind === 'all')?.count).toBe(1);
    });

    it('年份只在当前 kind 范围内统计（不跨类型乱混）', () => {
        const facets = cardPickerFacets(ITEMS, { kind: 'post', query: '', year: '', tag: '' });
        expect(facets.years.map((y) => `${y.value}:${y.count}`)).toEqual(['2025:1', '2024:1']);
        const all = cardPickerFacets(ITEMS, { kind: 'all', query: '', year: '', tag: '' });
        expect(all.years.map((y) => y.value)).toEqual(['2025', '2024']);
    });

    it('年份选项做留一法：不算已选年份自身的计数', () => {
        const facets = cardPickerFacets(ITEMS, { kind: 'all', query: '', year: '2025', tag: '' });
        // 年份选项在「清空年份」下统计，2025 仍在列表
        expect(facets.years.map((y) => y.value)).toContain('2025');
        expect(facets.total).toBe(3);
    });

    it('标签随 kind + 搜索词联动，且排除自身已选项的影响', () => {
        const facets = cardPickerFacets(ITEMS, { kind: 'post', query: '', year: '', tag: '随笔' });
        expect(facets.tags.map((t) => `${t.tag}:${t.count}`)).toEqual(expect.arrayContaining(['工具:1', '随笔:2']));
        expect(facets.total).toBe(2);
    });

    it('已选 0 命中的年份/标签保留（count 0）', () => {
        const facets = cardPickerFacets(ITEMS, { kind: 'post', query: '', year: '1999', tag: '不存在' });
        expect(facets.years.find((y) => y.value === '1999')).toEqual({ value: '1999', count: 0 });
        expect(facets.tags.find((t) => t.tag === '不存在')).toEqual({ tag: '不存在', count: 0 });
    });
});

describe('filterCardsAdvanced', () => {
    it('组合过滤 kind + 年份 + 标签 + 搜索', () => {
        expect(filterCardsAdvanced(ITEMS, { kind: 'post', query: '', year: '2024', tag: '随笔' }).map((c) => c.id)).toEqual(['p2']);
        expect(filterCardsAdvanced(ITEMS, { kind: 'all', query: 'Run', year: '', tag: '' }).map((c) => c.id)).toEqual(['s1']);
        expect(filterCardsAdvanced(ITEMS, { kind: 'all', query: '', year: '', tag: '' }).length).toBe(5);
    });

    it('标签大小写不敏感', () => {
        expect(filterCardsAdvanced(ITEMS, { kind: 'all', query: '', year: '', tag: 'run' }).map((c) => c.id)).toEqual(['s1']);
    });
});
