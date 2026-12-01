// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DiagramState } from '@kernel/contracts';
import { createAccessibleView, type AccessibleView } from './accessibleView';

/**
 * The list view driven the way a keyboard user drives it: real key events on the tree, and
 * `.click()` for buttons (a browser turns Enter/Space on a focused button into exactly that).
 * No React and no canvas: the host is a plain in-memory object.
 */

const el = (id: string, name: string, type: 'process' | 'dataStore' | 'externalEntity' = 'process') => ({
    id,
    type,
    name,
    position: { x: 0, y: 0 },
    properties: {},
});

describe('accessible list view', () => {
    let state: DiagramState;
    let view: AccessibleView;
    let commits: DiagramState[];

    const tree = () => view.element.querySelector<HTMLElement>('[role="tree"]')!;
    const items = () => [...tree().querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const nameOf = (li: Element) => document.getElementById(li.getAttribute('aria-labelledby')!)!.textContent;
    const item = (text: string) => items().find((li) => nameOf(li) === text)!;
    const focused = () => nameOf(document.activeElement!);
    const button = (label: string) => [...view.element.querySelectorAll('button')].find((b) => b.textContent === label)!;
    const status = () => view.element.querySelector('[role="status"]')!.textContent!.trim();
    const form = () => view.element.querySelector<HTMLFormElement>('form');

    function press(key: string, target: Element = document.activeElement!): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    }

    const labelled = (text: string) =>
        [...view.element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].find(
            (c) => c.labels?.[0]?.textContent === text,
        )!;

    beforeEach(() => {
        state = {
            elements: [el('a', 'API'), el('b', 'DB', 'dataStore'), el('c', 'User', 'externalEntity')],
            dataFlows: [{ id: 'f1', name: 'Query', sourceId: 'a', targetId: 'b', properties: {} }],
            trustBoundaries: [{ id: 't1', name: 'Backend', elementIds: ['a', 'b'] }],
        };
        commits = [];
        const host = {
            getState: () => state,
            commit: (next: DiagramState) => {
                state = next;
                commits.push(next);
                view.render(next); // what the plug-in does
            },
        };
        view = createAccessibleView(host);
        document.body.replaceChildren(view.element);
    });

    afterEach(() => document.body.replaceChildren());

    describe('structure and ARIA', () => {
        it('is a labelled region holding a labelled tree', () => {
            expect(view.element.getAttribute('aria-label')).toBe('Diagram contents as text');
            expect(tree().getAttribute('aria-label')).toBe('Diagram structure');
        });

        it('exposes groups, items and members with levels and set sizes', () => {
            expect(items().map(nameOf)).toEqual([
                'Elements (3)', 'API (Process)', 'DB (Data store)', 'User (External entity)',
                'Data flows (1)', 'Query: API to DB',
                'Trust boundaries (1)', 'Backend (2 elements)', 'API', 'DB',
            ]);
            expect(item('API (Process)').getAttribute('aria-level')).toBe('2');
            expect(item('API (Process)').getAttribute('aria-posinset')).toBe('1');
            expect(item('API (Process)').getAttribute('aria-setsize')).toBe('3');
            expect(items().find((li) => nameOf(li) === 'API' && li.dataset.kind === 'member')!.getAttribute('aria-level')).toBe('3');
        });

        it('names each item from its own label, not from the children it contains', () => {
            expect(nameOf(item('Elements (3)'))).toBe('Elements (3)');
            expect(item('Elements (3)').getAttribute('aria-expanded')).toBe('true');
            expect(item('Backend (2 elements)').getAttribute('aria-expanded')).toBe('true');
            expect(item('API (Process)').hasAttribute('aria-expanded')).toBe(false);
        });

        it('has exactly one tab stop in the tree', () => {
            expect(items().filter((li) => li.tabIndex === 0)).toHaveLength(1);
        });

        it('keeps the original text, so the diagram is still readable as plain text', () => {
            expect(view.element.textContent).toContain('DB (Data store)');
            expect(view.element.textContent).toContain('Query: API to DB');
        });

        it('shows empty groups for an empty diagram', () => {
            view.render({ elements: [], dataFlows: [], trustBoundaries: [] });
            expect(items().map(nameOf)).toEqual(['Elements (0)', 'Data flows (0)', 'Trust boundaries (0)']);
        });

        it('never turns an element name into markup', () => {
            view.render({ ...state, elements: [el('x', '<img src=x onerror=alert(1) alt="">')] });
            expect(view.element.querySelector('img')).toBeNull();
            expect(view.element.textContent).toContain('<img src=x onerror=alert(1) alt=""> (Process)');
        });
    });

    describe('keyboard navigation', () => {
        beforeEach(() => items()[0]!.focus());

        it('moves with the arrow keys, Home and End, and selection follows focus', () => {
            press('ArrowDown');
            expect(focused()).toBe('API (Process)');
            expect(item('API (Process)').getAttribute('aria-selected')).toBe('true');
            expect(item('API (Process)').tabIndex).toBe(0);
            expect(items().filter((li) => li.tabIndex === 0)).toHaveLength(1);

            press('ArrowDown');
            expect(focused()).toBe('DB (Data store)');
            expect(item('API (Process)').getAttribute('aria-selected')).toBe('false');

            press('End');
            expect(focused()).toBe('DB'); // last member of the last boundary
            press('Home');
            expect(focused()).toBe('Elements (3)');
            press('ArrowUp');
            expect(focused()).toBe('Elements (3)');
        });

        it('collapses and expands a group with Left / Right, and Right enters it', () => {
            press('ArrowLeft');
            expect(item('Elements (3)').getAttribute('aria-expanded')).toBe('false');
            expect(items().map(nameOf)).not.toContain('API (Process)');
            expect(focused()).toBe('Elements (3)');

            press('ArrowRight');
            expect(item('Elements (3)').getAttribute('aria-expanded')).toBe('true');
            press('ArrowRight');
            expect(focused()).toBe('API (Process)');
            press('ArrowLeft'); // a leaf: go to the parent
            expect(focused()).toBe('Elements (3)');
        });

        it('toggles a group with Enter', () => {
            press('Enter');
            expect(item('Elements (3)').getAttribute('aria-expanded')).toBe('false');
            press('Enter');
            expect(item('Elements (3)').getAttribute('aria-expanded')).toBe('true');
        });

        it('keeps focus on the same item when the diagram is redrawn', () => {
            press('ArrowDown');
            press('ArrowDown');
            view.render({ ...state });
            expect(focused()).toBe('DB (Data store)');
            expect(item('DB (Data store)').getAttribute('aria-selected')).toBe('true');
        });

        it('does not steal focus when the view is redrawn while focus is elsewhere', () => {
            const outside = document.createElement('button');
            document.body.append(outside);
            outside.focus();
            view.render({ ...state });
            expect(document.activeElement).toBe(outside);
        });

        it('ignores keys it does not own, and keys with modifiers', () => {
            expect(press('Tab').defaultPrevented).toBe(false);
            expect(press('a').defaultPrevented).toBe(false);
            const event = new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true, bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
        });

        it('stops Delete / Backspace reaching listeners on the document (React Flow deletes there)', () => {
            let leaked = 0;
            const spy = () => leaked++;
            document.addEventListener('keydown', spy);
            press('ArrowDown');
            press('Delete');
            press('Backspace');
            document.removeEventListener('keydown', spy);
            expect(leaked).toBe(0);
        });
    });

    describe('adding', () => {
        it('adds each kind of element, selects it, and leaves focus on the button', () => {
            const add = button('Add process');
            add.focus();
            add.click();
            expect(state.elements.map((e) => e.name)).toEqual(['API', 'DB', 'User', 'Process 1']);
            expect(item('Process 1 (Process)').getAttribute('aria-selected')).toBe('true');
            expect(document.activeElement).toBe(add);
            expect(status()).toBe('Added Process 1.');

            button('Add data store').click();
            button('Add external entity').click();
            expect(state.elements.map((e) => e.type).slice(3)).toEqual(['process', 'dataStore', 'externalEntity']);
        });

        it('uncollapses the group so the new item is visible', () => {
            items()[0]!.focus();
            press('ArrowLeft');
            button('Add process').click();
            expect(items().map(nameOf)).toContain('Process 1 (Process)');
        });

        it('creates a data flow from a form: pick both ends, press Enter-equivalent', () => {
            const open = button('Add data flow');
            open.focus();
            open.click();
            expect(form()!.getAttribute('aria-label')).toBe('New data flow');
            expect(document.activeElement).toBe(labelled('From')); // focus moves into the form

            (labelled('From') as HTMLSelectElement).value = 'c';
            (labelled('To') as HTMLSelectElement).value = 'a';
            form()!.requestSubmit();

            expect(state.dataFlows.at(-1)).toMatchObject({ name: 'Flow 1', sourceId: 'c', targetId: 'a' });
            expect(form()).toBeNull();
            expect(document.activeElement).toBe(open); // focus goes back to where it came from
            expect(status()).toBe('Added data flow Flow 1 from User to API.');
        });

        it('defaults the flow to start at the selected element', () => {
            items()[0]!.focus();
            press('ArrowDown');
            press('ArrowDown'); // DB
            button('Add data flow').click();
            expect((labelled('From') as HTMLSelectElement).value).toBe('b');
            expect((labelled('To') as HTMLSelectElement).value).not.toBe('b');
        });

        it('explains instead of opening the form when there are fewer than two elements', () => {
            view.render({ elements: [el('a', 'API')], dataFlows: [], trustBoundaries: [] });
            state = { elements: [el('a', 'API')], dataFlows: [], trustBoundaries: [] };
            button('Add data flow').click();
            expect(form()).toBeNull();
            expect(status()).toContain('needs two elements');
        });

        it('refuses a flow from an element to itself and says so', () => {
            button('Add data flow').click();
            (labelled('From') as HTMLSelectElement).value = 'a';
            (labelled('To') as HTMLSelectElement).value = 'a';
            form()!.requestSubmit();
            expect(commits).toHaveLength(0);
            expect(form()!.querySelector('[role="alert"]')!.textContent).toBe('Choose two different elements.');
        });

        it('cancels a form with Escape or the Cancel button, returning focus', () => {
            const open = button('Add data flow');
            open.focus();
            open.click();
            press('Escape');
            expect(form()).toBeNull();
            expect(document.activeElement).toBe(open);

            open.click();
            [...form()!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
            expect(form()).toBeNull();
            expect(commits).toHaveLength(0);
        });

        it('creates a trust boundary with the chosen members, preselecting the selected element', () => {
            items()[0]!.focus();
            press('ArrowDown');
            press('ArrowDown');
            press('ArrowDown'); // User
            button('Add trust boundary').click();
            expect((labelled('User') as HTMLInputElement).checked).toBe(true);
            (labelled('DB') as HTMLInputElement).checked = true;
            (labelled('Name (optional)') as HTMLInputElement).value = 'Internet';
            form()!.requestSubmit();

            expect(state.trustBoundaries.at(-1)).toMatchObject({ name: 'Internet', elementIds: ['b', 'c'] });
            expect(status()).toBe('Added trust boundary Internet.');
        });
    });

    describe('deleting', () => {
        it('deletes the focused item with Delete and moves focus to the next sibling', () => {
            items()[0]!.focus();
            press('ArrowDown'); // API
            press('Delete');
            expect(state.elements.map((e) => e.id)).toEqual(['b', 'c']);
            expect(focused()).toBe('DB (Data store)');
            expect(status()).toBe('Deleted API. Also deleted 1 data flow.');
        });

        it('falls back to the previous sibling, then to the group heading', () => {
            items()[0]!.focus();
            press('End');
            press('ArrowUp');
            press('ArrowUp'); // Backend
            press('ArrowUp'); // Trust boundaries (group)
            press('ArrowUp'); // Query flow
            press('Delete');
            expect(state.dataFlows).toEqual([]);
            expect(focused()).toBe('Data flows (0)');
        });

        it('deleting the last element lands on the previous one', () => {
            items()[0]!.focus();
            press('ArrowDown');
            press('ArrowDown');
            press('ArrowDown'); // User
            press('Delete');
            expect(focused()).toBe('DB (Data store)');
        });

        it('Backspace works too', () => {
            items()[0]!.focus();
            press('ArrowDown');
            press('Backspace');
            expect(state.elements.map((e) => e.id)).toEqual(['b', 'c']);
        });

        it('deleting a boundary member only removes the membership', () => {
            items()[0]!.focus();
            press('End'); // DB, member of Backend
            press('Delete');
            expect(state.trustBoundaries[0]!.elementIds).toEqual(['a']);
            expect(state.elements).toHaveLength(3);
            expect(status()).toBe('Removed DB from Backend.');
        });

        it('refuses to delete a group heading', () => {
            items()[0]!.focus();
            press('Delete');
            expect(commits).toHaveLength(0);
            expect(status()).toContain('Nothing selected');
        });

        it('"Delete selected" deletes the selection and leaves focus on the button', () => {
            items()[0]!.focus();
            press('ArrowDown');
            const del = button('Delete selected');
            del.focus();
            del.click();
            expect(state.elements.map((e) => e.id)).toEqual(['b', 'c']);
            expect(document.activeElement).toBe(del);
        });

        it('"Delete selected" with nothing selected only announces', () => {
            button('Delete selected').click();
            expect(commits).toHaveLength(0);
            expect(status()).toContain('Nothing selected');
        });
    });

    describe('renaming', () => {
        it('F2 opens a form prefilled with the bare name; submitting renames and returns focus', () => {
            items()[0]!.focus();
            press('ArrowDown');
            press('F2');
            const name = labelled('Name') as HTMLInputElement;
            expect(name.value).toBe('API');
            expect(document.activeElement).toBe(name);

            name.value = 'Gateway';
            form()!.requestSubmit();
            expect(state.elements[0]!.name).toBe('Gateway');
            expect(focused()).toBe('Gateway (Process)'); // focus is back on the (re-drawn) item
            expect(status()).toBe('Renamed to Gateway.');
        });

        it('rejects a blank name', () => {
            items()[0]!.focus();
            press('ArrowDown');
            button('Rename selected').click();
            (labelled('Name') as HTMLInputElement).value = '   ';
            form()!.requestSubmit();
            expect(commits).toHaveLength(0);
            expect(form()!.querySelector('[role="alert"]')!.textContent).toBe('Enter a name.');
        });

        it('says what can be renamed when a group or member is selected', () => {
            items()[0]!.focus();
            press('F2');
            expect(form()).toBeNull();
            expect(status()).toContain('Select an element');
        });
    });
});
