import { Modal, Notice, type App } from 'obsidian';
import { cardKindLabel, filterCards, paginateCards, sortCards } from '../cards';
import { debounce } from '../debounce';
import { serializeCard } from '../shortcodes';
import { CARD_KINDS, type CardKind } from '../types';
import type AstroBlogPublisherPlugin from '../main';
import { button, clear, el, image, input } from './dom';

export class CardPickerModal extends Modal {
    private kind: CardKind | 'all' = 'all';
    private query = '';
    private page = 1;
    private statusEl!: HTMLElement;
    private listEl!: HTMLElement;
    private pagerEl!: HTMLElement;
    private search!: HTMLInputElement;
    private kindRow!: HTMLElement;
    private readonly scheduleRender = debounce(() => {
        this.page = 1;
        this.renderList();
    }, 150);

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin
    ) {
        super(app);
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal');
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

        this.search = input('搜索标题、摘要、标签…', this.query);
        this.search.addEventListener('input', () => {
            this.query = this.search.value;
            this.scheduleRender();
        });
        const searchWrap = el('div', 'abp-search');
        searchWrap.appendChild(this.search);
        root.appendChild(searchWrap);

        this.kindRow = el('div', 'abp-kind-row');
        root.appendChild(this.kindRow);
        this.listEl = el('div', 'abp-card-list');
        root.appendChild(this.listEl);
        this.pagerEl = el('div', 'abp-pager');
        root.appendChild(this.pagerEl);

        this.renderKinds();
        void this.plugin.ensureCardsLoaded().then(() => this.renderAll());
    }

    onClose(): void {
        this.scheduleRender.cancel();
        clear(this.contentEl);
    }

    private renderAll(): void {
        this.renderKinds();
        this.renderList();
    }

    private renderKinds(): void {
        clear(this.kindRow);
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
            const count = item.key === 'all' ? this.plugin.getCards().length : this.plugin.getCards().filter((card) => card.kind === item.key).length;
            btn.appendChild(el('span', 'abp-chip-count', String(count)));
            this.kindRow.appendChild(btn);
        }
    }

    private renderList(): void {
        const all = sortCards(filterCards(this.plugin.getCards(), { kind: this.kind, query: this.query }));
        const page = paginateCards(all, this.page, this.plugin.settings.cardsPageSize);
        this.page = page.page;
        clear(this.listEl);
        clear(this.pagerEl);
        this.statusEl.setText(`${page.total} 条公开卡片${this.query ? ` · 搜索「${this.query}」` : ''}`);
        if (!all.length) {
            this.listEl.appendChild(el('p', 'abp-empty', this.plugin.getCards().length ? '没有匹配的卡片' : '卡片索引为空或尚未加载'));
            return;
        }
        for (const item of page.items) {
            const row = el('button', 'abp-card-row');
            row.type = 'button';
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
            row.addEventListener('click', () => {
                const text = serializeCard({ kind: item.kind, id: item.id, fallback: item.snippet ? item.snippet.slice(0, 80) : undefined });
                this.plugin.insertText(text);
                this.close();
            });
            this.listEl.appendChild(row);
        }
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
}
