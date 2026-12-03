import { describe, expect, it } from 'vitest';
import { KernelEventBus } from '../kernel/eventBus';
import { createProjectIO } from '../kernel/services/projectIO';
import {
    createProjectLibrary,
    syncLibraryWithStore,
    type KeyValueStorage,
} from '../kernel/services/projectLibrary';
import { createProjectManager } from '../kernel/services/projectManager';
import { createModelStore } from '../kernel/state/store';
import { createLocalFilePlugin } from '../plugins/storage/local-file';

/**
 * K3 acceptance: "user can create, edit and delete projects; metadata appears in the saved JSON."
 * Real library + manager + store + project IO + local-file storage; only localStorage and the
 * file pickers are faked.
 */

function setup(storage: KeyValueStorage) {
    const library = createProjectLibrary({ storage });
    const store = createModelStore({ events: new KernelEventBus() });
    const sync = syncLibraryWithStore(library, store);
    const manager = createProjectManager({ library, store, flush: sync.flush });
    const io = createProjectIO({ store, notify: () => {}, download: () => {}, confirmDiscard: () => true });

    const files = new Map<string, string>();
    const plugin = createLocalFilePlugin({
        showSaveFilePicker: async ({ suggestedName }) => ({
            name: suggestedName,
            getFile: async () => new File([files.get(suggestedName) ?? ''], suggestedName),
            createWritable: async () => ({
                write: async (data) => void files.set(suggestedName, String(data)),
                close: async () => {},
            }),
        }),
        pickFile: async () => {
            throw new Error('not used');
        },
        download: () => {},
    });
    return { library, store, manager, io, plugin, files };
}

const newStorage = (): KeyValueStorage => {
    const data: Record<string, string> = {};
    return { getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('K3 project manager', () => {
    it('writes created and edited metadata into the saved JSON', async () => {
        const { manager, store, io, plugin, files } = setup(newStorage());
        const p = manager.create({ title: 'Payments', owner: 'Ada', description: 'Checkout', reviewers: ['Bob', 'Cy'] });
        manager.open(p.id);
        manager.update(p.id, { title: 'Payments v2', owner: 'Grace', description: 'Checkout and refunds', reviewers: ['Bob', 'Dee'] });

        await io.save(plugin);
        expect(store.getState().dirty).toBe(false);

        const saved = JSON.parse(files.get('payments-v2.threatpilot.json')!);
        expect(saved).toMatchObject({
            id: p.id,
            title: 'Payments v2',
            owner: 'Grace',
            description: 'Checkout and refunds',
            reviewers: ['Bob', 'Dee'],
        });
    });

    it('survives a reload: a new library on the same localStorage lists, opens and edits the project', () => {
        const storage = newStorage();
        const first = setup(storage);
        const p = first.manager.create({ title: 'Kept', owner: 'Ada' });
        first.manager.open(p.id);
        first.store.getState().addElement({ id: 'e1', type: 'process', name: 'API', position: { x: 0, y: 0 }, properties: {} });
        first.manager.update(p.id, { owner: 'Grace' }); // flushes the canvas edit too

        const second = setup(storage);
        expect(second.manager.list().map((x) => x.title)).toEqual(['Kept']);
        second.manager.open(p.id);
        expect(second.store.getState().project).toMatchObject({ owner: 'Grace', elements: [{ name: 'API' }] });

        second.manager.remove(p.id);
        expect(setup(storage).manager.list()).toEqual([]);
    });

    it('does not save one project over the file of another after switching', async () => {
        const { manager, io, plugin, files } = setup(newStorage());
        const a = manager.create({ title: 'Alpha' });
        const b = manager.create({ title: 'Beta' });

        manager.open(a.id);
        await io.save(plugin);
        manager.open(b.id);
        await io.save(plugin);

        expect(JSON.parse(files.get('alpha.threatpilot.json')!).title).toBe('Alpha');
        expect(JSON.parse(files.get('beta.threatpilot.json')!).title).toBe('Beta');
    });
});
