import { Modal, Notice, type App } from 'obsidian';
import { debounce } from '../debounce';
import { countMatchingPhotos, linkedPhotoFacets, type CountedOption, type LinkedPhotoFacets } from '../facets';
import { defaultPhotoFilters, filterPhotos, sortPhotos } from '../photos';
import { serializePhotos } from '../shortcodes';
import type { PhotoFilters, PhotoItem, PhotosBlockParams } from '../types';
import type AstroBlogPublisherPlugin from '../main';
import { button, clear, el, image, input, label, select } from './dom';

const TOP_TAGS = 20;

export class PhotosPickerModal extends Modal {
    private filters: PhotoFilters = defaultPhotoFilters();
    private limit: number;
    private selected = new Set<string>();
    private sortOrder: 'newest' | 'oldest' = 'newest';
    private tagQuery = '';
    private tagsExpanded = false;
    private statusEl!: HTMLElement;
    private bodyEl!: HTMLElement;
    private resultsEl!: HTMLElement;
    private footerEl!: HTMLElement;
    private searchInput!: HTMLInputElement;
    private tagRow!: HTMLElement;
    private tagSearch!: HTMLInputElement;
    private tagToggle!: HTMLButtonElement;
    private facetSelects: Partial<Record<'album' | 'year' | 'camera' | 'lens' | 'focal' | 'rating', HTMLSelectElement>> = {};
    private facets: LinkedPhotoFacets = { albums: [], years: [], cameras: [], lenses: [], focals: [], ratings: [], tags: [] };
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
        clear(this.bodyEl);
        const filters = el('div', 'abp-photos-filters');
        this.buildFilters(filters);
        this.resultsEl = el('div', 'abp-photos-results');
        this.bodyEl.appendChild(filters);
        this.bodyEl.appendChild(this.resultsEl);
        this.buildFooter();
        this.refreshFacets();
        this.renderResults();
    }

    /** 任一筛选变化：重算其余维度的选项 → 更新下拉与标签 → 重绘结果。 */
    private applyFilterChange(): void {
        this.refreshFacets();
        this.renderResults();
    }

    private resetFilters(): void {
        const { limit } = this;
        this.filters = defaultPhotoFilters();
        this.limit = limit;
        this.tagQuery = '';
        this.tagsExpanded = false;
        if (this.searchInput) this.searchInput.value = '';
        if (this.tagSearch) this.tagSearch.value = '';
        const tagModeSelect = this.contentEl.querySelector<HTMLSelectElement>('[data-filter="tagMode"]');
        if (tagModeSelect) tagModeSelect.value = 'or';
        const sortSelect = this.contentEl.querySelector<HTMLSelectElement>('[data-filter="sort"]');
        if (sortSelect) sortSelect.value = 'newest';
        this.sortOrder = 'newest';
        this.applyFilterChange();
    }

    private buildFilters(container: HTMLElement): void {
        const head = el('div', 'abp-filters-head');
        head.appendChild(button('重置筛选', () => this.resetFilters(), 'abp-btn abp-btn-ghost'));
        container.appendChild(head);

        this.searchInput = input('搜索标题/描述/城市/相机/镜头/相册/标签…', this.filters.search);
        this.searchInput.addEventListener('input', () => {
            this.filters.search = this.searchInput.value;
            this.applyFilterChange();
        });
        container.appendChild(label('搜索', this.searchInput));

        const addSelect = (key: 'album' | 'year' | 'camera' | 'lens' | 'focal' | 'rating', labelText: string, allLabel: string) => {
            const node = select([{ value: '', label: allLabel }], this.filters[key]);
            node.addEventListener('change', () => {
                this.filters[key] = node.value;
                this.applyFilterChange();
            });
            this.facetSelects[key] = node;
            container.appendChild(label(labelText, node));
            return node;
        };
        addSelect('album', '相册', '全部相册');
        addSelect('year', '年份', '全部年份');
        addSelect('camera', '相机', '全部相机');
        addSelect('lens', '镜头', '全部镜头');
        addSelect('focal', '焦段', '全部焦段');
        addSelect('rating', '评分', '全部评分');

        const tagMode = select(
            [
                { value: 'or', label: '任一标签（OR）' },
                { value: 'and', label: '全部标签（AND）' }
            ],
            this.filters.tagMode
        );
        tagMode.dataset.filter = 'tagMode';
        tagMode.addEventListener('change', () => {
            this.filters.tagMode = tagMode.value === 'and' ? 'and' : 'or';
            this.applyFilterChange();
        });
        container.appendChild(label('标签匹配', tagMode));

        const sort = select(
            [
                { value: 'newest', label: '最新优先' },
                { value: 'oldest', label: '最早优先' }
            ],
            this.sortOrder
        );
        sort.dataset.filter = 'sort';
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

        const tagSection = el('div', 'abp-field abp-tag-field');
        const tagHead = el('span', 'abp-field-label');
        tagHead.setText('标签（可多选，随其它筛选联动）');
        tagSection.appendChild(tagHead);
        const tagTools = el('div', 'abp-tag-tools');
        this.tagSearch = input('搜索标签…', this.tagQuery);
        this.tagSearch.addEventListener('input', () => {
            this.tagQuery = this.tagSearch.value;
            this.tagsExpanded = this.tagQuery.trim() ? true : this.tagsExpanded;
            this.renderTags();
        });
        tagTools.appendChild(this.tagSearch);
        this.tagToggle = button('展开全部', () => {
            this.tagsExpanded = !this.tagsExpanded;
            this.renderTags();
        }, 'abp-btn abp-btn-ghost');
        tagTools.appendChild(this.tagToggle);
        tagSection.appendChild(tagTools);
        this.tagRow = el('div', 'abp-tag-row');
        tagSection.appendChild(this.tagRow);
        container.appendChild(tagSection);
    }

    private updateSelect(key: 'album' | 'year' | 'camera' | 'lens' | 'focal' | 'rating', allLabel: string, options: CountedOption[]): void {
        const node = this.facetSelects[key];
        if (!node) return;
        const current = this.filters[key];
        clear(node);
        const all = el('option', undefined, allLabel);
        all.value = '';
        node.appendChild(all);
        for (const option of options) {
            const item = el('option', undefined, `${option.label} (${option.count})`);
            item.value = option.value;
            node.appendChild(item);
        }
        if (current && !options.some((option) => option.value === current)) {
            const item = el('option', undefined, `${current} (0)`);
            item.value = current;
            node.appendChild(item);
        }
        node.value = current;
        node.disabled = options.length === 0 && !current;
    }

    private refreshFacets(): void {
        if (!this.resultsEl) return;
        const data = this.plugin.getPhotoData();
        const photos = data?.manifest.photos || [];
        const ratings = data?.ratings || {};
        this.facets = linkedPhotoFacets(photos, this.filters, ratings, data?.manifest.albums || []);
        this.updateSelect('album', '全部相册', this.facets.albums);
        this.updateSelect('year', '全部年份', this.facets.years);
        this.updateSelect('camera', '全部相机', this.facets.cameras);
        this.updateSelect('lens', '全部镜头', this.facets.lenses);
        this.updateSelect('focal', '全部焦段', this.facets.focals);
        this.updateSelect('rating', '全部评分', this.facets.ratings);
        const rating = this.facetSelects.rating;
        if (rating && data && !data.ratingsAvailable) {
            rating.disabled = true;
            rating.title = '评分数据暂不可用，已降级为无评分筛选';
        }
        this.renderTags();
    }

    private renderTags(): void {
        if (!this.tagRow) return;
        clear(this.tagRow);
        const selected = new Set(this.filters.tags.map((tag) => tag.toLowerCase()));
        const query = this.tagQuery.trim().toLowerCase();
        const all = this.facets.tags;
        const matched = query ? all.filter((entry) => entry.tag.toLowerCase().includes(query)) : all;
        const pinned = matched.filter((entry) => selected.has(entry.tag.toLowerCase()));
        const rest = matched.filter((entry) => !selected.has(entry.tag.toLowerCase()));
        const visibleRest = this.tagsExpanded || query ? rest : rest.slice(0, Math.max(0, TOP_TAGS - pinned.length));
        const visible = [...pinned, ...visibleRest];

        if (!visible.length) {
            this.tagRow.appendChild(el('span', 'abp-empty-inline', '当前条件下没有可用标签'));
        }
        for (const entry of visible) {
            const active = selected.has(entry.tag.toLowerCase());
            const chip = button(
                `${entry.tag} (${entry.count})`,
                () => {
                    const index = this.filters.tags.findIndex((tag) => tag.toLowerCase() === entry.tag.toLowerCase());
                    if (index >= 0) this.filters.tags.splice(index, 1);
                    else this.filters.tags.push(entry.tag);
                    this.applyFilterChange();
                },
                `abp-chip${active ? ' is-active' : ''}`
            );
            if (entry.count === 0) chip.classList.add('is-empty');
            this.tagRow.appendChild(chip);
        }

        const hiddenCount = rest.length - visibleRest.length;
        if (!query && (this.tagsExpanded || hiddenCount > 0)) {
            this.tagToggle.setText(this.tagsExpanded ? '收起' : `展开全部 (${all.length})`);
            this.tagToggle.style.display = '';
        } else {
            this.tagToggle.style.display = 'none';
        }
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
                ? `公开照片 ${all.length} 张 · ${data.manifest.albums.length} 个相册 · 当前条件 ${countMatchingPhotos(all, this.filters, data.ratings)} 张${data.warning ? ` · ${data.warning}` : ''}`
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
