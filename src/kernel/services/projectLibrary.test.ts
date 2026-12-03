import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSampleProject } from '../model/fixtures';
import { createModelStore } from '../state/store';
import {
    createProjectLibrary,
    LibraryError,
    PROJECT_LIBRARY_KEY,
    syncLibraryWithStore,
    type KeyValueStorage,
} from './projectLibrary';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
    const data = { ...initial };
    return {
        data,
        getItem: (k) => data[k] ?? null,
        setItem: (k, v) => {
            data[k] = v;
        },
    };
}

let n = 0;
let tick = 0;
const make = (storage: KeyValueStorage | null = memoryStorage(), extra = {}) =>
    createProjectLibrary({
        storage,
        newId: () => `id-${++n}`,
        now: () => new Date(Date.UTC(2026, 11, 1, 0, 0, tick++)).toISOString(),
        ...extra,
    });

beforeEach(() => {
    n = 0;
    tick = 0;
});

describe('create / update / remove', () => {
    it('creates a blank project with trimmed metadata and cleaned reviewers', () => {
        const lib = make();
        const p = lib.create({ title: '  Payments  ', owner: ' Ada ', description: 'Card flow', reviewers: ['Bob', ' bob ', '', 'Cy'] });
        expect(p).toMatchObject({ id: 'id-1', title: 'Payments', owner: 'Ada', description: 'Card flow', reviewers: ['Bob', 'Cy'] });
        expect(p.elements).toEqual([]);
        expect(lib.get('id-1')).toBe(p);
    });

    it('rejects a blank title', () => {
        expect(() => make().create({ title: '   ' })).toThrow(LibraryError);
    });

    it('edits metadata, bumps updatedAt, and ignores no-op edits', () => {
        const lib = make();
        const p = lib.create({ title: 'A' });
        const edited = lib.updateMetadata(p.id, { title: 'B', reviewers: ['x'] });
        expect(edited).toMatchObject({ title: 'B', reviewers: ['x'] });
        expect(edited.updatedAt > p.updatedAt).toBe(true);

        const listener = vi.fn();
        lib.subscribe(listener);
        expect(lib.updateMetadata(p.id, { title: 'B' })).toBe(edited);
        expect(listener).not.toHaveBeenCalled();
    });

    it('rejects edits to an unknown project or a blank title', () => {
        const lib = make();
        expect(() => lib.updateMetadata('nope', { title: 'x' })).toThrow(LibraryError);
        const p = lib.create({ title: 'A' });
        expect(() => lib.updateMetadata(p.id, { title: '' })).toThrow('Title is required');
        expect(lib.get(p.id)!.title).toBe('A');
    });

    it('removes projects and lists newest-updated first', () => {
        const lib = make();
        const a = lib.create({ title: 'A' });
        const b = lib.create({ title: 'B' });
        expect(lib.list().map((p) => p.id)).toEqual([b.id, a.id]);
        lib.updateMetadata(a.id, { owner: 'z' });
        expect(lib.list().map((p) => p.id)).toEqual([a.id, b.id]);
        expect(lib.remove(a.id)).toBe(true);
        expect(lib.remove(a.id)).toBe(false);
        expect(lib.list().map((p) => p.id)).toEqual([b.id]);
    });

    it('notifies subscribers until they unsubscribe', () => {
        const lib = make();
        const listener = vi.fn();
        const off = lib.subscribe(listener);
        lib.create({ title: 'A' });
        off();
        lib.create({ title: 'B' });
        expect(listener).toHaveBeenCalledOnce();
    });
});

describe('persistence', () => {
    it('writes every change to storage and a new library reads it back', () => {
        const storage = memoryStorage();
        const lib = make(storage);
        const p = lib.create({ title: 'Kept', owner: 'Ada', reviewers: ['Bob'] });
        lib.updateMetadata(p.id, { description: 'edited' });

        const reloaded = make(storage);
        expect(reloaded.list()).toEqual([lib.get(p.id)]);
        expect(reloaded.get(p.id)).toMatchObject({ title: 'Kept', owner: 'Ada', reviewers: ['Bob'], description: 'edited' });

        reloaded.remove(p.id);
        expect(make(storage).list()).toEqual([]);
    });

    it('skips invalid stored projects and reports them', () => {
        const good = makeSampleProject();
        const storage = memoryStorage({
            [PROJECT_LIBRARY_KEY]: JSON.stringify({ version: 1, projects: [good, { id: 'bad' }] }),
        });
        const onProblem = vi.fn();
        const lib = make(storage, { onProblem });
        expect(lib.list().map((p) => p.id)).toEqual([good.id]);
        expect(onProblem).toHaveBeenCalledWith(expect.stringMatching(/1 saved project was invalid/));
    });

    it('ignores unreadable JSON and reports it', () => {
        const onProblem = vi.fn();
        const lib = make(memoryStorage({ [PROJECT_LIBRARY_KEY]: '{oops' }), { onProblem });
        expect(lib.list()).toEqual([]);
        expect(onProblem).toHaveBeenCalledOnce();
    });

    it('works in memory when storage is unavailable', () => {
        const lib = make(null);
        lib.create({ title: 'Session only' });
        expect(lib.list()).toHaveLength(1);
    });

    it('keeps working and reports once when writes fail (quota)', () => {
        const storage: KeyValueStorage = {
            getItem: () => null,
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
        };
        const onPersistError = vi.fn();
        const lib = make(storage, { onPersistError });
        lib.create({ title: 'A' });
        lib.create({ title: 'B' });
        expect(lib.list()).toHaveLength(2);
        expect(onPersistError).toHaveBeenCalledOnce();
    });
});

describe('syncLibraryWithStore', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('writes the open project into the library after the debounce, using its latest state', () => {
        const lib = make();
        const store = createModelStore();
        syncLibraryWithStore(lib, store, { debounceMs: 100 });

        store.getState().loadProject(makeSampleProject());
        store.getState().updateMetadata({ title: 'Renamed' });
        store.getState().updateMetadata({ owner: 'carol' });
        expect(lib.list()).toEqual([]);

        vi.advanceTimersByTime(100);
        expect(lib.list()).toHaveLength(1);
        expect(lib.list()[0]).toMatchObject({ title: 'Renamed', owner: 'carol' });
    });

    it('flush writes immediately; closing a project does not resurrect it', () => {
        const lib = make();
        const store = createModelStore();
        const sync = syncLibraryWithStore(lib, store);
        store.getState().loadProject(makeSampleProject());
        sync.flush();
        expect(lib.get('p1')).toBeDefined();

        store.getState().updateMetadata({ title: 'Changed' });
        store.getState().closeProject();
        lib.remove('p1');
        vi.advanceTimersByTime(1000);
        expect(lib.get('p1')).toBeUndefined();
    });
});
