import { Modal, Notice, type App } from 'obsidian';
import { cardKindLabel, cardPickerFacets, filterCardsAdvanced, paginateCards, sortCards, type CardPickerFacets } from '../cards';
import { debounce } from '../debounce';
import { serializeCard } from '../shortcodes';
import { CARD_KINDS, type CardKind, type PickerCard } from '../types';
import type AstroBlogPublisherPlugin from '../main';
import { button, clear, el, image, input, select } from './dom';
import { nextIndex } from './ui-logic';

export interface CardPickerModalOptions {
    /** 编辑态：默认选中原 kind，定位并标记原 id 为「当前」。 */
    edit?: { kind: CardKind; id: string };
    /** 提交回调（编辑态由 main.ts 传入，负责围栏校验与原地替换）；抛错则保留弹窗并提示。 */
    onSubmit?: (text: string) => void;
}

export class CardPickerModal extends Modal {
    private kind: CardKind | 'all' = 'all';
    private query = '';
    private year = '';
    private tag = '';
    private page = 1;
    private activeIndex = -1;
    private pageItems: PickerCard[] = [];
    private statusEl!: HTMLElement;
    private leftEl!: HTMLElement;
    private listEl!: HTMLElement;
    private pagerEl!: HTMLElement;
    private search!: HTMLInputElement;
    private yearSelect!: HTMLSelectElement;
    private tagSelect!: HTMLSelectElement;
    private resetBtn!: HTMLButtonElement;
    private kindRow!: HTMLElement;
    private keyBound = false;
    private readonly edit?: { kind: CardKind; id: string };
    private readonly onSubmit?: (text: string) => void;
    private initialLocate = false;
    private facets: CardPickerFacets = { kinds: [], years: [], tags: [], total: 0 };
    private readonly scheduleRender = debounce(() => {
        this.page = 1;
        this.renderAll();
    }, 150);

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin,
        options: CardPickerModalOptions = {}
    ) {
        super(app);
        this.edit = options.edit;
        this.onSubmit = options.onSubmit;
        this.kind = options.edit?.kind ?? 'all';
        this.initialLocate = Boolean(options.edit);
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal', 'abp-modal-cards');
        this.titleEl.setText(this.edit ? '修改公开时间线卡片' : '插入公开时间线卡片');
        const root = this.contentEl;
        clear(root);

        const head = el('div', 'abp-modal-head');
        this.statusEl = el('span', 'abp-status', '正在读取卡片索引…');
        head.appendChild(this.statusEl);
        head.appendChild(button('刷新索引', async () => {
            this.statusEl.setText('刷新中…');
            const message = await this.plugin.reloadCards();
            new Notice(message);
            this.renderAll();
        }, 'abp-btn abp-btn-ghost'));
        root.appendChild(head);

        const layout = el('div', 'abp-cards-layout');
        this.leftEl = el('div', 'abp-cards-filters');
        layout.appendChild(this.leftEl);

        const filtersHead = el('div', 'abp-filters-head');
        filtersHead.appendChild(el('span', 'abp-filters-title', '筛选'));
        this.resetBtn = button('清空', () => this.resetFilters(), 'abp-btn abp-btn-ghost');
        filtersHead.appendChild(this.resetBtn);
        this.leftEl.appendChild(filtersHead);

        const searchWrap = el('label', 'abp-field');
        searchWrap.appendChild(el('span', 'abp-field-label', '搜索'));
        this.search = input('搜索标题、摘要、标签…', this.query);
        this.search.addEventListener('input', () => {
            this.query = this.search.value;
            this.scheduleRender();
        });
        searchWrap.appendChild(this.search);
        this.leftEl.appendChild(searchWrap);

        const kindGroup = el('section', 'abp-filter-group');
        kindGroup.appendChild(el('div', 'abp-filter-group-title', '类别'));
        this.kindRow = el('div', 'abp-kind-row');
        kindGroup.appendChild(this.kindRow);
        this.leftEl.appendChild(kindGroup);

        const yearWrap = el('label', 'abp-field');
        yearWrap.appendChild(el('span', 'abp-field-label', '年份'));
        this.yearSelect = select([{ value: '', label: '全部年份' }], this.year);
        this.yearSelect.setAttribute('aria-label', '年份');
        this.yearSelect.addEventListener('change', () => {
            this.year = this.yearSelect.value;
            this.page = 1;
            this.renderAll();
        });
        yearWrap.appendChild(this.yearSelect);
        this.leftEl.appendChild(yearWrap);

        const tagWrap = el('label', 'abp-field');
        tagWrap.appendChild(el('span', 'abp-field-label', '标签'));
        this.tagSelect = select([{ value: '', label: '全部标签' }], this.tag);
        this.tagSelect.setAttribute('aria-label', '高频标签');
        this.tagSelect.addEventListener('change', () => {
            this.tag = this.tagSelect.value;
            this.page = 1;
            this.renderAll();
        });
        tagWrap.appendChild(this.tagSelect);
        this.leftEl.appendChild(tagWrap);

        const right = el('div', 'abp-cards-right');
        const hint = el('p', 'abp-keyboard-hint', '支持 ↑/↓/←/→ 选择、Enter 直接插入/更新');
        right.appendChild(hint);
        this.listEl = el('div', 'abp-card-list');
        right.appendChild(this.listEl);
        this.pagerEl = el('div', 'abp-pager abp-pager-sticky');
        right.appendChild(this.pagerEl);
        layout.appendChild(right);
        root.appendChild(layout);

        if (!this.keyBound) {
            this.modalEl.addEventListener('keydown', (event) => this.onKeyDown(event));
            this.keyBound = true;
        }
        this.renderAll();
        void this.plugin.ensureCardsLoaded().then(() => {
            this.initialLocate = Boolean(this.edit);
            this.renderAll();
        });
    }

    onClose(): void {
        this.scheduleRender.cancel();
        clear(this.contentEl);
    }

    private currentFilter() {
        return { kind: this.kind, query: this.query, year: this.year, tag: this.tag } as const;
    }

    private resetFilters(): void {
        this.kind = 'all';
        this.year = '';
        this.tag = '';
        this.query = '';
        if (this.search) this.search.value = '';
        this.page = 1;
        this.renderAll();
    }

    private renderAll(): void {
        this.facets = cardPickerFacets(this.plugin.getCards(), this.currentFilter());
        this.renderKinds();
        this.renderFilters();
        this.renderList();
    }

    private renderKinds(): void {
        if (!this.kindRow) return;
        clear(this.kindRow);
        const counts = new Map(this.facets.kinds.map((entry) => [entry.kind, entry.count]));
        const items: Array<{ key: CardKind | 'all'; label: string }> = [
            { key: 'all', label: '全部' },
            ...CARD_KINDS.map((kind) => ({ key: kind, label: cardKindLabel(kind) }))
        ];
        for (const item of items) {
            const btn = button(item.label, () => {
                this.kind = item.key;
                this.page = 1;
                this.renderAll();
            }, `abp-chip${this.kind === item.key ? ' is-active' : ''}`);
            btn.appendChild(el('span', 'abp-chip-count', String(counts.get(item.key) ?? 0)));
            this.kindRow.appendChild(btn);
        }
    }

    /** 年份 / 标签只在当前 kind + 搜索词范围内联动；清空按钮恢复全部条件。 */
    private renderFilters(): void {
        clear(this.yearSelect);
        const yearAll = el('option', undefined, '全部年份');
        yearAll.value = '';
        this.yearSelect.appendChild(yearAll);
        for (const entry of this.facets.years) {
            const option = el('option', undefined, `${entry.value} (${entry.count})`);
            option.value = entry.value;
            this.yearSelect.appendChild(option);
        }
        this.yearSelect.value = this.year;
        this.yearSelect.disabled = this.facets.years.length === 0 && !this.year;

        clear(this.tagSelect);
        const tagAll = el('option', undefined, '全部标签');
        tagAll.value = '';
        this.tagSelect.appendChild(tagAll);
        const tagOptions = this.facets.tags
            .slice(0, 60)
            .map((entry) => ({ value: entry.tag, label: `${entry.tag} (${entry.count})` }));
        // 已选标签若被 60 条上限截掉，仍补回下拉并选中，避免显示成「全部标签」。
        if (this.tag && !tagOptions.some((entry) => entry.value.toLowerCase() === this.tag.toLowerCase())) {
            const picked = this.facets.tags.find((entry) => entry.tag.toLowerCase() === this.tag.toLowerCase());
            tagOptions.push({ value: this.tag, label: `${this.tag} (${picked?.count ?? 0})` });
        }
        for (const entry of tagOptions) {
            const option = el('option', undefined, entry.label);
            option.value = entry.value;
            this.tagSelect.appendChild(option);
        }
        this.tagSelect.value = this.tag;
        this.tagSelect.disabled = this.facets.tags.length === 0 && !this.tag;

        const hasFilter = Boolean(this.year || this.tag || this.query || this.kind !== 'all');
        this.resetBtn.disabled = !hasFilter;
    }

    private renderList(): void {
        const all = sortCards(filterCardsAdvanced(this.plugin.getCards(), this.currentFilter()));
        const pageSize = Math.max(1, this.plugin.settings.cardsPageSize);
        if (this.initialLocate && this.edit) {
            this.initialLocate = false;
            const index = all.findIndex((item) => item.kind === this.edit?.kind && item.id === this.edit?.id);
            if (index >= 0) {
                this.page = Math.floor(index / pageSize) + 1;
                this.activeIndex = index % pageSize;
            }
        }
        const page = paginateCards(all, this.page, pageSize);
        this.page = page.page;
        this.pageItems = page.items;
        if (this.activeIndex < 0) this.activeIndex = page.items.length ? 0 : -1;
        if (this.activeIndex >= page.items.length) this.activeIndex = page.items.length ? page.items.length - 1 : -1;
        clear(this.listEl);
        clear(this.pagerEl);
        const parts = [`${page.total} 条公开卡片`];
        if (this.query) parts.push(`搜索「${this.query}」`);
        if (this.year) parts.push(String(this.year));
        if (this.tag) parts.push(`#${this.tag}`);
        this.statusEl.setText(parts.join(' · '));
        if (!all.length) {
            this.listEl.appendChild(el('p', 'abp-empty', this.plugin.getCards().length ? '没有匹配的卡片' : '卡片索引为空或尚未加载'));
            this.activeIndex = -1;
            return;
        }
        page.items.forEach((item, index) => {
            const isCurrent = Boolean(this.edit && item.kind === this.edit.kind && item.id === this.edit.id);
            const row = el('button', `abp-card-row${index === this.activeIndex ? ' is-active' : ''}${isCurrent ? ' is-current' : ''}`);
            row.type = 'button';
            row.dataset.index = String(index);
            row.appendChild(image(item.thumb, item.title, 'abp-card-thumb'));
            const body = el('span', 'abp-card-row-body');
            const head = el('span', 'abp-card-row-head');
            head.appendChild(el('span', `abp-badge kind-${item.kind}`, cardKindLabel(item.kind)));
            head.appendChild(el('strong', 'abp-card-row-title', item.title));
            if (isCurrent) head.appendChild(el('span', 'abp-badge is-current', '当前'));
            body.appendChild(head);
            const meta = el('span', 'abp-card-row-meta');
            if (item.date) meta.appendChild(el('span', undefined, String(item.date).slice(0, 10)));
            if (item.tags?.length) meta.appendChild(el('span', undefined, item.tags.slice(0, 3).join(' · ')));
            body.appendChild(meta);
            body.appendChild(el('span', 'abp-card-row-snippet', item.snippet || '无摘要'));
            row.appendChild(body);
            row.appendChild(el('span', 'abp-card-insert-cue', this.edit ? '更新 ↵' : '插入 ↵'));
            row.addEventListener('click', () => this.insertCard(item));
            this.listEl.appendChild(row);
        });
        if (page.pages > 1) {
            const prev = button('‹ 上一页', () => {
                this.page = Math.max(1, page.page - 1);
                this.activeIndex = 0;
                this.renderList();
            }, 'abp-btn abp-btn-ghost');
            prev.disabled = page.page <= 1;
            const next = button('下一页 ›', () => {
                this.page = Math.min(page.pages, page.page + 1);
                this.activeIndex = 0;
                this.renderList();
            }, 'abp-btn abp-btn-ghost');
            next.disabled = page.page >= page.pages;
            this.pagerEl.appendChild(prev);
            this.pagerEl.appendChild(el('span', 'abp-pager-text', `${page.page} / ${page.pages}`));
            this.pagerEl.appendChild(next);
        }
    }

    private insertCard(item: PickerCard): void {
        const text = serializeCard({ kind: item.kind, id: item.id, fallback: item.snippet ? item.snippet.slice(0, 80) : undefined });
        if (this.onSubmit) {
            try {
                this.onSubmit(text);
                this.close();
            } catch (error) {
                new Notice(`更新失败：${error instanceof Error ? error.message : String(error)}`);
            }
            return;
        }
        this.plugin.insertText(text);
        this.close();
    }

    /** 键盘选择：方向键按两列网格移动（← -1 / → +1 / ↑ -2 / ↓ +2），Enter 插入或更新。 */
    private onKeyDown(event: KeyboardEvent): void {
        if (event.isComposing) return;
        const target = event.target as HTMLElement | null;
        // 焦点在下拉/多行输入时不抢方向键与 Enter
        const tag = target?.tagName;
        if (tag === 'SELECT' || tag === 'TEXTAREA') return;
        let delta = 0;
        if (event.key === 'ArrowRight') delta = 1;
        else if (event.key === 'ArrowLeft') delta = -1;
        else if (event.key === 'ArrowDown') delta = 2;
        else if (event.key === 'ArrowUp') delta = -2;
        if (delta !== 0) {
            if (!this.pageItems.length) return;
            event.preventDefault();
            this.setActive(nextIndex(this.activeIndex, delta, this.pageItems.length));
            return;
        }
        if (event.key === 'Enter') {
            // 焦点直接落在某行按钮上时交给原生 click，避免插入两次
            if (target && target.classList.contains('abp-card-row')) return;
            if (this.activeIndex < 0 || !this.pageItems[this.activeIndex]) return;
            event.preventDefault();
            this.insertCard(this.pageItems[this.activeIndex]);
        }
    }

    private setActive(index: number): void {
        this.activeIndex = index;
        const rows = [...this.listEl.querySelectorAll<HTMLElement>('.abp-card-row')];
        rows.forEach((row, rowIndex) => row.classList.toggle('is-active', rowIndex === index));
        rows[index]?.scrollIntoView?.({ block: 'nearest' });
    }
}
