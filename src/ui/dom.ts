/** 原生 DOM 小工具（不依赖 Obsidian 扩展的 empty/createEl，便于测试与安全渲染）。 */
import { sanitizeSafeUrl } from '../security';

export function clear(node: HTMLElement): void {
    while (node.firstChild) node.removeChild(node.firstChild);
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function button(label: string, onClick: () => void, className = 'abp-btn'): HTMLButtonElement {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

export function input(placeholder: string, value = '', type = 'text'): HTMLInputElement {
    const node = el('input');
    node.type = type;
    node.placeholder = placeholder;
    node.value = value;
    return node;
}

export function select(options: Array<{ value: string; label: string }>, value = ''): HTMLSelectElement {
    const node = el('select');
    for (const option of options) {
        const item = el('option', undefined, option.label);
        item.value = option.value;
        node.appendChild(item);
    }
    node.value = value;
    return node;
}

export function label(text: string, control: HTMLElement): HTMLLabelElement {
    const wrap = el('label', 'abp-field');
    wrap.appendChild(el('span', 'abp-field-label', text));
    wrap.appendChild(control);
    return wrap;
}

export function image(src: string | null | undefined, alt: string, className = 'abp-thumb'): HTMLElement {
    const wrap = el('span', `${className}-wrap`);
    const safe = sanitizeSafeUrl(src);
    if (!safe) {
        wrap.classList.add('is-missing');
        wrap.textContent = '无图';
        return wrap;
    }
    const img = el('img', className);
    img.src = safe;
    img.alt = alt;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
        img.remove();
        wrap.classList.add('is-missing');
        wrap.textContent = '加载失败';
    });
    wrap.appendChild(img);
    return wrap;
}

export function externalLink(href: string, text: string): HTMLElement | null {
    const safe = sanitizeSafeUrl(href);
    if (!safe) return null;
    const anchor = el('a', 'abp-link', text);
    anchor.href = safe;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
}
