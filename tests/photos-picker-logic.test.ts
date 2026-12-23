import { describe, expect, it } from 'vitest';
import { defaultPhotoFilters } from '../src/photos';
import {
    buildPhotosPickerOutput,
    buildSingleImageMarkdown,
    describePhotosPicker,
    matchGallerySelection,
    orderedSelectedPhotos,
    paginateItems,
    PHOTOS_PAGE_SIZE
} from '../src/ui/photos-picker-logic';
import type { PhotoItem } from '../src/types';

function photo(index: number): PhotoItem {
    const id = `ph_${String(index).padStart(2, '0')}`;
    return {
        id,
        albumIds: ['a1'],
        albumSlugs: ['jieqi'],
        title: `照片 ${index}`,
        caption: `说明 ${index}`,
        dateTaken: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
        originalUrl: `https://photos.996288.xyz/originals/${id}.jpg`,
        thumbUrl: `https://photos.996288.xyz/thumbs/${id}.webp`,
        visibility: 'public'
    };
}

const PHOTOS = Array.from({ length: 55 }, (_, index) => photo(index + 1));

describe('照片选择器分页（与 limit 解耦）', () => {
    it('55 张 / 每页 24 → 3 页，且不被 limit=12 截断', () => {
        expect(PHOTOS_PAGE_SIZE).toBe(24);
        const all = paginateItems(PHOTOS, 1, PHOTOS_PAGE_SIZE);
        expect(all.pages).toBe(3);
        expect(all.total).toBe(55);
        expect(all.items).toHaveLength(24);
        expect(all.items[0].id).toBe('ph_01');
        expect(all.items[23].id).toBe('ph_24');

        const second = paginateItems(PHOTOS, 2, PHOTOS_PAGE_SIZE);
        expect(second.items).toHaveLength(24);
        expect(second.items[0].id).toBe('ph_25');

        const third = paginateItems(PHOTOS, 3, PHOTOS_PAGE_SIZE);
        expect(third.items).toHaveLength(7);
        expect(third.items[6].id).toBe('ph_55');
    });

    it('页码越界自动收敛到最近合法页，空列表 1/1', () => {
        expect(paginateItems(PHOTOS, 0, 24).page).toBe(1);
        expect(paginateItems(PHOTOS, 99, 24).page).toBe(3);
        const empty = paginateItems([], 5, 24);
        expect(empty.page).toBe(1);
        expect(empty.pages).toBe(1);
        expect(empty.items).toEqual([]);
    });
});

describe('底栏唯一主按钮（合并锁定/插入 + 双模式）', () => {
    const base = { matchedCount: 55, page: 2, pages: 3, ratingsAvailable: true };
    it('相册模式：0 张动态相册，N 张锁定已选；编辑态文案切换', () => {
        expect(describePhotosPicker({ ...base, mode: 'album', selectedCount: 0, edit: false })).toEqual({
            label: '插入动态相册',
            disabled: false,
            info: '匹配 55 张 · 第 2/3 页 · 已选 0 张'
        });
        expect(describePhotosPicker({ ...base, mode: 'album', selectedCount: 0, edit: true }).label).toBe('更新动态相册');
        expect(describePhotosPicker({ ...base, mode: 'album', selectedCount: 3, edit: false }).label).toBe('插入已选照片 (3)');
        expect(describePhotosPicker({ ...base, mode: 'album', selectedCount: 3, edit: true }).label).toBe('更新已选照片 (3)');
    });

    it('照片模式：0 张禁用、1 张单图、>=2 张 Gallery；编辑态文案切换', () => {
        expect(describePhotosPicker({ ...base, mode: 'photo', selectedCount: 0, edit: false })).toMatchObject({
            label: '请先选择照片',
            disabled: true
        });
        expect(describePhotosPicker({ ...base, mode: 'photo', selectedCount: 1, edit: false }).label).toBe('插入单张照片');
        expect(describePhotosPicker({ ...base, mode: 'photo', selectedCount: 1, edit: true }).label).toBe('更新为单张照片');
        expect(describePhotosPicker({ ...base, mode: 'photo', selectedCount: 2, edit: false }).label).toBe('插入 Gallery (2 张)');
        expect(describePhotosPicker({ ...base, mode: 'photo', selectedCount: 4, edit: true }).label).toBe('更新 Gallery (4 张)');
    });

    it('评分不可用时补短提示', () => {
        const info = describePhotosPicker({ ...base, mode: 'album', selectedCount: 0, edit: false, ratingsAvailable: false }).info;
        expect(info).toContain('评分暂不可用');
    });
});

describe('主按钮输出序列化', () => {
    const filters = defaultPhotoFilters();
    it('相册模式：未选 → 动态 photos 块（含筛选、排序、limit）；已选 → 锁定 ids 且保持选择顺序', () => {
        const dynamic = buildPhotosPickerOutput({
            mode: 'album',
            filters: { ...filters, album: 'jieqi', tags: ['雪山'], tagMode: 'and' },
            limit: 12,
            sortOrder: 'oldest',
            allPhotos: PHOTOS,
            selectedIds: []
        });
        expect(dynamic).toContain('```photos');
        expect(dynamic).toContain('album: "jieqi"');
        expect(dynamic).toContain('sort: "oldest"');
        expect(dynamic).toContain('limit: 12');

        const locked = buildPhotosPickerOutput({
            mode: 'album',
            filters,
            limit: 12,
            sortOrder: 'newest',
            allPhotos: PHOTOS,
            selectedIds: ['ph_03', 'ph_01', 'missing_id']
        });
        expect(locked).toBe('```photos\nids: ["ph_03", "ph_01"]\n```');
    });

    it('照片模式：1 张输出单行 Markdown 图片，alt 的 ] 与换行被妥善处理', () => {
        const one = {
            ...PHOTOS[0],
            title: '图 ] 标题\n第二行',
            originalUrl: 'https://photos.996288.xyz/originals/a.jpg'
        };
        const text = buildPhotosPickerOutput({
            mode: 'photo',
            filters,
            limit: 12,
            sortOrder: 'newest',
            allPhotos: [one],
            selectedIds: [one.id]
        });
        expect(text).toBe('![图 \\] 标题 第二行](https://photos.996288.xyz/originals/a.jpg)');
        expect(text.split('\n')).toHaveLength(1);
    });

    it('单图 URL 不安全时拒绝输出', () => {
        expect(() => buildSingleImageMarkdown({ originalUrl: 'javascript:alert(1)', title: 'x' })).toThrow(/不安全/);
    });

    it('照片模式：>=2 张输出 gallery 多图块并保留勾选顺序', () => {
        const text = buildPhotosPickerOutput({
            mode: 'photo',
            filters,
            limit: 12,
            sortOrder: 'newest',
            allPhotos: PHOTOS,
            selectedIds: ['ph_05', 'ph_02', 'ph_04']
        });
        expect(text).toBe(
            [
                '```gallery',
                'https://photos.996288.xyz/originals/ph_05.jpg | 照片 5',
                'https://photos.996288.xyz/originals/ph_02.jpg | 照片 2',
                'https://photos.996288.xyz/originals/ph_04.jpg | 照片 4',
                '```'
            ].join('\n')
        );
    });

    it('照片模式：0 张拒绝输出', () => {
        expect(() =>
            buildPhotosPickerOutput({ mode: 'photo', filters, limit: 12, sortOrder: 'newest', allPhotos: PHOTOS, selectedIds: [] })
        ).toThrow(/请先选择照片/);
    });

    it('已选只保留公开清单内照片（按选择顺序）', () => {
        expect(orderedSelectedPhotos(PHOTOS.slice(0, 3), ['ph_03', 'nope', 'ph_01']).map((p) => p.id)).toEqual(['ph_03', 'ph_01']);
    });
});

describe('Gallery 编辑态回填', () => {
    it('按 originalUrl / thumbUrl 匹配公开照片并统计外链图片数', () => {
        const images = [
            { src: PHOTOS[1].originalUrl, alt: '照片 2' },
            { src: PHOTOS[4].thumbUrl, alt: '照片 5' },
            { src: 'https://external.example/cover.jpg', alt: '外链' }
        ];
        expect(matchGallerySelection(PHOTOS, images)).toEqual({ ids: ['ph_02', 'ph_05'], unmatched: 1 });
    });
});
