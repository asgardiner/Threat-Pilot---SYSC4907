// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import type { Diagram, Project } from '../kernel/contracts';
import { bindDiagram } from '../kernel/diagramBinding';
import { KernelEventBus } from '../kernel/eventBus';
import { makeSampleProject } from '../kernel/model/fixtures';
import { PluginRegistry } from '../kernel/pluginRegistry';
import { createProjectIO, type ProjectIO } from '../kernel/services/projectIO';
import { createModelStore } from '../kernel/state/store';
import { createDfdCanvasPlugin } from '../plugins/diagram/dfd-canvas';
import { createLocalFilePlugin } from '../plugins/storage/local-file';

/**
 * D2 acceptance: "edits update the store; boundary membership is in the JSON."
 *
 * Drives the real properties panel through the DOM, with the real plug-in, kernel binding,
 * store, project IO and local-file storage. jsdom has no layout, so boxes have no measured
 * size here (the pure geometry is covered in boundaries.test.ts).
 */

/** Sample project minus its boundary, so each test starts from "elements only". */
const startProject = (): Project => ({ ...makeSampleProject(), trustBoundaries: [], threats: [] });

const settle = () =>
    act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });

describe('D2 properties panel and trust boundaries', () => {
    let events: KernelEventBus;
    let store: ReturnType<typeof createModelStore>;
    let diagram: Diagram;
    let container: HTMLElement;
    let unbind: () => void;
    let io: ProjectIO;
    let fileContents: string;

    const project = () => store.getState().project!;
    const panel = () => container.querySelector<HTMLElement>('.dfd-panel')!;

    async function click(el: Element | undefined | null, what: string): Promise<void> {
        if (!el) throw new Error(`Not found: ${what}`);
        await act(async () => {
            (el as HTMLElement).click();
        });
        await settle();
    }

    const button = (root: ParentNode, label: string) =>
        [...root.querySelectorAll('button')].find((b) => b.textContent === label);

    const selectElement = (name: string) =>
        click(
            [...container.querySelectorAll('.react-flow__node-process, .react-flow__node-dataStore, .react-flow__node-externalEntity')].find(
                (n) => n.textContent === name,
            ),
            `node "${name}"`,
        );

    const field = (label: string) =>
        [...panel().querySelectorAll('label')].find((l) => l.textContent === label)?.control as HTMLInputElement | HTMLTextAreaElement;

    const checkbox = (label: string) =>
        [...panel().querySelectorAll<HTMLLabelElement>('label.dfd-check')].find((l) => l.textContent === label)!
            .control as HTMLInputElement;

    /** Types into a panel field and leaves it, the way a user commits an edit. */
    async function enter(label: string, value: string): Promise<void> {
        const input = field(label);
        const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        await act(async () => {
            input.focus();
            Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.blur();
        });
        await settle();
    }

    const tick = (label: string) => click(checkbox(label), `checkbox "${label}"`);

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

        store.getState().loadProject(startProject());
        container = document.createElement('div');
        container.style.cssText = 'width:1000px;height:600px';
        document.body.append(container);
        unbind = bindDiagram({ diagram, container, store });
        await settle();

        fileContents = '';
        io = createProjectIO({ store, events, notify: () => {}, download: () => {}, confirmDiscard: () => true });
    });

    afterEach(() => {
        act(() => unbind());
        container.remove();
    });

    describe('editing an element', () => {
        it('shows a hint until something is selected', () => {
            expect(panel().textContent).toContain('Select an element to edit');
        });

        it('shows the selected element and its type-specific attributes', async () => {
            await selectElement('DB');
            expect(panel().querySelector('h2')!.textContent).toBe('Element properties');
            expect(field('Name').value).toBe('DB');
            // A data store offers data-store attributes only.
            expect(checkbox('Stores sensitive data')).toBeTruthy();
            expect(() => checkbox('Authenticates callers')).toThrow();

            await selectElement('API');
            expect(checkbox('Authenticates callers').checked).toBe(true); // from properties.authenticated
            expect(() => checkbox('Stores sensitive data')).toThrow();
        });

        it('renames an element in the store', async () => {
            await selectElement('DB');
            await enter('Name', 'Orders DB');

            expect(project().elements.find((e) => e.id === 'e3')!.name).toBe('Orders DB');
            expect(store.getState().dirty).toBe(true);
            expect(diagram.getAccessibleView().textContent).toContain('Orders DB (Data store)');
        });

        it('ignores a blank name instead of saving it', async () => {
            await selectElement('DB');
            await enter('Name', '   ');
            expect(project().elements.find((e) => e.id === 'e3')!.name).toBe('DB');
            expect(field('Name').value).toBe('DB');
        });

        it('sets and clears the description', async () => {
            await selectElement('DB');
            await enter('Description', 'Primary order store');
            expect(project().elements.find((e) => e.id === 'e3')!.description).toBe('Primary order store');

            await enter('Description', '');
            expect(project().elements.find((e) => e.id === 'e3')!.description).toBeUndefined();
        });

        it('stores "stores sensitive data" in the element properties, keeping the others', async () => {
            await selectElement('DB');
            await tick('Stores sensitive data');
            expect(project().elements.find((e) => e.id === 'e3')!.properties).toEqual({
                encrypted: false,
                storesSensitiveData: true,
            });

            await tick('Encrypted at rest');
            expect(project().elements.find((e) => e.id === 'e3')!.properties).toEqual({
                encrypted: true,
                storesSensitiveData: true,
            });
        });

        it('makes each edit one undo step, and undo is reflected in the panel', async () => {
            await selectElement('DB');
            await enter('Name', 'Orders DB');
            await tick('Stores sensitive data');

            await act(async () => store.getState().undo());
            await settle();
            expect(project().elements.find((e) => e.id === 'e3')!.properties).toEqual({ encrypted: false });
            expect(checkbox('Stores sensitive data').checked).toBe(false);

            await act(async () => store.getState().undo());
            await settle();
            expect(project().elements.find((e) => e.id === 'e3')!.name).toBe('DB');
            expect(field('Name').value).toBe('DB');
        });
    });

    describe('trust boundaries', () => {
        it('creates a boundary from the selected elements', async () => {
            await selectElement('API');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');

            expect(project().trustBoundaries).toHaveLength(1);
            expect(project().trustBoundaries[0]).toMatchObject({ name: 'Trust boundary 1', elementIds: ['e2'] });
            // The new boundary is selected, so the panel is ready to edit it.
            expect(panel().querySelector('h2')!.textContent).toBe('Trust boundary');
            expect(field('Name').value).toBe('Trust boundary 1');
        });

        it('draws a box for a boundary that has members, and none for an empty one', async () => {
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            expect(container.querySelectorAll('.dfd-boundary')).toHaveLength(0);

            await tick('API');
            expect(container.querySelectorAll('.dfd-boundary')).toHaveLength(1);
        });

        it('assigns elements to a boundary from the boundary panel', async () => {
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            expect(project().trustBoundaries[0]!.elementIds).toEqual([]);

            await tick('API');
            await tick('DB');
            expect(project().trustBoundaries[0]!.elementIds).toEqual(['e2', 'e3']);

            await tick('API');
            expect(project().trustBoundaries[0]!.elementIds).toEqual(['e3']);
        });

        it('assigns an element to a boundary from the element panel', async () => {
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            await enter('Name', 'Backend');

            await selectElement('DB');
            expect(checkbox('Backend').checked).toBe(false);
            await tick('Backend');
            expect(project().trustBoundaries[0]).toMatchObject({ name: 'Backend', elementIds: ['e3'] });

            await tick('Backend');
            expect(project().trustBoundaries[0]!.elementIds).toEqual([]);
        });

        it('lets an element sit inside more than one boundary', async () => {
            await selectElement('API');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            await selectElement('API');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');

            expect(project().trustBoundaries.map((b) => b.elementIds)).toEqual([['e2'], ['e2']]);
            await selectElement('API');
            expect(checkbox('Trust boundary 1').checked).toBe(true);
            expect(checkbox('Trust boundary 2').checked).toBe(true);
        });

        it('renames a boundary and can select it from the list or its label', async () => {
            await selectElement('API');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            await enter('Name', 'Backend');
            expect(project().trustBoundaries[0]!.name).toBe('Backend');

            // Click away, then bring it back through the panel list ...
            await click(container.querySelector('.react-flow__pane'), 'pane');
            expect(panel().querySelector('h2')!.textContent).toBe('Properties');
            await click(button(panel(), 'Backend (1)'), 'boundary in list');
            expect(panel().querySelector('h2')!.textContent).toBe('Trust boundary');

            // ... or through the label on the canvas.
            await click(container.querySelector('.react-flow__pane'), 'pane');
            await click(container.querySelector('.dfd-boundary__label'), 'boundary label');
            expect(field('Name').value).toBe('Backend');
        });

        it('deletes a boundary but keeps its elements', async () => {
            await selectElement('API');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            await click(button(panel(), 'Delete trust boundary'), 'delete');

            expect(project().trustBoundaries).toEqual([]);
            expect(project().elements).toHaveLength(3);
        });

        it('drops a deleted element from its boundary', async () => {
            await selectElement('API');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            await tick('DB');
            expect(project().trustBoundaries[0]!.elementIds).toEqual(['e2', 'e3']);

            await selectElement('DB');
            await click(button(container, 'Delete selected'), 'Delete selected');
            expect(project().elements.map((e) => e.id)).toEqual(['e1', 'e2']);
            expect(project().trustBoundaries[0]!.elementIds).toEqual(['e2']);
        });

        it('shows boundaries loaded from a file, with their members ticked', async () => {
            await act(async () => {
                store.getState().loadProject(makeSampleProject()); // has boundary b1 = [e2, e3]
            });
            await settle();
            expect(container.querySelectorAll('.dfd-boundary')).toHaveLength(1);

            await selectElement('API');
            expect(checkbox('Backend').checked).toBe(true);
            await selectElement('User');
            expect(checkbox('Backend').checked).toBe(false);
        });
    });

    describe('acceptance: membership is in the JSON and survives save/load', () => {
        it('writes edits and boundary membership to the saved file, and reads them back', async () => {
            await selectElement('DB');
            await enter('Name', 'Orders DB');
            await tick('Stores sensitive data');
            await click(button(container, 'Add trust boundary'), 'Add trust boundary');
            await enter('Name', 'Backend');
            await tick('API');

            await io.save(storage());
            const saved = JSON.parse(fileContents) as Project;
            expect(saved.trustBoundaries).toEqual([
                { id: expect.any(String), name: 'Backend', elementIds: ['e3', 'e2'] },
            ]);
            expect(saved.elements.find((e) => e.id === 'e3')).toMatchObject({
                name: 'Orders DB',
                properties: { storesSensitiveData: true, encrypted: false },
            });

            io.newProject();
            await settle();
            expect(container.querySelectorAll('.dfd-boundary')).toHaveLength(0);

            await io.open(storage());
            await settle();
            expect(project().trustBoundaries).toEqual(saved.trustBoundaries);
            expect(container.querySelectorAll('.dfd-boundary')).toHaveLength(1);

            await selectElement('Orders DB');
            expect(checkbox('Stores sensitive data').checked).toBe(true);
            expect(checkbox('Backend').checked).toBe(true);
            expect(store.getState().dirty).toBe(false);
        });
    });
});
