import { Modal, Notice, type App } from 'obsidian';
import { debounce } from '../debounce';
import { countMatchingPhotos, linkedPhotoFacets, type CountedOption, type LinkedPhotoFacets } from '../facets';
import { defaultPhotoFilters, filterPhotos, filtersFromParams, sortPhotos } from '../photos';
import type { GalleryImage } from '../shortcodes';
import type { PhotoFilters, PhotoItem, PhotosBlockParams } from '../types';
import type AstroBlogPublisherPlugin from '../main';
import { button, clear, el, image, input, label, select } from './dom';
import {
    buildPhotosPickerOutput,
    describePhotosPicker,
    matchGallerySelection,
    orderedSelectedPhotos,
    paginateItems,
    resolveAlbumForDescription,
    PHOTOS_PAGE_SIZE,
    type PickerMode
} from './photos-picker-logic';
import { photoFilterChips } from './ui-logic';

const TOP_TAGS = 20;

type FacetKey = 'album' | 'year' | 'camera' | 'lens' | 'focal' | 'rating';

export interface PhotosPickerEdit {
    /** 编辑态进入的模式（album / photo）。 */
    mode: PickerMode;
    /** 原 photos 块的动态筛选参数。 */
    params?: PhotosBlockParams;
    /** 原 photos 块的锁定 ids。 */
    ids?: string[];
    /** 原 gallery 块的图片清单。 */
    gallery?: GalleryImage[];
    /** 原块介绍（photos 的 caption 参数或块后 *介绍* 行）。 */
    caption?: string;
}

export interface PhotosPickerModalOptions {
    edit?: PhotosPickerEdit;
    /** 新建态初始标签（如从「插入 gallery 多图」入口进入 photo 标签）。 */
    initialMode?: PickerMode;
    /** 提交回调（编辑态由 main.ts 传入，负责围栏校验与原地替换）；抛错则保留弹窗并提示。 */
    onSubmit?: (text: string) => void;
}

export class PhotosPickerModal extends Modal {
    private mode: PickerMode = 'album';
    private filters: PhotoFilters = defaultPhotoFilters();
    private limit: number;
    private selected = new Set<string>();
    private sortOrder: 'newest' | 'oldest' = 'newest';
    private page = 1;
    private pageItems: PhotoItem[] = [];
    private tagQuery = '';
    private tagsExpanded = false;
    private statusEl!: HTMLElement;
    private modeEl!: HTMLElement;
    private bodyEl!: HTMLElement;
    private chipsEl!: HTMLElement;
    private resultsEl!: HTMLElement;
    private pagerEl!: HTMLElement;
    private footerEl!: HTMLElement;
    private captionInput!: HTMLInputElement;
    private caption: string;
    private searchInput!: HTMLInputElement;
    private tagRow!: HTMLElement;
    private tagSearch!: HTMLInputElement;
    private tagToggle!: HTMLButtonElement;
    private sortSelect!: HTMLSelectElement;
    private tagModeSelect!: HTMLSelectElement;
    private limitField!: HTMLElement;
    private clearBtn!: HTMLButtonElement;
    private primaryBtn!: HTMLButtonElement;
    private facetSelects: Partial<Record<FacetKey, HTMLSelectElement>> = {};
    private facets: LinkedPhotoFacets = { albums: [], years: [], cameras: [], lenses: [], focals: [], ratings: [], tags: [] };
    private readonly options: PhotosPickerModalOptions;
    private readonly isEdit: boolean;
    private pendingGallery: GalleryImage[] | null = null;
    private galleryApplied = false;
    private galleryUnmatched = 0;
    private readonly scheduleRender = debounce(() => this.renderResults(), 150);

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin,
        options: PhotosPickerModalOptions = {}
    ) {
        super(app);
        this.options = options;
        this.isEdit = Boolean(options.edit);
        this.limit = Math.max(1, Math.min(500, plugin.settings.defaultLimit || 12));
        this.caption = String(options.edit?.caption ?? options.edit?.params?.caption ?? '').replace(/\s+/g, ' ').trim();
        const edit = options.edit;
        if (!edit && options.initialMode) this.mode = options.initialMode;
        if (edit) {
            this.mode = edit.mode;
            if (edit.mode === 'album') {
                if (edit.ids?.length) {
                    this.selected = new Set(edit.ids.map((id) => String(id).trim()).filter(Boolean));
                } else if (edit.params) {
                    this.filters = filtersFromParams(edit.params);
                    this.sortOrder = edit.params.sort === 'oldest' ? 'oldest' : 'newest';
                    const limit = Number(edit.params.limit);
                    if (Number.isInteger(limit) && limit > 0 && limit <= 500) this.limit = limit;
                }
            } else if (edit.gallery?.length) {
                this.pendingGallery = edit.gallery;
            }
        }
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal', 'abp-modal-wide', 'abp-modal-photos');
        this.titleEl.setText(this.isEdit ? '修改公开照片 / 动态相册' : '插入公开照片 / 动态相册');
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
        this.modeEl = el('div', 'abp-mode-switch');
        this.modeEl.setAttribute('role', 'tablist');
        this.contentEl.appendChild(this.modeEl);
        this.renderModeSwitch();
        this.bodyEl = el('div', 'abp-photos-layout');
        this.contentEl.appendChild(this.bodyEl);
        // 介绍栏独立于筛选 body，筛选重绘时不会丢失焦点或输入值
        this.contentEl.appendChild(this.buildCaptionBar());
        this.footerEl = el('div', 'abp-photos-footer');
        this.contentEl.appendChild(this.footerEl);
        void this.plugin.ensurePhotosLoaded().then(() => this.rebuild());
    }

    onClose(): void {
        this.scheduleRender.cancel();
        clear(this.contentEl);
    }

    private renderModeSwitch(): void {
        if (!this.modeEl) return;
        clear(this.modeEl);
        const entries: Array<{ mode: PickerMode; label: string }> = [
            { mode: 'album', label: '相册' },
            { mode: 'photo', label: '照片' }
        ];
        for (const entry of entries) {
            const active = this.mode === entry.mode;
            const btn = button(entry.label, () => {
                if (this.mode === entry.mode) return;
                this.mode = entry.mode;
                this.page = 1;
                this.renderModeSwitch();
                this.syncModeUi();
                this.renderResults();
            }, `abp-mode-btn${active ? ' is-active' : ''}`);
            btn.setAttribute('data-mode', entry.mode);
            btn.setAttribute('aria-pressed', String(active));
            this.modeEl.appendChild(btn);
        }
    }

    private syncModeUi(): void {
        if (this.limitField) this.limitField.style.display = this.mode === 'album' ? '' : 'none';
    }

    private rebuild(): void {
        const data = this.plugin.getPhotoData();
        if (!data) {
            if (!this.bodyEl) return;
        }
        if (data) {
            if (!data.ratingsAvailable) this.filters.rating = '';
            const publicIds = new Set(data.manifest.photos.map((photo) => photo.id));
            for (const id of [...this.selected]) if (!publicIds.has(id)) this.selected.delete(id);
            if (this.pendingGallery && !this.galleryApplied) {
                const matched = matchGallerySelection(data.manifest.photos, this.pendingGallery);
                this.selected = new Set(matched.ids);
                this.galleryUnmatched = matched.unmatched;
                this.galleryApplied = true;
            }
        }
        if (!this.bodyEl) return;
        clear(this.bodyEl);
        const filters = el('div', 'abp-photos-filters');
        this.buildFilters(filters);
        const right = el('div', 'abp-photos-right');
        this.chipsEl = el('div', 'abp-filter-chips');
        this.resultsEl = el('div', 'abp-photos-results');
        this.pagerEl = el('div', 'abp-pager abp-photos-pager');
        right.appendChild(this.chipsEl);
        right.appendChild(this.resultsEl);
        right.appendChild(this.pagerEl);
        this.bodyEl.appendChild(filters);
        this.bodyEl.appendChild(right);
        this.buildFooter();
        this.syncModeUi();
        this.refreshFacets();
        this.renderResults();
    }

    /** 任一筛选变化：回到第 1 页、重算其余维度选项 → 更新下拉与标签 → 重绘结果。 */
    private applyFilterChange(): void {
        this.page = 1;
        this.refreshFacets();
        this.renderResults();
    }

    private resetFilters(): void {
        const { limit } = this;
        this.filters = defaultPhotoFilters();
        this.limit = limit;
        this.page = 1;
        this.tagQuery = '';
        this.tagsExpanded = false;
        if (this.searchInput) this.searchInput.value = '';
        if (this.tagSearch) this.tagSearch.value = '';
        this.sortOrder = 'newest';
        if (this.sortSelect) this.sortSelect.value = 'newest';
        if (this.tagModeSelect) this.tagModeSelect.value = 'or';
        const limitInput = this.contentEl.querySelector<HTMLInputElement>('[data-filter="limit"]');
        if (limitInput) limitInput.value = String(this.limit);
        this.applyFilterChange();
    }

    private buildFilters(container: HTMLElement): void {
        const head = el('div', 'abp-filters-head');
        head.appendChild(el('span', 'abp-filters-title', '筛选'));
        head.appendChild(button('重置', () => this.resetFilters(), 'abp-btn abp-btn-ghost'));
        container.appendChild(head);

        this.searchInput = input('搜索标题 / 城市 / 相机…', this.filters.search);
        this.searchInput.addEventListener('input', () => {
            this.filters.search = this.searchInput.value;
            this.applyFilterChange();
        });
        container.appendChild(label('搜索', this.searchInput));

        const addSelect = (key: FacetKey, labelText: string, allLabel: string): HTMLSelectElement => {
            const node = select([{ value: '', label: allLabel }], this.filters[key]);
            node.addEventListener('change', () => {
                this.filters[key] = node.value;
                this.applyFilterChange();
            });
            this.facetSelects[key] = node;
            return node;
        };

        // 基础
        const basics = this.group(container, '基础');
        const basicsGrid = el('div', 'abp-filter-grid');
        basicsGrid.appendChild(label('相册', addSelect('album', '相册', '全部相册')));
        basicsGrid.appendChild(label('年份', addSelect('year', '年份', '全部年份')));
        basics.appendChild(basicsGrid);

        // 器材参数
        const gear = this.group(container, '器材参数');
        const gearGrid = el('div', 'abp-filter-grid');
        gearGrid.appendChild(label('相机', addSelect('camera', '相机', '全部相机')));
        gearGrid.appendChild(label('镜头', addSelect('lens', '镜头', '全部镜头')));
        gearGrid.appendChild(label('焦段', addSelect('focal', '焦段', '全部焦段')));
        gearGrid.appendChild(label('评分', addSelect('rating', '评分', '全部评分')));
        gear.appendChild(gearGrid);

        // 输出
        const output = this.group(container, '输出');
        const outputGrid = el('div', 'abp-filter-grid');
        this.sortOrder = this.sortOrder === 'oldest' ? 'oldest' : 'newest';
        this.sortSelect = select(
            [
                { value: 'newest', label: '最新优先' },
                { value: 'oldest', label: '最早优先' }
            ],
            this.sortOrder
        );
        this.sortSelect.dataset.filter = 'sort';
        this.sortSelect.addEventListener('change', () => {
            this.sortOrder = this.sortSelect.value === 'oldest' ? 'oldest' : 'newest';
            this.page = 1;
            this.renderResults();
        });
        outputGrid.appendChild(label('排序', this.sortSelect));
        const limit = input('1–500', String(this.limit), 'number');
        limit.min = '1';
        limit.max = '500';
        limit.dataset.filter = 'limit';
        limit.addEventListener('input', () => {
            const value = Number(limit.value);
            if (Number.isInteger(value) && value > 0 && value <= 500) {
                this.limit = value;
                this.scheduleRender();
            }
        });
        this.limitField = label('动态输出上限', limit);
        outputGrid.appendChild(this.limitField);
        output.appendChild(outputGrid);
        this.tagModeSelect = select(
            [
                { value: 'or', label: '任一标签（OR）' },
                { value: 'and', label: '全部标签（AND）' }
            ],
            this.filters.tagMode
        );
        this.tagModeSelect.dataset.filter = 'tagMode';
        this.tagModeSelect.addEventListener('change', () => {
            this.filters.tagMode = this.tagModeSelect.value === 'and' ? 'and' : 'or';
            this.applyFilterChange();
        });
        output.appendChild(label('标签匹配', this.tagModeSelect));

        // 标签
        const tags = this.group(container, '标签');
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
        tags.appendChild(tagTools);
        this.tagRow = el('div', 'abp-tag-row');
        tags.appendChild(this.tagRow);
    }

    private group(container: HTMLElement, title: string): HTMLElement {
        const group = el('section', 'abp-filter-group');
        group.appendChild(el('div', 'abp-filter-group-title', title));
        container.appendChild(group);
        return group;
    }

    private updateSelect(key: FacetKey, allLabel: string, options: CountedOption[]): void {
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

    /** 顶部已选条件 Chip：一眼看到当前生效的筛选，单项可 × 移除。 */
    private renderFilterChips(): void {
        if (!this.chipsEl) return;
        clear(this.chipsEl);
        if (this.galleryApplied && this.galleryUnmatched > 0) {
            this.chipsEl.appendChild(
                el('span', 'abp-gallery-hint', `原 gallery 含 ${this.galleryUnmatched} 张外链图片不在公开照片清单中，保存更新将移除。`)
            );
        }
        const chips = photoFilterChips(this.filters, this.sortOrder);
        if (!chips.length) {
            this.chipsEl.appendChild(el('span', 'abp-empty-inline', '未设置筛选条件：按最新优先输出动态相册'));
            return;
        }
        this.chipsEl.appendChild(el('span', 'abp-filter-chips-title', '筛选条件'));
        for (const chip of chips) {
            const node = button(`${chip.label} ×`, () => this.removeFilter(chip.key), 'abp-chip abp-chip-filter');
            node.title = `移除 ${chip.label}`;
            node.dataset.filterKey = chip.key;
            this.chipsEl.appendChild(node);
        }
    }

    private removeFilter(key: string): void {
        if (key === 'search') {
            this.filters.search = '';
            if (this.searchInput) this.searchInput.value = '';
        } else if (key === 'sort') {
            this.sortOrder = 'newest';
            if (this.sortSelect) this.sortSelect.value = 'newest';
        } else if (key === 'tagMode') {
            this.filters.tagMode = 'or';
            if (this.tagModeSelect) this.tagModeSelect.value = 'or';
        } else if (key.startsWith('tag:')) {
            const name = key.slice(4).toLowerCase();
            this.filters.tags = this.filters.tags.filter((tag) => tag.toLowerCase() !== name);
            if (this.filters.tags.length < 2) this.filters.tagMode = 'or';
        } else if (key === 'album' || key === 'year' || key === 'camera' || key === 'lens' || key === 'focal' || key === 'rating') {
            this.filters[key] = '';
        }
        this.applyFilterChange();
    }

    private buildCaptionBar(): HTMLElement {
        const bar = el('div', 'abp-photos-caption-bar');
        bar.setAttribute('data-caption-bar', 'true');
        const row = el('div', 'abp-photos-caption-row');
        this.captionInput = input('相册介绍（可选）：动态相册写入 caption 参数，普通多图/单图写入图注行；留空不显示', this.caption);
        this.captionInput.setAttribute('data-album-caption', 'true');
        this.captionInput.addEventListener('input', () => {
            this.caption = this.captionInput.value;
        });
        row.appendChild(label('相册介绍', this.captionInput));
        row.appendChild(button('填入相册简介', () => {
            const data = this.plugin.getPhotoData();
            const photos = data?.manifest.photos || [];
            const album = resolveAlbumForDescription(data?.manifest.albums || [], this.filters, orderedSelectedPhotos(photos, this.selected));
            if (!album) {
                new Notice('请先选择「相册」筛选，或点选属于同一相册的照片后再填入简介');
                return;
            }
            const desc = String(album.description || '').replace(/\s+/g, ' ').trim();
            if (!desc) {
                new Notice(`相册「${album.title}」还没有简介，可先在相册后台补充或手动输入`);
                return;
            }
            this.caption = desc;
            this.captionInput.value = desc;
            new Notice(`已填入「${album.title}」的简介，可继续修改`);
        }, 'abp-btn abp-btn-ghost abp-caption-fill-btn'));
        bar.appendChild(row);
        return bar;
    }

    private buildFooter(): void {
        clear(this.footerEl);
        const info = el('span', 'abp-status');
        info.setAttribute('data-photos-info', 'true');
        this.footerEl.appendChild(info);
        const actions = el('div', 'abp-photos-footer-actions');
        this.clearBtn = button('清空已选', () => {
            this.selected.clear();
            this.renderResults();
        }, 'abp-btn abp-btn-ghost');
        this.clearBtn.setAttribute('data-clear-button', 'true');
        this.clearBtn.disabled = true;
        actions.appendChild(this.clearBtn);
        this.primaryBtn = button('插入动态相册', () => this.submit(), 'abp-btn abp-btn-primary');
        this.primaryBtn.setAttribute('data-primary-button', 'true');
        actions.appendChild(this.primaryBtn);
        this.footerEl.appendChild(actions);
    }

    private submit(): void {
        try {
            const data = this.plugin.getPhotoData();
            const output = buildPhotosPickerOutput({
                mode: this.mode,
                filters: this.filters,
                limit: this.limit,
                sortOrder: this.sortOrder,
                allPhotos: data?.manifest.photos || [],
                selectedIds: this.selected,
                caption: this.caption
            });
            if (this.options.onSubmit) this.options.onSubmit(output);
            else this.plugin.insertText(output);
            this.close();
        } catch (error) {
            new Notice(`${this.isEdit ? '更新' : '插入'}失败：${error instanceof Error ? error.message : String(error)}`);
        }
    }

    private renderPager(paged: { page: number; pages: number; total: number }): void {
        clear(this.pagerEl);
        if (paged.total === 0) return;
        const prev = button('‹ 上一页', () => {
            if (this.page <= 1) return;
            this.page -= 1;
            this.renderResults();
        }, 'abp-btn abp-btn-ghost');
        prev.disabled = paged.page <= 1;
        const next = button('下一页 ›', () => {
            if (this.page >= paged.pages) return;
            this.page += 1;
            this.renderResults();
        }, 'abp-btn abp-btn-ghost');
        next.disabled = paged.page >= paged.pages;
        this.pagerEl.appendChild(prev);
        this.pagerEl.appendChild(el('span', 'abp-pager-text', `${paged.page} / ${paged.pages}`));
        this.pagerEl.appendChild(next);
    }

    private renderResults(): void {
        if (!this.resultsEl) return;
        const data = this.plugin.getPhotoData();
        const all = data?.manifest.photos || [];
        const ratings = data?.ratings || {};
        const matched = sortPhotos(filterPhotos(all, this.filters, ratings), this.sortOrder);
        const paged = paginateItems(matched, this.page, PHOTOS_PAGE_SIZE);
        this.page = paged.page;
        this.pageItems = paged.items;
        const selected = orderedSelectedPhotos(all, this.selected);
        const action = describePhotosPicker({
            mode: this.mode,
            selectedCount: selected.length,
            edit: this.isEdit,
            matchedCount: matched.length,
            page: paged.page,
            pages: paged.pages,
            ratingsAvailable: data ? data.ratingsAvailable : true
        });
        this.renderFilterChips();
        const info = this.footerEl?.querySelector<HTMLElement>('[data-photos-info]');
        if (info) info.textContent = action.info;
        if (this.clearBtn) this.clearBtn.disabled = selected.length === 0;
        if (this.primaryBtn) {
            this.primaryBtn.setText(action.label);
            this.primaryBtn.disabled = action.disabled;
        }
        this.renderPager(paged);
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
        if (!paged.items.length) {
            this.resultsEl.appendChild(el('p', 'abp-empty', '没有符合筛选条件的公开照片。'));
            return;
        }
        const grid = el('div', 'abp-photo-grid');
        for (const photo of paged.items) {
            grid.appendChild(this.renderPhotoCard(photo));
        }
        this.resultsEl.appendChild(grid);
    }

    private renderPhotoCard(photo: PhotoItem): HTMLElement {
        const card = el('button', `abp-photo-card${this.selected.has(photo.id) ? ' is-selected' : ''}`);
        card.type = 'button';
        card.appendChild(image(photo.thumbUrl, photo.title || '照片', 'abp-photo-img'));
        card.appendChild(el('span', 'abp-photo-check', '✓'));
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
