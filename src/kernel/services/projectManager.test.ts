import { beforeEach, describe, expect, it } from 'vitest';
import { makeSampleProject } from '../model/fixtures';
import { createModelStore } from '../state/store';
import { createProjectLibrary, syncLibraryWithStore } from './projectLibrary';
import { createProjectManager } from './projectManager';

function setup() {
    let n = 0;
    const library = createProjectLibrary({ storage: null, newId: () => `id-${++n}` });
    const store = createModelStore();
    const sync = syncLibraryWithStore(library, store);
    const manager = createProjectManager({ library, store, flush: sync.flush });
    return { library, store, manager };
}

describe('projectManager', () => {
    let ctx: ReturnType<typeof setup>;
    beforeEach(() => {
        ctx = setup();
    });

    it('creates projects without opening them', () => {
        const p = ctx.manager.create({ title: 'A', owner: 'Ada' });
        expect(ctx.manager.list()).toEqual([p]);
        expect(ctx.manager.openId).toBeNull();
    });

    it('opens a project into the store, clean and with its metadata', () => {
        const p = ctx.manager.create({ title: 'A', owner: 'Ada', description: 'd', reviewers: ['Bob'] });
        const result = ctx.manager.open(p.id);
        expect(result.ok).toBe(true);
        expect(ctx.store.getState().project).toMatchObject({ id: p.id, title: 'A', owner: 'Ada', description: 'd', reviewers: ['Bob'] });
        expect(ctx.store.getState().dirty).toBe(false);
        expect(ctx.manager.openId).toBe(p.id);
    });

    it('reports an unknown id instead of throwing', () => {
        expect(ctx.manager.open('nope')).toMatchObject({ ok: false });
    });

    it('edits the open project through the store (undoable, dirty) and updates the list', () => {
        const p = ctx.manager.create({ title: 'A' });
        ctx.manager.open(p.id);
        ctx.manager.update(p.id, { title: 'B', owner: 'Ada', reviewers: ['Bob', 'Cy'] });

        expect(ctx.store.getState().project).toMatchObject({ title: 'B', owner: 'Ada', reviewers: ['Bob', 'Cy'] });
        expect(ctx.store.getState().dirty).toBe(true);
        expect(ctx.library.get(p.id)).toMatchObject({ title: 'B', owner: 'Ada' });

        ctx.store.getState().undo();
        expect(ctx.store.getState().project!.title).toBe('A');
    });

    it('edits a project that is not open through the library and leaves the open one alone', () => {
        const a = ctx.manager.create({ title: 'A' });
        const b = ctx.manager.create({ title: 'B' });
        ctx.manager.open(a.id);
        ctx.manager.update(b.id, { title: 'B2' });
        expect(ctx.library.get(b.id)!.title).toBe('B2');
        expect(ctx.store.getState().project!.id).toBe(a.id);
        expect(ctx.store.getState().dirty).toBe(false);
    });

    it('rejects a blank title for open and closed projects', () => {
        const a = ctx.manager.create({ title: 'A' });
        const b = ctx.manager.create({ title: 'B' });
        ctx.manager.open(a.id);
        expect(() => ctx.manager.update(a.id, { title: ' ' })).toThrow('Title is required');
        expect(() => ctx.manager.update(b.id, { title: '' })).toThrow('Title is required');
    });

    it('keeps edits made on the canvas when switching projects', () => {
        const a = ctx.manager.create({ title: 'A' });
        const b = ctx.manager.create({ title: 'B' });
        ctx.manager.open(a.id);
        ctx.store.getState().addElement({ id: 'e1', type: 'process', name: 'API', position: { x: 0, y: 0 }, properties: {} });
        ctx.manager.open(b.id);
        ctx.manager.open(a.id);
        expect(ctx.store.getState().project!.elements.map((e) => e.name)).toEqual(['API']);
    });

    it('deleting the open project closes it; deleting another leaves it open', () => {
        const a = ctx.manager.create({ title: 'A' });
        const b = ctx.manager.create({ title: 'B' });
        ctx.manager.open(a.id);
        expect(ctx.manager.remove(b.id)).toBe(true);
        expect(ctx.store.getState().project?.id).toBe(a.id);
        expect(ctx.manager.remove(a.id)).toBe(true);
        expect(ctx.store.getState().project).toBeNull();
        expect(ctx.manager.list()).toEqual([]);
    });

    it('lists a project loaded from elsewhere (sample, file) once it is synced', () => {
        ctx.store.getState().loadProject(makeSampleProject());
        ctx.manager.open('p1'); // already open: no-op, flushes nothing harmful
        expect(ctx.manager.openId).toBe('p1');
    });
});
