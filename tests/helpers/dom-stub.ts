/** 极简 DOM 桩：只为在 node 环境下测 ValueInput 的渲染逻辑（不引入浏览器依赖）。 */
export interface StubNode {
    tagName: string;
    className: string;
    textContent: string;
    title: string;
    type: string;
    value: string;
    placeholder: string;
    style: Record<string, string>;
    dataset: Record<string, string>;
    readonly firstChild: StubNode | null;
    readonly children: StubNode[];
    readonly classList: { add: (...names: string[]) => void; toggle: (name: string, on?: boolean) => void; contains: (name: string) => boolean };
    appendChild: (node: StubNode) => StubNode;
    removeChild: (node: StubNode) => StubNode;
    setAttribute: (name: string, value: string) => void;
    getAttribute: (name: string) => string | null;
    addEventListener: (type: string, listener: (event: StubEvent) => void) => void;
    dispatch: (type: string, event?: Partial<StubEvent>) => void;
    focus: () => void;
}

export interface StubEvent {
    type: string;
    isComposing: boolean;
    key: string;
    preventDefault: () => void;
    stopPropagation: () => void;
}

function createNode(tag: string): StubNode {
    const kids: StubNode[] = [];
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(event: StubEvent) => void>>();
    const node: StubNode = {
        tagName: tag.toUpperCase(),
        className: '',
        textContent: '',
        title: '',
        type: '',
        value: '',
        placeholder: '',
        style: {},
        dataset: {},
        get firstChild() {
            return kids[0] ?? null;
        },
        get children() {
            return kids;
        },
        classList: {
            add: (...names: string[]) => {
                const list = new Set(node.className.split(/\s+/).filter(Boolean));
                for (const name of names) list.add(name);
                node.className = [...list].join(' ');
            },
            toggle: (name: string, on?: boolean) => {
                const list = new Set(node.className.split(/\s+/).filter(Boolean));
                const want = on ?? !list.has(name);
                if (want) list.add(name);
                else list.delete(name);
                node.className = [...list].join(' ');
            },
            contains: (name: string) => node.className.split(/\s+/).includes(name)
        },
        appendChild: (child: StubNode) => {
            kids.push(child);
            return child;
        },
        removeChild: (child: StubNode) => {
            const index = kids.indexOf(child);
            if (index >= 0) kids.splice(index, 1);
            return child;
        },
        setAttribute: (name: string, value: string) => {
            attrs.set(name, value);
        },
        getAttribute: (name: string) => attrs.get(name) ?? null,
        addEventListener: (type: string, listener: (event: StubEvent) => void) => {
            const list = listeners.get(type) ?? [];
            list.push(listener);
            listeners.set(type, list);
        },
        dispatch: (type: string, event?: Partial<StubEvent>) => {
            const payload: StubEvent = {
                type,
                isComposing: false,
                key: '',
                preventDefault: () => undefined,
                stopPropagation: () => undefined,
                ...event
            };
            for (const listener of listeners.get(type) ?? []) listener(payload);
        },
        focus: () => undefined
    };
    return node;
}

/** 装配全局 document/window 桩，返回清理函数。 */
export function installDomStub(): () => void {
    const globals = globalThis as unknown as Record<string, unknown>;
    const previousDocument = globals.document;
    const previousWindow = globals.window;
    globals.document = { createElement: (tag: string) => createNode(tag) };
    globals.window = { setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) };
    return () => {
        globals.document = previousDocument;
        globals.window = previousWindow;
    };
}

export function findAll(root: StubNode, className: string): StubNode[] {
    const found: StubNode[] = [];
    const walk = (node: StubNode) => {
        if (node.classList.contains(className)) found.push(node);
        for (const child of node.children) walk(child);
    };
    walk(root);
    return found;
}
