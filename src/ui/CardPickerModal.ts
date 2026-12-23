import { Modal, Notice, type App } from 'obsidian';
import { cardKindLabel, cardPickerFacets, filterCardsAdvanced, paginateCards, sortCards, type CardPickerFacets } from '../cards';
import { debounce } from '../debounce';
import { serializeCard } from '../shortcodes';
import { CARD_KINDS, type CardKind, type PickerCard } from '../types';
import type AstroBlogPublisherPlugin from '../main';
import { button, clear, el, image, input, select } from './dom';
import { nextIndex } from './ui-logic';

export class CardPickerModal extends Modal {
    private kind: CardKind | 'all' = 'all';
    private query = '';
    private year = '';
    private tag = '';
    private page = 1;
    private activeIndex = -1;
    private pageItems: PickerCard[] = [];
    private statusEl!: HTMLElement;
    private listEl!: HTMLElement;
    private pagerEl!: HTMLElement;
    private filterEl!: HTMLElement;
    private search!: HTMLInputElement;
    private kindRow!: HTMLElement;
    private facets: CardPickerFacets = { kinds: [], years: [], tags: [], total: 0 };
    private readonly scheduleRender = debounce(() => {
        this.page = 1;
        this.renderAll();
    }, 150);

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin
    ) {
        super(app);
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal', 'abp-modal-cards');
        this.titleEl.setText('插入公开时间线卡片');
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

        // 单行工具条：搜索 + 年份 + 标签 + 清空，省掉三层工具栏
        const toolbar = el('div', 'abp-card-toolbar');
        this.search = input('搜索标题、摘要、标签…', this.query);
        this.search.addEventListener('input', () => {
            this.query = this.search.value;
            this.scheduleRender();
        });
        const searchWrap = el('div', 'abp-search abp-search-inline');
        searchWrap.appendChild(this.search);
        toolbar.appendChild(searchWrap);
        this.filterEl = el('div', 'abp-card-filters');
        toolbar.appendChild(this.filterEl);
        root.appendChild(toolbar);
        root.appendChild(el('p', 'abp-keyboard-hint', '支持 ↑ / ↓ 选择、Enter 直接插入'));

        this.kindRow = el('div', 'abp-kind-row');
        root.appendChild(this.kindRow);
        this.listEl = el('div', 'abp-card-list');
        root.appendChild(this.listEl);
        this.pagerEl = el('div', 'abp-pager abp-pager-sticky');
        root.appendChild(this.pagerEl);

        this.modalEl.addEventListener('keydown', (event) => this.onKeyDown(event));
        this.renderAll();
        void this.plugin.ensureCardsLoaded().then(() => this.renderAll());
    }

    onClose(): void {
        this.scheduleRender.cancel();
        clear(this.contentEl);
    }

    private currentFilter() {
        return { kind: this.kind, query: this.query, year: this.year, tag: this.tag } as const;
    }

    private renderAll(): void {
        this.facets = cardPickerFacets(this.plugin.getCards(), this.currentFilter());
        this.renderKinds();
        this.renderFilters();
        this.renderList();
    }

    private renderKinds(): void {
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
        clear(this.filterEl);
        const yearNode = select(
            [{ value: '', label: '全部年份' }, ...this.facets.years.map((entry) => ({ value: entry.value, label: `${entry.value} (${entry.count})` }))],
            this.year
        );
        yearNode.disabled = this.facets.years.length === 0;
        yearNode.setAttribute('aria-label', '年份');
        yearNode.addEventListener('change', () => {
            this.year = yearNode.value;
            this.page = 1;
            this.renderAll();
        });
        this.filterEl.appendChild(yearNode);

        const tagOptions = this.facets.tags
            .slice(0, 60)
            .map((entry) => ({ value: entry.tag, label: `${entry.tag} (${entry.count})` }));
        // 已选标签若被 60 条上限截掉，仍补回下拉并选中，避免显示成「全部标签」。
        if (this.tag && !tagOptions.some((entry) => entry.value.toLowerCase() === this.tag.toLowerCase())) {
            const picked = this.facets.tags.find((entry) => entry.tag.toLowerCase() === this.tag.toLowerCase());
            tagOptions.push({ value: this.tag, label: `${this.tag} (${picked?.count ?? 0})` });
        }
        const tagNode = select([{ value: '', label: '全部标签' }, ...tagOptions], this.tag);
        tagNode.disabled = this.facets.tags.length === 0;
        tagNode.setAttribute('aria-label', '高频标签');
        tagNode.addEventListener('change', () => {
            this.tag = tagNode.value;
            this.page = 1;
            this.renderAll();
        });
        this.filterEl.appendChild(tagNode);

        const hasFilter = Boolean(this.year || this.tag || this.query || this.kind !== 'all');
        const reset = button('清空', () => {
            this.kind = 'all';
            this.year = '';
            this.tag = '';
            this.query = '';
            this.search.value = '';
            this.page = 1;
            this.renderAll();
        }, 'abp-btn abp-btn-ghost');
        reset.disabled = !hasFilter;
        this.filterEl.appendChild(reset);
    }

    private renderList(): void {
        const all = sortCards(filterCardsAdvanced(this.plugin.getCards(), this.currentFilter()));
        const page = paginateCards(all, this.page, this.plugin.settings.cardsPageSize);
        this.page = page.page;
        this.pageItems = page.items;
        this.activeIndex = page.items.length ? Math.min(this.activeIndex, page.items.length - 1) : -1;
        if (this.activeIndex < 0 && page.items.length) this.activeIndex = 0;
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
            const row = el('button', `abp-card-row${index === this.activeIndex ? ' is-active' : ''}`);
            row.type = 'button';
            row.dataset.index = String(index);
            row.appendChild(image(item.thumb, item.title, 'abp-card-thumb'));
            const body = el('span', 'abp-card-row-body');
            const head = el('span', 'abp-card-row-head');
            head.appendChild(el('span', `abp-badge kind-${item.kind}`, cardKindLabel(item.kind)));
            head.appendChild(el('strong', 'abp-card-row-title', item.title));
            body.appendChild(head);
            const meta = el('span', 'abp-card-row-meta');
            if (item.date) meta.appendChild(el('span', undefined, String(item.date).slice(0, 10)));
            if (item.tags?.length) meta.appendChild(el('span', undefined, item.tags.slice(0, 3).join(' · ')));
            body.appendChild(meta);
            body.appendChild(el('span', 'abp-card-row-snippet', item.snippet || '无摘要'));
            row.appendChild(body);
            row.appendChild(el('span', 'abp-card-insert-cue', '插入 ↵'));
            row.addEventListener('click', () => this.insertCard(item));
            this.listEl.appendChild(row);
        });
        if (page.pages > 1) {
            const prev = button('‹ 上一页', () => {
                this.page = Math.max(1, page.page - 1);
                this.renderList();
            }, 'abp-btn abp-btn-ghost');
            prev.disabled = page.page <= 1;
            const next = button('下一页 ›', () => {
                this.page = Math.min(page.pages, page.page + 1);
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
        this.plugin.insertText(text);
        this.close();
    }

    /** 键盘选择：↑/↓ 移动高亮并滚动可见，Enter 插入；输入法组字期间一律不触发。 */
    private onKeyDown(event: KeyboardEvent): void {
        if (event.isComposing) return;
        const target = event.target as HTMLElement | null;
        // 焦点在下拉/多行输入时不抢方向键与 Enter
        const tag = target?.tagName;
        if (tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!this.pageItems.length) return;
            event.preventDefault();
            this.setActive(nextIndex(this.activeIndex, event.key === 'ArrowDown' ? 1 : -1, this.pageItems.length));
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
