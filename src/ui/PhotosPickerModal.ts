import { Modal, Notice, type App } from 'obsidian';
import { debounce } from '../debounce';
import {
    defaultPhotoFilters,
    filterPhotos,
    photoFacets,
    sortPhotos,
    type PhotoFacets
} from '../photos';
import { serializePhotos } from '../shortcodes';
import type { PhotoFilters, PhotoItem, PhotosBlockParams } from '../types';
import type AstroBlogPublisherPlugin from '../main';
import { button, clear, el, image, input, label, select } from './dom';

export class PhotosPickerModal extends Modal {
    private filters: PhotoFilters = defaultPhotoFilters();
    private limit: number;
    private selected = new Set<string>();
    private sortOrder: 'newest' | 'oldest' = 'newest';
    private statusEl!: HTMLElement;
    private bodyEl!: HTMLElement;
    private resultsEl!: HTMLElement;
    private footerEl!: HTMLElement;
    private searchInput!: HTMLInputElement;
    private tagRow!: HTMLElement;
    private facets: PhotoFacets = { years: [], cameras: [], lenses: [], focals: [], tags: [] };
    private readonly scheduleRender = debounce(() => this.renderResults(), 150);

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin
    ) {
        super(app);
        this.limit = Math.max(1, Math.min(500, plugin.settings.defaultLimit || 12));
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal abp-modal-wide');
        this.titleEl.setText('插入公开照片 / 动态相册');
        clear(this.contentEl);
        const head = el('div', 'abp-modal-head');
        this.statusEl = el('span', 'abp-status', '正在读取公开照片清单…');
        head.appendChild(this.statusEl);
        head.appendChild(button('刷新清单', async () => {
            this.statusEl.setText('刷新中…');
            const message = await this.plugin.reloadPhotos();
            new Notice(message);
            this.rebuild();
        }, 'abp-btn abp-btn-ghost'));
        this.contentEl.appendChild(head);
        this.bodyEl = el('div', 'abp-photos-layout');
        this.contentEl.appendChild(this.bodyEl);
        this.footerEl = el('div', 'abp-photos-footer');
        this.contentEl.appendChild(this.footerEl);
        void this.plugin.ensurePhotosLoaded().then(() => this.rebuild());
    }

    onClose(): void {
        this.scheduleRender.cancel();
        clear(this.contentEl);
    }

    private rebuild(): void {
        const data = this.plugin.getPhotoData();
        if (data && !data.ratingsAvailable) this.filters.rating = '';
        const publicIds = new Set((data?.manifest.photos || []).map((photo) => photo.id));
        for (const id of [...this.selected]) if (!publicIds.has(id)) this.selected.delete(id);
        this.facets = photoFacets(data?.manifest.photos || []);
        clear(this.bodyEl);
        const filters = el('div', 'abp-photos-filters');
        this.buildFilters(filters, data);
        this.resultsEl = el('div', 'abp-photos-results');
        this.bodyEl.appendChild(filters);
        this.bodyEl.appendChild(this.resultsEl);
        this.buildFooter();
        this.renderResults();
    }

    private buildFilters(container: HTMLElement, data: ReturnType<AstroBlogPublisherPlugin['getPhotoData']>): void {
        this.searchInput = input('搜索标题/描述/城市/相机/镜头/相册/标签…', this.filters.search);
        this.searchInput.addEventListener('input', () => {
            this.filters.search = this.searchInput.value;
            this.scheduleRender();
        });
        container.appendChild(label('搜索', this.searchInput));

        const albumOptions = [{ value: '', label: '全部相册' }, ...(data?.manifest.albums || []).map((album) => ({ value: album.slug, label: album.title }))];
        const album = select(albumOptions, this.filters.album);
        album.addEventListener('change', () => {
            this.filters.album = album.value;
            this.renderResults();
        });
        container.appendChild(label('相册', album));

        const makeSelect = (name: string, current: string, options: string[], labelText: string) => {
            const node = select([{ value: '', label: '全部' }, ...options.map((value) => ({ value, label: value }))], current);
            node.addEventListener('change', () => {
                (this.filters as unknown as Record<string, string>)[name] = node.value;
                this.renderResults();
            });
            container.appendChild(label(labelText, node));
        };
        makeSelect('year', this.filters.year, this.facets.years, '年份');
        makeSelect('camera', this.filters.camera, this.facets.cameras, '相机');
        makeSelect('lens', this.filters.lens, this.facets.lenses, '镜头');
        makeSelect('focal', this.filters.focal, this.facets.focals, '焦段');

        const rating = select(
            [
                { value: '', label: '全部评分' },
                { value: '5', label: '5 星' },
                { value: '4', label: '4 星' },
                { value: '3', label: '3 星' },
                { value: '2', label: '2 星' },
                { value: '1', label: '1 星' },
                { value: '0', label: '未评分' }
            ],
            this.filters.rating
        );
        if (data && !data.ratingsAvailable) {
            rating.disabled = true;
            rating.title = '评分数据暂不可用，已降级为无评分筛选';
        }
        rating.addEventListener('change', () => {
            this.filters.rating = rating.value;
            this.renderResults();
        });
        container.appendChild(label('评分', rating));

        const tagMode = select(
            [
                { value: 'or', label: '任一标签（OR）' },
                { value: 'and', label: '全部标签（AND）' }
            ],
            this.filters.tagMode
        );
        tagMode.addEventListener('change', () => {
            this.filters.tagMode = tagMode.value === 'and' ? 'and' : 'or';
            this.renderResults();
        });
        container.appendChild(label('标签匹配', tagMode));

        const sort = select(
            [
                { value: 'newest', label: '最新优先' },
                { value: 'oldest', label: '最早优先' }
            ],
            this.sortOrder
        );
        sort.addEventListener('change', () => {
            this.sortOrder = sort.value === 'oldest' ? 'oldest' : 'newest';
            this.renderResults();
        });
        container.appendChild(label('排序', sort));

        const limit = input('1–500', String(this.limit), 'number');
        limit.min = '1';
        limit.max = '500';
        limit.addEventListener('input', () => {
            const value = Number(limit.value);
            if (Number.isInteger(value) && value > 0 && value <= 500) {
                this.limit = value;
                this.scheduleRender();
            }
        });
        container.appendChild(label('预览/动态 limit', limit));

        this.tagRow = el('div', 'abp-tag-row');
        for (const tag of this.facets.tags.slice(0, 120)) {
            const chip = button(`${tag.tag} (${tag.count})`, () => {
                const index = this.filters.tags.indexOf(tag.tag);
                if (index >= 0) this.filters.tags.splice(index, 1);
                else this.filters.tags.push(tag.tag);
                chip.classList.toggle('is-active', this.filters.tags.includes(tag.tag));
                this.renderResults();
            }, `abp-chip${this.filters.tags.includes(tag.tag) ? ' is-active' : ''}`);
            this.tagRow.appendChild(chip);
        }
        container.appendChild(label('标签（可多选）', this.tagRow));
    }

    private buildFooter(): void {
        clear(this.footerEl);
        const info = el('span', 'abp-status');
        info.setAttribute('data-photos-info', 'true');
        this.footerEl.appendChild(info);
        this.footerEl.appendChild(
            button('插入动态相册', () => {
                const params = this.currentParams();
                try {
                    this.plugin.insertText(serializePhotos(params));
                    this.close();
                } catch (error) {
                    new Notice(`插入失败：${error instanceof Error ? error.message : String(error)}`);
                }
            }, 'abp-btn abp-btn-primary')
        );
        const lockBtn = button('锁定当前选中', () => {
            const ids = this.selectedPublicIds();
            if (!ids.length) return;
            try {
                this.plugin.insertText(serializePhotos({}, ids));
                this.close();
            } catch (error) {
                new Notice(`插入失败：${error instanceof Error ? error.message : String(error)}`);
            }
        }, 'abp-btn');
        lockBtn.setAttribute('data-lock-button', 'true');
        this.footerEl.appendChild(lockBtn);
    }

    private selectedPublicIds(): string[] {
        const publicIds = new Set((this.plugin.getPhotoData()?.manifest.photos || []).map((photo) => photo.id));
        return [...this.selected].filter((id) => publicIds.has(id));
    }

    private currentParams(): PhotosBlockParams {
        const params: PhotosBlockParams = { limit: this.limit };
        for (const key of ['search', 'album', 'year', 'camera', 'lens', 'focal', 'rating'] as const) {
            const value = this.filters[key];
            if (value) params[key] = value;
        }
        if (this.filters.tags.length) {
            params.tags = [...this.filters.tags];
            params.tagMode = this.filters.tagMode;
        }
        if (this.sortOrder === 'oldest') params.sort = 'oldest';
        return params;
    }

    private renderResults(): void {
        if (!this.resultsEl) return;
        const data = this.plugin.getPhotoData();
        const all = data?.manifest.photos || [];
        const matched = sortPhotos(filterPhotos(all, this.filters, data?.ratings || {}), this.sortOrder);
        const preview = matched.slice(0, Math.min(this.limit, 500));
        const info = this.footerEl.querySelector<HTMLElement>('[data-photos-info]');
        if (info) info.textContent = `匹配 ${matched.length} 张 · 显示 ${preview.length} 张 · 已选 ${this.selectedPublicIds().length} 张${data && !data.ratingsAvailable ? ' · 评分暂不可用' : ''}`;
        const lockBtn = this.footerEl.querySelector<HTMLButtonElement>('[data-lock-button]');
        if (lockBtn) lockBtn.disabled = this.selectedPublicIds().length === 0;
        this.statusEl.textContent = (
            data
                ? `公开照片 ${all.length} 张 · ${data.manifest.albums.length} 个相册${data.warning ? ` · ${data.warning}` : ''}`
                : this.plugin.getPhotoLoadError() || '照片清单尚未加载'
        );
        clear(this.resultsEl);
        if (!data) {
            this.resultsEl.appendChild(el('p', 'abp-empty', '没有可用的公开照片清单；请配置 photo-api 或刷新。'));
            return;
        }
        if (!preview.length) {
            this.resultsEl.appendChild(el('p', 'abp-empty', '没有符合筛选条件的公开照片。'));
            return;
        }
        const grid = el('div', 'abp-photo-grid');
        for (const photo of preview) {
            grid.appendChild(this.renderPhotoCard(photo));
        }
        this.resultsEl.appendChild(grid);
    }

    private renderPhotoCard(photo: PhotoItem): HTMLElement {
        const card = el('button', `abp-photo-card${this.selected.has(photo.id) ? ' is-selected' : ''}`);
        card.type = 'button';
        card.appendChild(image(photo.thumbUrl, photo.title || '照片', 'abp-photo-img'));
        const meta = el('span', 'abp-photo-meta');
        meta.appendChild(el('strong', 'abp-photo-title', photo.title || '(无标题)'));
        meta.appendChild(el('span', 'abp-photo-sub', [photo.city, photo.dateTaken ? String(photo.dateTaken).slice(0, 10) : ''].filter(Boolean).join(' · ')));
        card.appendChild(meta);
        card.addEventListener('click', () => {
            if (this.selected.has(photo.id)) this.selected.delete(photo.id);
            else this.selected.add(photo.id);
            card.classList.toggle('is-selected', this.selected.has(photo.id));
            this.renderResults();
        });
        return card;
    }
}
