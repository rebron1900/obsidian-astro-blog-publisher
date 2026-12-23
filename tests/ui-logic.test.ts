import { describe, expect, it } from 'vitest';
import { describeDataStatus, formatCount, integerRangeError, nextIndex, photoFilterChips, relativeAge, validateInteger } from '../src/ui/ui-logic';
import { defaultPhotoFilters } from '../src/photos';

describe('数字输入校验（设置页内联提示）', () => {
    it('合法整数返回数字且无报错', () => {
        expect(validateInteger('12', 1, 500)).toEqual({ value: 12, error: '' });
        expect(validateInteger(' 500 ', 1, 500)).toEqual({ value: 500, error: '' });
    });

    it('空串、小数、非数字与越界都给出范围提示且不保存', () => {
        const error = integerRangeError(10, 200);
        for (const raw of ['', '  ', '10.5', 'abc', '1e3', '9', '201']) {
            expect(validateInteger(raw, 10, 200)).toEqual({ value: null, error });
        }
    });
});

describe('数据状态卡文案', () => {
    it('卡片来源与更新时间', () => {
        const now = Date.UTC(2026, 11, 23, 6, 0, 0);
        const text = describeDataStatus('cards', { count: 5214, source: 'cache', stale: true, loadedAt: now - 2 * 60_000 }, now);
        expect(text.countText).toBe('5,214 条公开卡片');
        expect(text.sourceText).toBe('本地缓存 · 使用旧缓存 · 2 分钟前更新');
        expect(text.tone).toBe('warn');
    });

    it('照片清单降级为免令牌快照并提示评分不可用', () => {
        const text = describeDataStatus('photos', {
            count: 1428,
            albums: 18,
            source: 'remote',
            fallbackUsed: true,
            ratingsAvailable: false
        });
        expect(text.countText).toBe('1,428 张 · 18 个相册');
        expect(text.sourceText).toBe('远程公开接口 · 免令牌公开快照');
        expect(text.note).toBe('评分暂不可用');
        expect(text.tone).toBe('warn');
    });

    it('无数据时标记 error', () => {
        const text = describeDataStatus('cards', { count: 0, source: 'none', error: '没有可用的数据源' });
        expect(text.tone).toBe('error');
        expect(text.note).toContain('没有可用的数据源');
    });

    it('数字格式化与相对时间', () => {
        expect(formatCount(5214)).toBe('5,214');
        expect(formatCount(Number.NaN)).toBe('0');
        const now = 1_000_000_000_000;
        expect(relativeAge(now, now - 30_000)).toBe('刚刚');
        expect(relativeAge(now, now - 3 * 3_600_000)).toBe('3 小时前');
        expect(relativeAge(now, now - 2 * 86_400_000)).toBe('2 天前');
        expect(relativeAge(now, undefined)).toBe('');
    });
});

describe('键盘选择索引', () => {
    it('循环移动且 -1 起手', () => {
        expect(nextIndex(-1, 1, 3)).toBe(0);
        expect(nextIndex(-1, -1, 3)).toBe(2);
        expect(nextIndex(2, 1, 3)).toBe(0);
        expect(nextIndex(0, -1, 3)).toBe(2);
        expect(nextIndex(0, 1, 0)).toBe(-1);
    });
});

describe('照片筛选 Chip', () => {
    it('只列出真正生效的条件', () => {
        const filters = { ...defaultPhotoFilters(), album: '川西', tags: ['雪山'], tagMode: 'or' as const, rating: '5' };
        const chips = photoFilterChips(filters, 'newest');
        expect(chips.map((chip) => chip.key)).toEqual(['album', 'rating', 'tag:雪山']);
    });

    it('多标签时展示匹配方式，最早优先展示排序', () => {
        const filters = { ...defaultPhotoFilters(), search: '雪山', tags: ['雪山', '日出'], tagMode: 'and' as const };
        const chips = photoFilterChips(filters, 'oldest');
        expect(chips.map((chip) => chip.label)).toEqual(['搜索「雪山」', '#雪山', '#日出', '标签：全部匹配', '排序：最早优先']);
    });

    it('空条件返回空数组', () => {
        expect(photoFilterChips(defaultPhotoFilters(), 'newest')).toEqual([]);
    });
});
