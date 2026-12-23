import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ValueInput } from '../src/ui/ValueInput';
import { findAll, installDomStub, type StubNode } from './helpers/dom-stub';

describe('ValueInput 高频候选快捷按钮（异步候选就绪后补显）', () => {
    let restore: () => void;

    beforeEach(() => {
        restore = installDomStub();
    });

    afterEach(() => {
        restore();
    });

    function createInput(pool: { values: string[]; quickAdd?: number }) {
        const instance = new ValueInput({
            placeholder: '输入标签，回车添加',
            suggestions: () => pool.values,
            quickAdd: pool.quickAdd ?? 3
        });
        return { instance, root: instance.el as unknown as StubNode };
    }

    it('构造时候选为空则不显示快捷按钮，候选就绪后 refreshQuickAdd() 补显', () => {
        const pool = { values: [] as string[] };
        const { instance, root } = createInput(pool);
        const quickList = () => findAll(root, 'abp-quick-add')[0];

        expect(quickList().style.display).toBe('none');
        expect(findAll(root, 'abp-quick-chip')).toHaveLength(0);

        pool.values = ['旅行', '摄影', '随记', '器材'];
        instance.refreshQuickAdd();

        const chips = findAll(root, 'abp-quick-chip');
        expect(chips.map((chip) => chip.textContent)).toEqual(['+ 旅行', '+ 摄影', '+ 随记']);
        expect(quickList().style.display).toBe('');
    });

    it('点击快捷按钮即加入取值，并从候选里移除已选项', () => {
        const pool = { values: ['旅行', '摄影'] };
        const { instance, root } = createInput(pool);

        const first = findAll(root, 'abp-quick-chip')[0];
        first.dispatch('click');

        expect(instance.getValues()).toEqual(['旅行']);
        expect(findAll(root, 'abp-quick-chip').map((chip) => chip.textContent)).toEqual(['+ 摄影']);
    });

    it('候选就绪后仍为空时保持隐藏（不出现空快捷区）', () => {
        const pool = { values: [] as string[] };
        const { instance, root } = createInput(pool);

        instance.refreshQuickAdd();

        expect(findAll(root, 'abp-quick-add')[0].style.display).toBe('none');
        expect(findAll(root, 'abp-quick-chip')).toHaveLength(0);
    });
});
