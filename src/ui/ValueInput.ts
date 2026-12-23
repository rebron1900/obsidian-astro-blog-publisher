/** 可搜索的多值输入：已选 Chip + 输入即筛的建议（不依赖 Obsidian API，便于单测/复用）。 */
import { el, input } from './dom';

export interface ValueInputOptions {
    placeholder: string;
    /** 候选值（高频在前）；每次打开建议列表时调用，便于跟着联动数据变化 */
    suggestions: () => string[];
    maxSuggestions?: number;
    /** 在输入框下方展示几个高频候选快捷按钮（0 表示不展示） */
    quickAdd?: number;
    /** 是否过滤内部标记等无效值 */
    validate?: (value: string) => boolean;
}

export class ValueInput {
    readonly el: HTMLElement;
    private readonly chipsEl: HTMLElement;
    private readonly inputEl: HTMLInputElement;
    private readonly listEl: HTMLElement;
    private readonly quickEl: HTMLElement | null;
    private readonly values: string[] = [];
    private readonly options: ValueInputOptions;
    private highlight = -1;
    private shown: string[] = [];

    constructor(options: ValueInputOptions) {
        this.options = options;
        this.el = el('div', 'abp-value-input');
        this.chipsEl = el('div', 'abp-chips');
        this.el.appendChild(this.chipsEl);
        this.inputEl = input(options.placeholder);
        this.inputEl.classList.add('abp-value-input-field');
        this.el.appendChild(this.inputEl);
        this.listEl = el('div', 'abp-suggest-list');
        this.listEl.style.display = 'none';
        this.el.appendChild(this.listEl);
        const quickCount = Math.max(0, options.quickAdd ?? 0);
        this.quickEl = quickCount > 0 ? el('div', 'abp-quick-add') : null;
        if (this.quickEl) {
            this.quickEl.setAttribute('data-quick-count', String(quickCount));
            this.el.appendChild(this.quickEl);
        }

        this.inputEl.addEventListener('input', () => this.refreshSuggestions());
        this.inputEl.addEventListener('focus', () => this.refreshSuggestions());
        this.inputEl.addEventListener('blur', () => window.setTimeout(() => this.hideSuggestions(), 120));
        this.inputEl.addEventListener('keydown', (event) => this.onKeyDown(event));
        this.renderChips();
    }

    getValues(): string[] {
        return [...this.values];
    }

    setValues(values: string[]): void {
        this.values.length = 0;
        for (const value of values) this.addValue(value);
        this.renderChips();
    }

    focus(): void {
        this.inputEl.focus();
    }

    /** 候选数据是异步就绪时（如 Vault 首次读取），就绪后调用以补显高频候选快捷按钮。 */
    refreshQuickAdd(): void {
        this.renderQuickAdd();
    }

    private addValue(raw: string): boolean {
        const value = String(raw ?? '').trim();
        if (!value) return false;
        if (this.options.validate && !this.options.validate(value)) return false;
        if (this.values.some((item) => item.toLowerCase() === value.toLowerCase())) return false;
        this.values.push(value);
        this.renderChips();
        return true;
    }

    private removeValue(value: string): void {
        const index = this.values.indexOf(value);
        if (index >= 0) this.values.splice(index, 1);
        this.renderChips();
    }

    private renderChips(): void {
        while (this.chipsEl.firstChild) this.chipsEl.removeChild(this.chipsEl.firstChild);
        for (const value of this.values) {
            const chip = el('span', 'abp-chip abp-chip-static', value);
            const remove = el('button', 'abp-chip-remove', '×');
            remove.type = 'button';
            remove.title = `移除 ${value}`;
            remove.addEventListener('click', (event) => {
                event.preventDefault();
                this.removeValue(value);
            });
            chip.appendChild(remove);
            this.chipsEl.appendChild(chip);
        }
        this.renderQuickAdd();
    }

    /** 高频候选快捷按钮：点一下就加入，不用敲字；已选中的不重复展示。 */
    private renderQuickAdd(): void {
        if (!this.quickEl) return;
        while (this.quickEl.firstChild) this.quickEl.removeChild(this.quickEl.firstChild);
        const limit = Number(this.quickEl.getAttribute('data-quick-count') || '0');
        const selected = new Set(this.values.map((value) => value.toLowerCase()));
        const candidates = this.options
            .suggestions()
            .filter((value) => value && !selected.has(value.toLowerCase()))
            .filter((value) => !this.options.validate || this.options.validate(value))
            .slice(0, Math.max(0, limit));
        if (!candidates.length) {
            this.quickEl.style.display = 'none';
            return;
        }
        this.quickEl.style.display = '';
        for (const value of candidates) {
            const node = el('button', 'abp-chip abp-quick-chip', `+ ${value}`);
            node.type = 'button';
            node.title = `添加 ${value}`;
            node.addEventListener('click', (event) => {
                event.preventDefault();
                this.commit(value);
            });
            this.quickEl.appendChild(node);
        }
    }

    private candidates(): string[] {
        const query = this.inputEl.value.trim().toLowerCase();
        const selected = new Set(this.values.map((value) => value.toLowerCase()));
        const pool = this.options.suggestions().filter((value) => !selected.has(value.toLowerCase()));
        const matched = query ? pool.filter((value) => value.toLowerCase().includes(query)) : pool;
        return matched.slice(0, Math.max(1, this.options.maxSuggestions ?? 8));
    }

    private refreshSuggestions(): void {
        this.shown = this.candidates();
        this.highlight = -1;
        while (this.listEl.firstChild) this.listEl.removeChild(this.listEl.firstChild);
        if (!this.shown.length) {
            this.hideSuggestions();
            return;
        }
        this.shown.forEach((value, index) => {
            const item = el('button', 'abp-suggest-item', value);
            item.type = 'button';
            item.addEventListener('mousedown', (event) => {
                // mousedown 先于 blur，避免输入框失焦后点不到
                event.preventDefault();
                this.commit(value);
            });
            item.dataset.index = String(index);
            this.listEl.appendChild(item);
        });
        this.listEl.style.display = 'block';
        this.updateHighlight();
    }

    private hideSuggestions(): void {
        this.listEl.style.display = 'none';
        this.highlight = -1;
    }

    private updateHighlight(): void {
        [...this.listEl.children].forEach((child, index) => {
            child.classList.toggle('is-active', index === this.highlight);
        });
    }

    private commit(value: string): void {
        if (this.addValue(value)) {
            this.inputEl.value = '';
            this.refreshSuggestions();
        }
    }

    private onKeyDown(event: KeyboardEvent): void {
        if (event.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (this.listEl.style.display === 'none') this.refreshSuggestions();
            if (!this.shown.length) return;
            event.preventDefault();
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            this.highlight = (this.highlight + delta + this.shown.length) % this.shown.length;
            this.updateHighlight();
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            const picked = this.highlight >= 0 ? this.shown[this.highlight] : this.inputEl.value;
            this.commit(picked);
            return;
        }
        if (event.key === 'Backspace' && !this.inputEl.value && this.values.length) {
            this.removeValue(this.values[this.values.length - 1]);
            return;
        }
        if (event.key === 'Escape') this.hideSuggestions();
    }
}
