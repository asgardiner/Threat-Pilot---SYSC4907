// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { mountViewToggle } from './viewToggle';

describe('mountViewToggle', () => {
    let container: HTMLElement;
    let canvas: HTMLElement;
    let list: HTMLElement;

    const button = () => container.querySelector<HTMLButtonElement>('button')!;
    const status = () => container.querySelector('[role="status"]')!;

    beforeEach(() => {
        container = document.createElement('div');
        canvas = document.createElement('div');
        list = document.createElement('div');
        document.body.replaceChildren(container);
    });

    it('starts on the canvas, with the list hidden', () => {
        mountViewToggle(container, { canvas, list });
        expect(canvas.hidden).toBe(false);
        expect(list.hidden).toBe(true);
        expect(button().getAttribute('aria-pressed')).toBe('false');
        expect(container.dataset.view).toBe('canvas');
    });

    it('puts the toggle before both views, so it is the first thing reached', () => {
        mountViewToggle(container, { canvas, list });
        expect([...container.children].slice(1)).toEqual([canvas, list]);
        expect(container.firstElementChild!.contains(button())).toBe(true);
    });

    it('switches views and reports the state with aria-pressed, keeping a fixed label', () => {
        mountViewToggle(container, { canvas, list });
        button().click();
        expect(canvas.hidden).toBe(true);
        expect(list.hidden).toBe(false);
        expect(button().getAttribute('aria-pressed')).toBe('true');
        expect(button().textContent).toBe('List view');

        button().click();
        expect(canvas.hidden).toBe(false);
        expect(list.hidden).toBe(true);
        expect(button().getAttribute('aria-pressed')).toBe('false');
    });

    it('announces each switch', () => {
        mountViewToggle(container, { canvas, list });
        button().click();
        expect(status().textContent).toContain('List view shown');
        button().click();
        expect(status().textContent).toBe('Canvas view shown.');
    });

    it('can start on the list and be driven from code', () => {
        const toggle = mountViewToggle(container, { canvas, list, initial: 'list' });
        expect(toggle.view()).toBe('list');
        expect(canvas.hidden).toBe(true);
        toggle.set('canvas');
        expect(toggle.view()).toBe('canvas');
        expect(button().getAttribute('aria-pressed')).toBe('false');
    });

    it('stops reacting once destroyed', () => {
        const toggle = mountViewToggle(container, { canvas, list });
        const detached = button();
        toggle.destroy();
        detached.click();
        expect(toggle.view()).toBe('canvas');
        expect(container.querySelector('button')).toBeNull();
    });
});
