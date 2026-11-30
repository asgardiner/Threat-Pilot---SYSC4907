// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import type { Diagram, Project } from '../kernel/contracts';
import { bindDiagram } from '../kernel/diagramBinding';
import { KernelEventBus } from '../kernel/eventBus';
import { SCHEMA_VERSION } from '../kernel/model/schema';
import { PluginRegistry } from '../kernel/pluginRegistry';
import { createModelStore } from '../kernel/state/store';
import { mountViewToggle } from '../kernel/ui/viewToggle';
import { createDfdCanvasPlugin } from '../plugins/diagram/dfd-canvas';

/**
 * D3 acceptance: "a user can create two elements and a flow using only the keyboard."
 *
 * Real plug-in, kernel binding, store and event bus, with the canvas mounted behind the list.
 * Everything the "user" does goes through the list view's own controls. Keyboard input is
 * simulated the way a browser delivers it: real `keydown` events on the tree, and `.click()`
 * on buttons (Enter or Space on a focused button is exactly a click). jsdom has no layout, so
 * this proves the wiring; it does not replace the screen-reader pass (docs/screen-reader-test.md).
 */

const blank = (): Project => ({
    schemaVersion: SCHEMA_VERSION,
    id: 'p1',
    title: 'D3',
    owner: '',
    description: '',
    reviewers: [],
    methodologyIds: [],
    elements: [],
    dataFlows: [],
    trustBoundaries: [],
    threats: [],
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
});

const settle = () =>
    act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });

describe('D3 accessible list view <-> store <-> canvas', () => {
    let events: KernelEventBus;
    let store: ReturnType<typeof createModelStore>;
    let diagram: Diagram;
    let host: HTMLElement;
    let visual: HTMLElement;
    let list: HTMLElement;
    let unbind: () => void;

    const project = () => store.getState().project!;
    const tree = () => list.querySelector<HTMLElement>('[role="tree"]')!;
    const items = () => [...tree().querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const nameOf = (li: Element) => document.getElementById(li.getAttribute('aria-labelledby')!)!.textContent;
    const focused = () => nameOf(document.activeElement!);
    const canvasNodes = () => visual.querySelectorAll('.react-flow__node-process, .react-flow__node-dataStore, .react-flow__node-externalEntity');
    const listButton = (label: string) => [...list.querySelectorAll('button')].find((b) => b.textContent === label)!;

    /** What a user does first: press the toggle. A hidden list cannot take focus, in jsdom or a browser. */
    const showList = () => host.querySelector<HTMLButtonElement>('.tp-view-toggle__button')!.click();

    async function press(key: string): Promise<void> {
        await act(async () => {
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
        });
        await settle();
    }

    async function activate(button: HTMLElement): Promise<void> {
        button.focus();
        await act(async () => button.click());
        await settle();
    }

    beforeEach(async () => {
        events = new KernelEventBus();
        store = createModelStore({ events });
        const registry = new PluginRegistry(events);
        diagram = createDfdCanvasPlugin();
        registry.register(diagram);
        await registry.enable(diagram.id);
        store.getState().loadProject(blank());

        // Same arrangement as main.ts: canvas and list side by side under a toggle.
        host = document.createElement('div');
        visual = document.createElement('div');
        visual.style.cssText = 'width:800px;height:600px';
        list = document.createElement('div');
        document.body.append(host);
        mountViewToggle(host, { canvas: visual, list });
        unbind = bindDiagram({ diagram, container: visual, store });
        list.append(diagram.getAccessibleView());
        await settle();
    });

    afterEach(() => {
        act(() => unbind());
        host.remove();
    });

    it('ACCEPTANCE: creates two elements and a flow with the keyboard alone', async () => {
        showList();
        expect(list.hidden).toBe(false);
        expect(visual.hidden).toBe(true);

        await activate(listButton('Add process'));
        await activate(listButton('Add data store'));
        expect(project().elements.map((e) => [e.name, e.type])).toEqual([
            ['Process 1', 'process'],
            ['Data store 1', 'dataStore'],
        ]);

        // Add data flow: pick the ends in the form, submit with Enter (a submit).
        await activate(listButton('Add data flow'));
        const form = list.querySelector('form')!;
        const from = form.querySelector<HTMLSelectElement>('select')!;
        const to = form.querySelectorAll<HTMLSelectElement>('select')[1]!;
        expect(document.activeElement).toBe(from);
        from.value = project().elements[0]!.id;
        to.value = project().elements[1]!.id;
        await act(async () => form.requestSubmit());
        await settle();

        const { elements, dataFlows } = project();
        expect(dataFlows).toHaveLength(1);
        expect(dataFlows[0]).toMatchObject({ name: 'Flow 1', sourceId: elements[0]!.id, targetId: elements[1]!.id });
        expect(store.getState().dirty).toBe(true);
        expect(items().map(nameOf)).toContain('Flow 1: Process 1 to Data store 1');
    });

    it('shows list-made elements on the canvas, and canvas-made ones in the list', async () => {
        await activate(listButton('Add process'));
        await activate(listButton('Add external entity'));
        expect(canvasNodes()).toHaveLength(2);

        const canvasAdd = [...visual.querySelectorAll('button')].find((b) => b.textContent === 'Add data store')!;
        await act(async () => canvasAdd.click());
        await settle();
        expect(items().map(nameOf)).toContain('Data store 1 (Data store)');
    });

    it('makes each list edit one undo step, and undo is reflected in the list and on the canvas', async () => {
        await activate(listButton('Add process'));
        await activate(listButton('Add process'));
        expect(project().elements).toHaveLength(2);

        await act(async () => store.getState().undo());
        await settle();
        expect(project().elements).toHaveLength(1);
        expect(items().map(nameOf)).not.toContain('Process 2 (Process)');
        expect(canvasNodes()).toHaveLength(1);
    });

    it('deletes with the keyboard: store, canvas and focus all follow', async () => {
        showList();
        await activate(listButton('Add process'));
        await activate(listButton('Add process'));
        await activate(listButton('Add process'));

        items()[0]!.focus(); // the Elements heading
        await press('ArrowDown');
        await press('ArrowDown'); // Process 2
        expect(focused()).toBe('Process 2 (Process)');
        await press('Delete');

        expect(project().elements.map((e) => e.name)).toEqual(['Process 1', 'Process 3']);
        expect(focused()).toBe('Process 3 (Process)');
        expect(canvasNodes()).toHaveLength(2);
    });

    it('deleting an element also deletes its flows, as the canvas does', async () => {
        showList();
        await activate(listButton('Add process'));
        await activate(listButton('Add data store'));
        await activate(listButton('Add data flow'));
        await act(async () => list.querySelector('form')!.requestSubmit());
        await settle();
        expect(project().dataFlows).toHaveLength(1);

        items()[0]!.focus();
        await press('ArrowDown');
        await press('Delete'); // Process 1
        expect(project().elements).toHaveLength(1);
        expect(project().dataFlows).toEqual([]);
    });

    it('Delete and Backspace in the list never reach React Flow, which would delete the canvas selection', async () => {
        // React Flow deletes its selected nodes on a Delete keydown anywhere in the document, even
        // while its canvas is hidden. Without the list view stopping those keys, pressing Delete on
        // a list item would silently also delete whatever was left selected on the canvas.
        await activate(listButton('Add process'));
        await activate(listButton('Add process'));
        await act(async () => (canvasNodes()[0] as HTMLElement).click()); // select a node on the canvas
        await settle();
        expect(canvasNodes()[0]!.classList.contains('selected')).toBe(true);

        showList();
        items()[0]!.focus(); // a group heading: the list itself deletes nothing here
        await press('Delete');
        await press('Backspace');
        for (let i = 0; i < 5; i++) await settle();

        expect(project().elements.map((e) => e.name)).toEqual(['Process 1', 'Process 2']);
    });

    it('keeps list focus when the model changes underneath it (undo)', async () => {
        showList();
        await activate(listButton('Add process'));
        await activate(listButton('Add process'));
        items()[0]!.focus();
        await press('ArrowDown'); // Process 1
        await act(async () => store.getState().undo());
        await settle();
        expect(focused()).toBe('Process 1 (Process)');
    });

    it('shows a loaded project in the list', async () => {
        const loaded = blank();
        loaded.elements = [
            { id: 'e1', type: 'process', name: 'API', position: { x: 0, y: 0 }, properties: {} },
            { id: 'e2', type: 'dataStore', name: 'DB', position: { x: 200, y: 0 }, properties: {} },
        ];
        loaded.dataFlows = [{ id: 'f1', name: 'Query', sourceId: 'e1', targetId: 'e2', properties: {} }];
        loaded.trustBoundaries = [{ id: 't1', name: 'Backend', elementIds: ['e1', 'e2'] }];
        await act(async () => {
            store.getState().loadProject(loaded);
        });
        await settle();
        expect(items().map(nameOf)).toEqual([
            'Elements (2)', 'API (Process)', 'DB (Data store)',
            'Data flows (1)', 'Query: API to DB',
            'Trust boundaries (1)', 'Backend (2 elements)', 'API', 'DB',
        ]);
    });
});
