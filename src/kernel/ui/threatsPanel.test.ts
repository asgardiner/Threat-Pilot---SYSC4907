/** @vitest-environment happy-dom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KernelEventBus } from '../eventBus';
import { makeSampleProject } from '../model/fixtures';
import { createModelStore } from '../state/store';
import { refreshThreats } from '../threats/refresh';
import { createMockStrideMethodology } from '../threats/mockMethodology';
import { createSelectionBus } from './selection';
import { mountThreatsPanel } from './threatsPanel';

describe('mountThreatsPanel', () => {
    let root: HTMLElement;

    beforeEach(() => {
        document.body.innerHTML = '';
        root = document.createElement('div');
        document.body.append(root);
    });

    it('lists threats grouped by target with origin badges', () => {
        const store = createModelStore();
        store.getState().loadProject(makeSampleProject());

        mountThreatsPanel(root, { store });

        expect(root.textContent).toMatch(/Spoofing of API/);
        expect(root.textContent).toMatch(/generated/i);
        expect(root.textContent).toMatch(/API/);
        expect(root.querySelector('button')?.textContent).toMatch(/Refresh suggestions|Add threat/);
    });

    it('highlights the canvas target when a threat row is activated', () => {
        const store = createModelStore();
        store.getState().loadProject(makeSampleProject());
        const selection = createSelectionBus();
        const onSelect = vi.fn();
        selection.subscribe(onSelect);

        mountThreatsPanel(root, { store, selection });

        const row = root.querySelector('[data-threat-id="t1"]') as HTMLElement;
        expect(row).toBeTruthy();
        row.click();

        expect(selection.get()).toEqual({ kind: 'element', id: 'e2' });
        expect(onSelect).toHaveBeenCalled();
    });

    it('edits a threat and marks it modified', () => {
        const store = createModelStore();
        store.getState().loadProject(makeSampleProject());

        mountThreatsPanel(root, { store });

        const edit = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Edit') as HTMLButtonElement;
        edit.click();

        const title = root.querySelector('.tp-threat-editor input') as HTMLInputElement;
        title.value = 'Edited spoofing';
        const save = [...root.querySelectorAll('.tp-threat-editor button')].find(
            (b) => b.textContent === 'Save',
        ) as HTMLButtonElement;
        save.click();

        const threat = store.getState().project!.threats.find((t) => t.id === 't1')!;
        expect(threat.title).toBe('Edited spoofing');
        expect(threat.modified).toBe(true);
        expect(root.textContent).toMatch(/edited/i);
    });

    it('adds a user-origin threat', () => {
        const store = createModelStore();
        store.getState().loadProject(makeSampleProject());

        mountThreatsPanel(root, { store });

        const add = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Add threat') as HTMLButtonElement;
        add.click();

        const title = root.querySelector('.tp-threat-add input') as HTMLInputElement;
        title.value = 'Custom finding';
        const create = [...root.querySelectorAll('.tp-threat-add button')].find(
            (b) => b.textContent === 'Create',
        ) as HTMLButtonElement;
        create.click();

        const custom = store.getState().project!.threats.find((t) => t.title === 'Custom finding');
        expect(custom?.origin).toBe('user');
        expect(root.textContent).toMatch(/Custom finding/);
        expect(root.textContent).toMatch(/user/i);
    });

    it('invokes onRefresh when Refresh suggestions is clicked', async () => {
        const store = createModelStore();
        store.getState().loadProject(makeSampleProject());
        const onRefresh = vi.fn();

        mountThreatsPanel(root, { store, onRefresh });

        const refresh = [...root.querySelectorAll('button')].find(
            (b) => b.textContent === 'Refresh suggestions',
        ) as HTMLButtonElement;
        refresh.click();

        expect(onRefresh).toHaveBeenCalledOnce();
    });
});

describe('refreshThreats', () => {
    it('merges generated threats and keeps edited ones', async () => {
        const store = createModelStore();
        store.getState().loadProject(makeSampleProject());
        store.getState().updateThreat('t1', { title: 'Keep me', modified: true });

        const events = new KernelEventBus();
        const refreshed = vi.fn();
        events.on('ThreatsRefreshed', refreshed);

        const result = await refreshThreats({
            store,
            events,
            methodologies: [createMockStrideMethodology()],
        });

        expect(result.ok).toBe(true);
        if (!result.ok) return;

        const threats = store.getState().project!.threats;
        expect(threats.some((t) => t.id === 't1' && t.title === 'Keep me' && t.modified)).toBe(true);
        expect(refreshed).toHaveBeenCalledOnce();
        expect(threats.length).toBeGreaterThanOrEqual(1);
    });
});

describe('bindCanvasHighlight / selection', () => {
    it('marks matching react-flow nodes', async () => {
        const { bindCanvasHighlight } = await import('./selection');
        const host = document.createElement('div');
        const node = document.createElement('div');
        node.className = 'react-flow__node';
        node.dataset.id = 'e2';
        host.append(node);
        document.body.append(host);

        const selection = createSelectionBus();
        const stop = bindCanvasHighlight(host, selection);
        selection.set({ kind: 'element', id: 'e2' });

        expect(node.getAttribute('data-tp-highlight')).toBe('true');
        selection.set(null);
        expect(node.hasAttribute('data-tp-highlight')).toBe(false);
        stop();
    });
});
