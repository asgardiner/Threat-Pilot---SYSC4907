// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import type { Diagram, Project } from '../kernel/contracts';
import { bindDiagram } from '../kernel/diagramBinding';
import { KernelEventBus } from '../kernel/eventBus';
import { SCHEMA_VERSION } from '../kernel/model/schema';
import { PluginRegistry } from '../kernel/pluginRegistry';
import { createProjectIO, type ProjectIO } from '../kernel/services/projectIO';
import { createModelStore } from '../kernel/state/store';
import { createDfdCanvasPlugin } from '../plugins/diagram/dfd-canvas';
import { createLocalFilePlugin } from '../plugins/storage/local-file';

/**
 * D1 acceptance: "diagram built on canvas appears in the store and survives a save/load round trip."
 *
 * Wires the real plug-in, kernel binding, store, project IO and local-file storage together.
 * jsdom has no layout, so React Flow never draws edges here; flows are checked in the store.
 */

const blankProject = (): Project => ({
    schemaVersion: SCHEMA_VERSION,
    id: 'project-1',
    title: 'Round trip',
    owner: '',
    description: '',
    reviewers: [],
    methodologyIds: [],
    elements: [],
    dataFlows: [],
    trustBoundaries: [],
    threats: [],
    createdAt: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-28T00:00:00.000Z',
});

const settle = () =>
    act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });

async function clickButton(container: HTMLElement, label: string): Promise<void> {
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label);
    if (!button) throw new Error(`No "${label}" button on the canvas`);
    await act(async () => {
        button.click();
    });
    await settle();
}

const nodeCount = (container: HTMLElement) => container.querySelectorAll('.react-flow__node').length;

describe('D1 DFD canvas <-> store <-> save/load', () => {
    let events: KernelEventBus;
    let store: ReturnType<typeof createModelStore>;
    let diagram: Diagram;
    let container: HTMLElement;
    let unbind: () => void;
    let io: ProjectIO;
    let fileContents: string;

    const storage = () =>
        createLocalFilePlugin({
            showSaveFilePicker: async () => ({
                name: 'model.json',
                getFile: async () => new File([fileContents], 'model.json'),
                createWritable: async () => ({
                    write: async (data) => {
                        fileContents = String(data);
                    },
                    close: async () => {},
                }),
            }),
            showOpenFilePicker: async () => [{ name: 'model.json', getFile: async () => new File([fileContents], 'model.json') }],
            pickFile: async () => new File([fileContents], 'model.json'),
            download: () => {},
        });

    beforeEach(async () => {
        events = new KernelEventBus();
        store = createModelStore({ events });
        const registry = new PluginRegistry(events);
        diagram = createDfdCanvasPlugin();
        registry.register(diagram);
        await registry.enable(diagram.id);

        store.getState().loadProject(blankProject());
        container = document.createElement('div');
        container.style.cssText = 'width:800px;height:600px';
        document.body.append(container);
        unbind = bindDiagram({ diagram, container, store });
        await settle();

        fileContents = '';
        io = createProjectIO({
            store,
            events,
            notify: () => {},
            download: () => {},
            confirmDiscard: () => true,
        });
    });

    afterEach(() => {
        act(() => unbind());
        container.remove();
    });

    it('writes elements drawn on the canvas into the store', async () => {
        await clickButton(container, 'Add process');
        await clickButton(container, 'Add data store');
        await clickButton(container, 'Add external entity');

        const { elements } = store.getState().project!;
        expect(elements.map((e) => e.type)).toEqual(['process', 'dataStore', 'externalEntity']);
        expect(new Set(elements.map((e) => e.id)).size).toBe(3);
        expect(store.getState().dirty).toBe(true);
        expect(diagram.getAccessibleView().textContent).toContain('Process 1 (Process)');
    });

    it('shows undo and store-side changes on the canvas', async () => {
        await clickButton(container, 'Add process');
        expect(nodeCount(container)).toBe(1);

        await act(async () => store.getState().undo());
        await settle();
        expect(nodeCount(container)).toBe(0);

        await act(async () => store.getState().redo());
        await settle();
        expect(nodeCount(container)).toBe(1);
    });

    it('survives save -> new -> open with elements, flows and untouched fields intact', async () => {
        await clickButton(container, 'Add process');
        await clickButton(container, 'Add data store');
        const [a, b] = store.getState().project!.elements;
        store.getState().addDataFlow({
            id: 'flow-1',
            name: 'Login',
            sourceId: a!.id,
            targetId: b!.id,
            protocol: 'HTTPS',
            properties: { encrypted: true },
        });
        await settle();
        const saved = store.getState().project!;

        await io.save(storage());
        expect(JSON.parse(fileContents)).toMatchObject({ elements: [{ id: a!.id }, { id: b!.id }], dataFlows: [{ id: 'flow-1' }] });
        expect(store.getState().dirty).toBe(false);

        io.newProject();
        await settle();
        expect(nodeCount(container)).toBe(0);

        await io.open(storage());
        await settle();

        const loaded = store.getState().project!;
        expect(loaded.elements).toEqual(saved.elements);
        expect(loaded.dataFlows).toEqual(saved.dataFlows);
        expect(nodeCount(container)).toBe(2);
        // Loading must not look like an edit made on the canvas.
        expect(store.getState().dirty).toBe(false);
    });
});