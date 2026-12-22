import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    cardFallbackText,
    filterCards,
    isPublicPickerCard,
    normalizeCardsIndex,
    paginateCards,
    sortCards
} from '../src/cards';
import { debounce } from '../src/debounce';
import { CARD_KINDS } from '../src/types';

const pickerItems = {
    post: [{ kind: 'post', id: 'p1', title: '文章一', snippet: '摘要', visibility: 'PUBLIC', date: '2026-12-20T00:00:00.000Z', thumb: 'https://cdn.1900.live/a.jpg' }],
    memo: [
        { kind: 'memo', id: 'm1', title: '随记', visibility: 'PUBLIC', date: '2026-12-21T00:00:00.000Z' },
        { kind: 'memo', id: 'm2', title: '私密随记', visibility: 'PRIVATE', date: '2026-12-22T00:00:00.000Z' }
    ],
    neodb: [{ kind: 'neodb', id: 'n1', title: '功夫', visibility: 'PUBLIC' }],
    strava: [{ kind: 'strava', id: 's1', title: '跑步', visibility: 'PUBLIC' }],
    reading: [{ kind: 'reading', id: '2026-12-05:b1', title: '书', visibility: 'PUBLIC' }],
    media: [{ kind: 'media', id: 'e1', title: '剧', visibility: 'PUBLIC' }],
    health: [{ kind: 'health', id: '2026-12-21', title: '健康', visibility: 'PUBLIC' }],
    music: [{ kind: 'music', id: '2026-12-21', title: '歌单', visibility: 'PUBLIC' }]
};

describe('cards-picker-index 解析与检索', () => {
    it('覆盖 8 类，过滤非公开 memo', () => {
        const snapshot = normalizeCardsIndex({ items: pickerItems, counts: { post: 1, memo: 2 } });
        expect(snapshot.items).toHaveLength(8);
        expect(snapshot.items.map((item) => item.kind).sort()).toEqual([...CARD_KINDS].sort());
        expect(snapshot.items.some((item) => item.id === 'm2')).toBe(false);
        expect(isPublicPickerCard({ kind: 'memo', id: 'x', visibility: 'UNLISTED' })).toBe(false);
        // fail-closed：缺 visibility 一律拒绝
        expect(isPublicPickerCard({ kind: 'post', id: 'x' })).toBe(false);
        expect(isPublicPickerCard({ kind: 'memo', id: 'x', visibility: '' })).toBe(false);
        expect(normalizeCardsIndex({ items: { post: [{ kind: 'post', id: 'no-vis', title: '缺字段' }] } }).items).toHaveLength(0);
    });

    it('兼容旧 cards-index.json 的 cards 结构', () => {
        const snapshot = normalizeCardsIndex({
            cards: {
                post: { p1: { rid: 'post:p1', data: { slug: 'p1', title: '旧索引', excerpt: '<p>摘要</p>', published_at: '2026-01-02T00:00:00.000Z' } } },
                memo: { m1: { data: { id: 'm1', content: '<p>随记内容</p>', visibility: 'PUBLIC', createdTs: 1790000000 } } }
            }
        });
        expect(snapshot.items).toHaveLength(2);
        expect(snapshot.items.find((item) => item.kind === 'post')?.title).toBe('旧索引');
        expect(snapshot.items.find((item) => item.kind === 'memo')?.snippet).toContain('随记内容');
    });

    it('类型筛选 + 关键词搜索 + 日期倒序 + 分页', () => {
        const snapshot = normalizeCardsIndex({ items: pickerItems });
        expect(filterCards(snapshot.items, { kind: 'memo' })).toHaveLength(1);
        expect(filterCards(snapshot.items, { query: '功夫' }).map((item) => item.id)).toEqual(['n1']);
        expect(sortCards(snapshot.items)[0].kind).toBe('memo');
        const page = paginateCards(snapshot.items, 2, 3);
        expect(page.page).toBe(2);
        expect(page.pages).toBe(3);
        expect(page.items).toHaveLength(3);
    });

    it('debounce 150ms 内只触发最后一次', () => {
        vi.useFakeTimers();
        try {
            const spy = vi.fn();
            const fn = debounce(spy, 150);
            fn('a');
            fn('b');
            expect(spy).not.toHaveBeenCalled();
            vi.advanceTimersByTime(150);
            expect(spy).toHaveBeenCalledTimes(1);
            expect(spy).toHaveBeenCalledWith('b');
        } finally {
            vi.useRealTimers();
        }
    });

    it('缺失卡片给出 fallback 文本', () => {
        expect(cardFallbackText(undefined, 'post', 'missing')).toContain('未找到公开卡片');
        expect(cardFallbackText(undefined, 'post', 'missing', '自定义降级')).toBe('自定义降级');
    });
});
