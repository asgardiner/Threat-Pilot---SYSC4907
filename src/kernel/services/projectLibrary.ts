import type { StoreApi } from 'zustand/vanilla';
import type { Id, Project } from '../contracts';
import {
    DEFAULT_TITLE,
    isMetadataUnchanged,
    normalizeMetadataPatch,
    type ProjectMetadata,
} from '../model/metadata';
import { SCHEMA_VERSION, validateModel } from '../model/schema';
import type { ModelStore } from '../state/store';

/**
 * K3: the list of projects kept in this browser.
 *
 * Held in memory and mirrored to localStorage after every change. Each stored project is
 * re-validated by K2 on load, so a corrupt or hand-edited entry is dropped (and reported)
 * instead of crashing the app. If localStorage is unavailable or full the list still works
 * for the session and `onPersistError` is called once.
 */

export const PROJECT_LIBRARY_KEY = 'threatpilot.projects.v1';
const STORAGE_FORMAT_VERSION = 1;

/** The slice of `Storage` (localStorage) the library needs. */
export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export class LibraryError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'LibraryError';
    }
}

export interface ProjectLibraryDeps {
    /** Defaults to `window.localStorage` (or none, if the browser blocks it). */
    storage?: KeyValueStorage | null;
    key?: string;
    newId?: () => Id;
    now?: () => string;
    /** Something stored could not be used (corrupt JSON, invalid projects). */
    onProblem?(message: string): void;
    /** Writing to storage failed; called again only after a write has succeeded in between. */
    onPersistError?(error: unknown): void;
}

export interface ProjectLibrary {
    /** Most recently updated first. */
    list(): Project[];
    get(id: Id): Project | undefined;
    /** New blank project with the given metadata. Throws `LibraryError` if the title is blank. */
    create(metadata: Partial<ProjectMetadata>): Project;
    /** Edit metadata of a stored project. Throws `LibraryError` for an unknown id or blank title. */
    updateMetadata(id: Id, patch: Partial<ProjectMetadata>): Project;
    /** Insert or replace a whole project (used to keep the open project's latest edits). */
    upsert(project: Project): void;
    remove(id: Id): boolean;
    subscribe(listener: () => void): () => void;
}

function defaultStorage(): KeyValueStorage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null; // access can throw (blocked cookies / privacy modes)
    }
}

export function createProjectLibrary(deps: ProjectLibraryDeps = {}): ProjectLibrary {
    const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
    const key = deps.key ?? PROJECT_LIBRARY_KEY;
    const now = deps.now ?? (() => new Date().toISOString());
    const newId = deps.newId ?? (() => crypto.randomUUID());

    const projects = new Map<Id, Project>();
    const listeners = new Set<() => void>();
    let persistFailing = false;

    // ── load ────────────────────────────────────────────────────────────────
    const load = () => {
        let text: string | null;
        try {
            text = storage?.getItem(key) ?? null;
        } catch (err) {
            deps.onProblem?.(`Could not read saved projects from this browser. ${String(err)}`);
            return;
        }
        if (text === null) return;

        let entries: unknown;
        try {
            const parsed: unknown = JSON.parse(text);
            entries = (parsed as { projects?: unknown } | null)?.projects;
            if (!Array.isArray(entries)) throw new Error('missing "projects" list');
        } catch (err) {
            deps.onProblem?.(`The saved project list in this browser is unreadable and was ignored. ${String(err)}`);
            return;
        }

        let dropped = 0;
        for (const entry of entries) {
            const result = validateModel(entry);
            if (result.ok) projects.set(result.model.id, result.model);
            else dropped++;
        }
        if (dropped > 0) {
            deps.onProblem?.(`${dropped} saved project${dropped === 1 ? ' was' : 's were'} invalid and skipped.`);
        }
    };
    load();

    // ── persist + notify ────────────────────────────────────────────────────
    const persist = () => {
        if (!storage) return;
        try {
            storage.setItem(key, JSON.stringify({ version: STORAGE_FORMAT_VERSION, projects: [...projects.values()] }));
            persistFailing = false;
        } catch (err) {
            if (!persistFailing) deps.onPersistError?.(err);
            persistFailing = true;
        }
    };
    const changed = () => {
        persist();
        for (const listener of [...listeners]) listener();
    };

    const sorted = () =>
        [...projects.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));

    const normalize = (patch: Partial<ProjectMetadata>) => {
        const result = normalizeMetadataPatch(patch);
        if (!result.ok) throw new LibraryError(result.error);
        return result.value;
    };

    return {
        list: sorted,
        get: (id) => projects.get(id),

        create(metadata) {
            const value = normalize({
                title: metadata.title ?? '',
                owner: metadata.owner ?? '',
                description: metadata.description ?? '',
                reviewers: metadata.reviewers ?? [],
            });
            const t = now();
            const project: Project = {
                schemaVersion: SCHEMA_VERSION,
                id: newId(),
                title: value.title ?? DEFAULT_TITLE,
                owner: value.owner ?? '',
                description: value.description ?? '',
                reviewers: value.reviewers ?? [],
                methodologyIds: [],
                elements: [],
                dataFlows: [],
                trustBoundaries: [],
                threats: [],
                createdAt: t,
                updatedAt: t,
            };
            projects.set(project.id, project);
            changed();
            return project;
        },

        updateMetadata(id, patch) {
            const current = projects.get(id);
            if (!current) throw new LibraryError('That project no longer exists.');
            const value = normalize(patch);
            if (isMetadataUnchanged(current, value)) return current;
            const next: Project = { ...current, ...value, updatedAt: now() };
            projects.set(id, next);
            changed();
            return next;
        },

        upsert(project) {
            if (projects.get(project.id) === project) return;
            projects.set(project.id, project);
            changed();
        },

        remove(id) {
            if (!projects.delete(id)) return false;
            changed();
            return true;
        },

        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

export interface LibrarySync {
    /** Write the open project into the library now (cancels any pending write). */
    flush(): void;
    stop(): void;
}

/**
 * Keeps the library's copy of the open project current: every change to the store's project
 * (canvas edits, undo, load, metadata) is written to the library, debounced so dragging a node
 * doesn't rewrite localStorage on every frame. Call `flush` before switching or closing projects.
 */
export function syncLibraryWithStore(
    library: ProjectLibrary,
    store: StoreApi<ModelStore>,
    options: { debounceMs?: number } = {},
): LibrarySync {
    const delay = options.debounceMs ?? 300;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        const project = store.getState().project;
        if (project) library.upsert(project);
    };

    const unsubscribe = store.subscribe((state, previous) => {
        if (state.project === previous.project || !state.project) return;
        clearTimeout(timer);
        timer = setTimeout(flush, delay);
    });

    return {
        flush,
        stop() {
            clearTimeout(timer);
            unsubscribe();
        },
    };
}
