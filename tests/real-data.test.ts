import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeCardsIndex } from '../src/cards';
import { normalizePhotoManifest } from '../src/photos';
import { CARD_KINDS } from '../src/types';

const referenceRoot = path.resolve(process.cwd(), '..', 'astro-book-photos');
const pickerFile = path.join(referenceRoot, 'cache', 'cards-picker-index.json');
const photosFile = path.join(referenceRoot, 'src', 'data', 'photos.json');

describe('与一期真实公开数据兼容（只读）', () => {
    it('真实 cards-picker-index.json 覆盖 8 类且只保留公开条目', () => {
        if (!existsSync(pickerFile)) {
            expect(true).toBe(true);
            return;
        }
        const snapshot = normalizeCardsIndex(JSON.parse(readFileSync(pickerFile, 'utf8')));
        expect(snapshot.items.length).toBeGreaterThan(5000);
        for (const kind of CARD_KINDS) {
            expect(snapshot.items.some((item) => item.kind === kind), kind).toBe(true);
        }
        for (const item of snapshot.items) {
            if (item.visibility !== undefined) expect(String(item.visibility).toUpperCase()).toBe('PUBLIC');
        }
    });

    it('真实 photos.json 归一化后只含 public 照片', () => {
        if (!existsSync(photosFile)) {
            expect(true).toBe(true);
            return;
        }
        const manifest = normalizePhotoManifest(JSON.parse(readFileSync(photosFile, 'utf8')));
        expect(manifest.photos.length).toBeGreaterThan(0);
        for (const photo of manifest.photos) expect(photo.visibility).toBe('public');
    });
});
