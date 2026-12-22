/** 轻量防抖工具；测试通过 fake timers 验证。 */
export interface Debounced<A extends unknown[]> {
    (...args: A): void;
    cancel(): void;
    flush(): void;
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, waitMs = 150): Debounced<A> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastArgs: A | null = null;
    const run = () => {
        timer = null;
        const args = lastArgs;
        lastArgs = null;
        if (args) fn(...args);
    };
    const debounced = ((...args: A) => {
        lastArgs = args;
        if (timer) clearTimeout(timer);
        timer = setTimeout(run, Math.max(0, waitMs));
    }) as Debounced<A>;
    debounced.cancel = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        lastArgs = null;
    };
    debounced.flush = () => {
        if (timer) clearTimeout(timer);
        run();
    };
    return debounced;
}
