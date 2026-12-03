import type { Id, Project } from '../contracts';
import { formatReviewers, parseReviewers } from '../model/metadata';
import type { ProjectManager } from '../services/projectManager';
import './projectList.css';

export interface MountProjectListOptions {
    manager: ProjectManager;
    /** Asked before a project is deleted. Return true to go ahead. */
    confirmDelete(project: Project): boolean;
    /** A project was opened into the editor; the caller switches screens. */
    onOpened(project: Project): void;
    /** Shown as "Back to editor" while a project is open. */
    onClose?(): void;
    /** Optional "Load sample" button for an empty list. */
    onLoadSample?(): void;
    /** Status / error line (see `createNotice`), shown under the header. */
    notice?: HTMLElement;
    /** Start with the create form already open. */
    startCreating?: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Record<string, string> = {},
    children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (key === 'className') node.className = value;
        else if (key === 'textContent') node.textContent = value;
        else node.setAttribute(key, value);
    }
    for (const child of children) {
        node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * K3: project list screen (FR 1). Create, edit (title, owner, description, reviewers),
 * delete with confirmation, and open. Returns an unmount function.
 */
export function mountProjectList(root: HTMLElement, options: MountProjectListOptions): () => void {
    const { manager } = options;

    // ── static layout ───────────────────────────────────────────────────────
    const heading = el('h1', { className: 'tp-projects-title', tabindex: '-1', textContent: 'Projects' });
    const newButton = el('button', { type: 'button', className: 'tp-projects-new', textContent: 'New project' });
    const backButton = el('button', { type: 'button', className: 'tp-projects-back', textContent: 'Back to editor' });
    backButton.addEventListener('click', () => options.onClose?.());
    const sampleButton = el('button', { type: 'button', textContent: 'Load sample' });
    sampleButton.addEventListener('click', () => options.onLoadSample?.());

    const actions = el('div', { className: 'tp-projects-actions' }, [newButton]);
    if (options.onClose) actions.append(backButton);
    if (options.onLoadSample) actions.append(sampleButton);
    const header = el('header', { className: 'tp-projects-header' }, [heading, actions]);

    // Persistent live regions (see notice.ts for why they are not swapped).
    const status = el('p', { className: 'tp-projects-status', role: 'status' });
    const problem = el('p', { className: 'tp-projects-error', role: 'alert' });

    const formHost = el('section', { className: 'tp-projects-form-host' });
    const list = el('ul', { className: 'tp-projects-list', 'aria-label': 'Project list' });
    const empty = el('p', {
        className: 'tp-projects-empty',
        textContent: 'No projects yet. Choose New project to create one.',
    });

    const inner = el('div', { className: 'tp-projects-inner' }, [header]);
    if (options.notice) inner.append(options.notice);
    inner.append(status, problem, formHost, list, empty);
    const screen = el('div', { className: 'tp-projects', role: 'main', 'aria-label': 'Projects' }, [inner]);
    root.replaceChildren(screen);

    const say = (message: string) => {
        problem.textContent = '';
        status.textContent = message;
    };
    const fail = (message: string) => {
        status.textContent = '';
        problem.textContent = message;
    };

    // ── create / edit form ──────────────────────────────────────────────────
    const closeForm = () => {
        formHost.replaceChildren();
    };

    const openForm = (editing: Project | null) => {
        const field = (id: string, label: string, control: HTMLElement, hint?: string) => {
            control.id = `tp-project-${id}`;
            const wrap = el('div', { className: 'tp-projects-field' }, [
                el('label', { for: control.id, textContent: label }),
                control,
            ]);
            if (hint) {
                const hintId = `tp-project-${id}-hint`;
                wrap.append(el('small', { id: hintId, textContent: hint }));
                control.setAttribute('aria-describedby', hintId);
            }
            return wrap;
        };

        const title = el('input', { type: 'text', name: 'title', required: '', autocomplete: 'off' });
        title.value = editing?.title ?? '';
        const owner = el('input', { type: 'text', name: 'owner', autocomplete: 'off' });
        owner.value = editing?.owner ?? '';
        const description = el('textarea', { name: 'description', rows: '3' });
        description.value = editing?.description ?? '';
        const reviewers = el('input', { type: 'text', name: 'reviewers', autocomplete: 'off' });
        reviewers.value = formatReviewers(editing?.reviewers ?? []);

        const formError = el('p', { className: 'tp-projects-form-error', role: 'alert' });
        const submit = el('button', {
            type: 'submit',
            textContent: editing ? 'Save changes' : 'Create project',
        });
        const cancel = el('button', { type: 'button', textContent: 'Cancel' });

        const form = el(
            'form',
            { className: 'tp-projects-form', novalidate: '', 'aria-labelledby': 'tp-project-form-title' },
            [
                el('h2', {
                    id: 'tp-project-form-title',
                    textContent: editing ? `Edit “${editing.title}”` : 'New project',
                }),
                field('title', 'Title (required)', title),
                field('owner', 'Owner', owner),
                field('description', 'Description', description),
                field('reviewers', 'Reviewers', reviewers, 'Separate names with commas.'),
                formError,
                el('div', { className: 'tp-projects-form-buttons' }, [submit, cancel]),
            ],
        );

        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const metadata = {
                title: title.value,
                owner: owner.value,
                description: description.value,
                reviewers: parseReviewers(reviewers.value),
            };
            try {
                const saved = editing ? manager.update(editing.id, metadata) : manager.create(metadata);
                closeForm();
                say(editing ? `Saved changes to “${saved.title}”.` : `Created “${saved.title}”.`);
                newButton.focus();
            } catch (err) {
                formError.textContent = messageOf(err);
                title.focus();
            }
        });
        cancel.addEventListener('click', () => {
            closeForm();
            newButton.focus();
        });

        formHost.replaceChildren(form);
        title.focus();
    };

    newButton.addEventListener('click', () => openForm(null));

    // ── list ────────────────────────────────────────────────────────────────
    const row = (project: Project, isOpen: boolean): HTMLElement => {
        const act = (label: string, onClick: () => void, className = '') => {
            const button = el('button', {
                type: 'button',
                className,
                'aria-label': `${label} ${project.title}`,
                textContent: label,
            });
            button.addEventListener('click', onClick);
            return button;
        };

        const details: HTMLElement[] = [
            el('h2', { className: 'tp-project-title', textContent: project.title }),
        ];
        if (isOpen) details.push(el('span', { className: 'tp-project-badge', textContent: 'Currently open' }));

        const meta = el('p', { className: 'tp-project-meta' });
        meta.append(
            `Owner: ${project.owner || 'not set'} · Reviewers: ${formatReviewers(project.reviewers) || 'none'} · Updated `,
            el('time', { datetime: project.updatedAt, textContent: new Date(project.updatedAt).toLocaleString() }),
        );

        const body = el('div', { className: 'tp-project-body' }, [
            el('div', { className: 'tp-project-heading' }, details),
            meta,
        ]);
        if (project.description) {
            body.append(el('p', { className: 'tp-project-description', textContent: project.description }));
        }

        const buttons = el('div', { className: 'tp-project-actions' }, [
            act('Open', () => openProject(project.id)),
            act('Edit', () => openForm(project)),
            act('Delete', () => deleteProject(project), 'tp-project-delete'),
        ]);
        return el('li', { className: 'tp-project', 'data-project-id': project.id }, [body, buttons]);
    };

    const render = () => {
        const projects = manager.list();
        const openId = manager.openId;
        list.replaceChildren(...projects.map((p) => row(p, p.id === openId)));
        empty.hidden = projects.length > 0;
        backButton.hidden = openId === null;
    };

    function openProject(id: Id): void {
        const result = manager.open(id);
        if (!result.ok) {
            fail(result.error);
            return;
        }
        options.onOpened(result.project);
    }

    function deleteProject(project: Project): void {
        if (!options.confirmDelete(project)) return;
        manager.remove(project.id);
        say(`Deleted “${project.title}”.`);
        heading.focus();
    }

    const unsubscribe = manager.subscribe(render);
    render();
    if (options.startCreating) openForm(null);

    return () => {
        unsubscribe();
        root.replaceChildren();
    };
}
