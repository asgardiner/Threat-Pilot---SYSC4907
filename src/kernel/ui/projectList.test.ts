/** @vitest-environment happy-dom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../state/store';
import { createProjectLibrary, syncLibraryWithStore } from '../services/projectLibrary';
import { createProjectManager } from '../services/projectManager';
import type { Project } from '../contracts';
import { mountProjectList, type MountProjectListOptions } from './projectList';

let root: HTMLElement;

function setup(overrides: Partial<MountProjectListOptions> = {}) {
    let n = 0;
    const library = createProjectLibrary({ storage: null, newId: () => `id-${++n}` });
    const store = createModelStore();
    const sync = syncLibraryWithStore(library, store);
    const manager = createProjectManager({ library, store, flush: sync.flush });
    const confirmDelete = vi.fn<(project: Project) => boolean>(() => true);
    const onOpened = vi.fn();
    const unmount = mountProjectList(root, { manager, confirmDelete, onOpened, ...overrides });
    return { library, store, manager, options: { confirmDelete, onOpened }, unmount };
}

const button = (scope: ParentNode, text: string) =>
    [...scope.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
const rows = () => [...root.querySelectorAll<HTMLElement>('.tp-project')];
const rowFor = (title: string) => rows().find((r) => r.querySelector('h2')?.textContent === title)!;

function fill(name: string, value: string) {
    const control = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!;
    control.value = value;
}
const submit = () => root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.append(root);
});

describe('mountProjectList', () => {
    it('shows an empty state, then creates a project with all metadata', () => {
        setup();
        expect(root.textContent).toMatch(/No projects yet/);
        expect(root.querySelector<HTMLElement>('.tp-projects-empty')!.hidden).toBe(false);

        button(root, 'New project').click();
        fill('title', 'Payments');
        fill('owner', 'Ada');
        fill('description', 'Card checkout');
        fill('reviewers', 'Bob, Cy');
        submit();

        expect(rows()).toHaveLength(1);
        const row = rowFor('Payments');
        expect(row.textContent).toContain('Owner: Ada');
        expect(row.textContent).toContain('Reviewers: Bob, Cy');
        expect(row.textContent).toContain('Card checkout');
        expect(root.querySelector('form')).toBeNull();
        expect(root.querySelector('[role="status"]')!.textContent).toBe('Created “Payments”.');
    });

    it('keeps the form open with an error when the title is blank', () => {
        const { manager } = setup();
        button(root, 'New project').click();
        fill('title', '   ');
        submit();
        expect(root.querySelector('form')).not.toBeNull();
        expect(root.querySelector('.tp-projects-form-error')!.textContent).toBe('Title is required.');
        expect(manager.list()).toEqual([]);
    });

    it('cancel closes the form without creating anything', () => {
        const { manager } = setup();
        button(root, 'New project').click();
        button(root, 'Cancel').click();
        expect(root.querySelector('form')).toBeNull();
        expect(manager.list()).toEqual([]);
    });

    it('can start with the create form open', () => {
        setup({ startCreating: true });
        expect(root.querySelector('form')).not.toBeNull();
    });

    it('edits a project: the form is prefilled and the row updates', () => {
        const { manager } = setup();
        manager.create({ title: 'Old', owner: 'Ada', description: 'd', reviewers: ['Bob'] });

        button(rowFor('Old'), 'Edit').click();
        expect(root.querySelector<HTMLInputElement>('[name="title"]')!.value).toBe('Old');
        expect(root.querySelector<HTMLInputElement>('[name="reviewers"]')!.value).toBe('Bob');

        fill('title', 'New');
        fill('owner', 'Grace');
        fill('reviewers', 'Bob, Cy, Dee');
        submit();

        expect(rows()).toHaveLength(1);
        expect(rowFor('New').textContent).toContain('Owner: Grace');
        expect(rowFor('New').textContent).toContain('Reviewers: Bob, Cy, Dee');
    });

    it('deletes only after confirmation', () => {
        const { manager, options } = setup();
        manager.create({ title: 'Keep me' });

        options.confirmDelete.mockReturnValueOnce(false);
        button(rowFor('Keep me'), 'Delete').click();
        expect(options.confirmDelete).toHaveBeenCalledWith(expect.objectContaining({ title: 'Keep me' }));
        expect(rows()).toHaveLength(1);

        button(rowFor('Keep me'), 'Delete').click();
        expect(rows()).toHaveLength(0);
        expect(manager.list()).toEqual([]);
        expect(root.querySelector('[role="status"]')!.textContent).toBe('Deleted “Keep me”.');
    });

    it('opens a project into the store and tells the caller', () => {
        const { manager, store, options } = setup();
        const p = manager.create({ title: 'Open me', owner: 'Ada' });
        button(rowFor('Open me'), 'Open').click();
        expect(store.getState().project?.id).toBe(p.id);
        expect(options.onOpened).toHaveBeenCalledWith(expect.objectContaining({ id: p.id }));
    });

    it('marks the open project, shows Back to editor only while one is open, and closes it on delete', () => {
        const onClose = vi.fn();
        const { manager, store } = setup({ onClose });
        const p = manager.create({ title: 'A' });
        expect(button(root, 'Back to editor').hidden).toBe(true);

        manager.open(p.id);
        manager.update(p.id, { owner: 'Ada' }); // re-renders via the library
        expect(rowFor('A').textContent).toContain('Currently open');
        expect(button(root, 'Back to editor').hidden).toBe(false);
        button(root, 'Back to editor').click();
        expect(onClose).toHaveBeenCalledOnce();

        button(rowFor('A'), 'Delete').click();
        expect(store.getState().project).toBeNull();
        expect(button(root, 'Back to editor').hidden).toBe(true);
    });

    it('labels row buttons with the project title for screen readers', () => {
        const { manager } = setup();
        manager.create({ title: 'Payments' });
        const labels = [...rowFor('Payments').querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
        expect(labels).toEqual(['Open Payments', 'Edit Payments', 'Delete Payments']);
    });

    it('clears the root on unmount', () => {
        const { unmount } = setup();
        unmount();
        expect(root.children.length).toBe(0);
    });
});
