import type { StoreApi } from 'zustand/vanilla';
import type { Id, Project } from '../contracts';
import type { ProjectMetadata } from '../model/metadata';
import { formatValidationErrors } from '../model/schema';
import type { ModelStore } from '../state/store';
import type { ProjectLibrary } from './projectLibrary';

/**
 * K3: what the project list screen talks to. Sits between the library (the list of saved
 * projects) and the model store (the one open project) so the screen needn't know which is which.
 *
 * - Editing the open project goes through the store: undoable, marks the file dirty, and the
 *   new title / owner / description / reviewers end up in the next saved JSON.
 * - Deleting the open project closes it first.
 * - Opening flushes pending edits of the current project into the library before switching.
 */
export interface ProjectManager {
    list(): Project[];
    subscribe(listener: () => void): () => void;
    /** Id of the project open in the editor, if any. */
    readonly openId: Id | null;
    create(metadata: Partial<ProjectMetadata>): Project;
    update(id: Id, patch: Partial<ProjectMetadata>): Project;
    /** Returns false if there was nothing with that id. */
    remove(id: Id): boolean;
    open(id: Id): { ok: true; project: Project } | { ok: false; error: string };
}

export interface ProjectManagerDeps {
    library: ProjectLibrary;
    store: StoreApi<ModelStore>;
    /** Writes the open project into the library now (see `syncLibraryWithStore`). */
    flush(): void;
}

export function createProjectManager({ library, store, flush }: ProjectManagerDeps): ProjectManager {
    const openId = () => store.getState().project?.id ?? null;

    return {
        list: () => library.list(),
        subscribe: (listener) => library.subscribe(listener),
        get openId() {
            return openId();
        },

        create: (metadata) => library.create(metadata),

        update(id, patch) {
            if (openId() === id) {
                store.getState().updateMetadata(patch);
                flush();
                return store.getState().project!;
            }
            return library.updateMetadata(id, patch);
        },

        remove(id) {
            if (openId() === id) store.getState().closeProject();
            return library.remove(id);
        },

        open(id) {
            const project = library.get(id);
            if (!project) return { ok: false, error: 'That project no longer exists.' };
            if (openId() === id) return { ok: true, project: store.getState().project! };
            flush();
            const result = store.getState().loadProject(project);
            if (!result.ok) {
                return { ok: false, error: `That project could not be opened:\n${formatValidationErrors(result.errors)}` };
            }
            return { ok: true, project: result.model };
        },
    };
}
