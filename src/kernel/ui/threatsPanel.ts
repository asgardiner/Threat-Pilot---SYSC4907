import type { StoreApi } from 'zustand/vanilla';
import type {
    Id,
    MitigationStatus,
    Priority,
    Project,
    Threat,
    ThreatTargetRef,
} from '../contracts';
import {
    addCustomThreat,
    editThreat,
    isThreatOrphaned,
    mitigateThreat,
    prioritizeThreat,
} from '../threat-manager';
import type { ModelStore } from '../state/store';
import type { SelectionBus } from './selection';
import './threatsPanel.css';

const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'critical'];
const STATUSES: MitigationStatus[] = ['open', 'in-progress', 'mitigated', 'accepted'];

export interface MountThreatsPanelOptions {
    store: StoreApi<ModelStore>;
    selection?: SelectionBus;
    onRefresh?: () => void | Promise<void>;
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

function targetLabel(project: Project, target: ThreatTargetRef): string {
    if (target.kind === 'element') {
        const item = project.elements.find((e) => e.id === target.id);
        return item ? `${item.name} (element)` : `Missing element (${target.id})`;
    }
    if (target.kind === 'dataFlow') {
        const item = project.dataFlows.find((f) => f.id === target.id);
        return item ? `${item.name} (flow)` : `Missing flow (${target.id})`;
    }
    const item = project.trustBoundaries.find((b) => b.id === target.id);
    return item ? `${item.name} (boundary)` : `Missing boundary (${target.id})`;
}

function groupThreats(project: Project): Array<{ key: string; label: string; byCategory: Map<string, Threat[]> }> {
    const groups = new Map<string, { label: string; byCategory: Map<string, Threat[]> }>();

    for (const threat of project.threats) {
        const key = `${threat.target.kind}:${threat.target.id}`;
        let group = groups.get(key);
        if (!group) {
            group = { label: targetLabel(project, threat.target), byCategory: new Map() };
            groups.set(key, group);
        }
        const list = group.byCategory.get(threat.category) ?? [];
        list.push(threat);
        group.byCategory.set(threat.category, list);
    }

    return [...groups.entries()]
        .map(([key, value]) => ({ key, label: value.label, byCategory: value.byCategory }))
        .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Threats panel: grouped list, origin/modified badges, add/edit, refresh, canvas highlight (issue #23).
 */
export function mountThreatsPanel(
    container: HTMLElement,
    storeOrOptions: StoreApi<ModelStore> | MountThreatsPanelOptions,
): () => void {
    const options: MountThreatsPanelOptions =
        'getState' in storeOrOptions ? { store: storeOrOptions } : storeOrOptions;
    const { store, selection, onRefresh } = options;

    let selectedId: Id | null = null;
    let editingId: Id | null = null;
    let showAdd = false;

    const root = el('div', { className: 'tp-threats-panel' });
    const header = el('div', { className: 'tp-threats-header' });
    const title = el('h2', { textContent: 'Threats' });
    const refreshBtn = el('button', { type: 'button', textContent: 'Refresh suggestions' });
    const addBtn = el('button', { type: 'button', textContent: 'Add threat' });
    header.append(title, refreshBtn, addBtn);

    const body = el('div', { className: 'tp-threats-body' });
    root.append(header, body);
    container.replaceChildren(root);

    refreshBtn.addEventListener('click', () => {
        void onRefresh?.();
    });
    addBtn.addEventListener('click', () => {
        showAdd = !showAdd;
        editingId = null;
        render();
    });

    const field = (labelText: string, control: HTMLElement) => {
        const label = el('label', {}, [labelText]);
        label.append(control);
        return label;
    };

    const textInput = (value: string) => {
        const input = el('input', { type: 'text' }) as HTMLInputElement;
        input.value = value;
        return input;
    };

    const textArea = (value: string) => {
        const area = el('textarea') as HTMLTextAreaElement;
        area.value = value;
        return area;
    };

    const select = (values: string[], current: string) => {
        const node = el('select') as HTMLSelectElement;
        for (const value of values) {
            const opt = el('option', { value, textContent: value });
            if (value === current) opt.selected = true;
            node.append(opt);
        }
        return node;
    };

    const applyThreats = (next: Threat[]) => {
        store.getState().replaceThreats(next);
    };

    const renderEditor = (threat: Threat, project: Project): HTMLElement => {
        const titleIn = textInput(threat.title);
        const descIn = textArea(threat.description);
        const categoryIn = textInput(threat.category);
        const priorityIn = select(PRIORITIES, threat.priority);
        const statusIn = select(STATUSES, threat.status);
        const mitigationIn = textArea(threat.mitigation ?? '');

        const save = el('button', { type: 'button', textContent: 'Save' });
        const cancel = el('button', { type: 'button', textContent: 'Cancel' });
        const actions = el('div', { className: 'tp-threat-editor-actions' }, [save, cancel]);

        save.addEventListener('click', (event) => {
            event.stopPropagation();
            editingId = null;
            let next = editThreat(project.threats, threat.id, {
                title: titleIn.value.trim() || threat.title,
                description: descIn.value.trim(),
                category: categoryIn.value.trim() || threat.category,
            });
            next = prioritizeThreat(next, threat.id, priorityIn.value as Priority);
            next = mitigateThreat(
                next,
                threat.id,
                mitigationIn.value.trim(),
                statusIn.value as MitigationStatus,
            );
            applyThreats(next);
        });
        cancel.addEventListener('click', (event) => {
            event.stopPropagation();
            editingId = null;
            render();
        });

        return el('div', { className: 'tp-threat-editor' }, [
            field('Title', titleIn),
            field('Description', descIn),
            field('Category', categoryIn),
            field('Priority', priorityIn),
            field('Status', statusIn),
            field('Mitigation', mitigationIn),
            actions,
        ]);
    };

    const renderAddForm = (project: Project): HTMLElement => {
        const targets = [
            ...project.elements.map((e) => ({ kind: 'element' as const, id: e.id, label: `${e.name} (element)` })),
            ...project.dataFlows.map((f) => ({ kind: 'dataFlow' as const, id: f.id, label: `${f.name} (flow)` })),
            ...project.trustBoundaries.map((b) => ({
                kind: 'trustBoundary' as const,
                id: b.id,
                label: `${b.name} (boundary)`,
            })),
        ];

        const targetSelect = el('select') as HTMLSelectElement;
        for (const t of targets) {
            targetSelect.append(el('option', { value: `${t.kind}:${t.id}`, textContent: t.label }));
        }
        const titleIn = textInput('');
        const descIn = textArea('');
        const categoryIn = textInput('Spoofing');
        const priorityIn = select(PRIORITIES, 'medium');
        const mitigationIn = textArea('');

        const save = el('button', { type: 'button', textContent: 'Create' });
        const cancel = el('button', { type: 'button', textContent: 'Cancel' });
        save.disabled = targets.length === 0;

        save.addEventListener('click', () => {
            const raw = targetSelect.value;
            const sep = raw.indexOf(':');
            if (sep < 0) return;
            const kind = raw.slice(0, sep) as ThreatTargetRef['kind'];
            const id = raw.slice(sep + 1);
            if (!id) return;
            showAdd = false;
            const methodologyId = project.methodologyIds[0] ?? 'stride';
            const next = addCustomThreat(project.threats, {
                targetId: id,
                targetKind: kind,
                methodologyId,
                title: titleIn.value.trim() || 'Untitled threat',
                description: descIn.value.trim(),
                category: categoryIn.value.trim() || 'Uncategorized',
                priority: priorityIn.value as Priority,
                mitigation: mitigationIn.value.trim() || undefined,
            });
            applyThreats(next);
        });
        cancel.addEventListener('click', () => {
            showAdd = false;
            render();
        });

        return el('div', { className: 'tp-threat-add' }, [
            el('h3', { textContent: 'Add threat' }),
            field('Target', targetSelect),
            field('Title', titleIn),
            field('Description', descIn),
            field('Category', categoryIn),
            field('Priority', priorityIn),
            field('Mitigation', mitigationIn),
            el('div', { className: 'tp-threat-editor-actions' }, [save, cancel]),
        ]);
    };

    const renderRow = (threat: Threat, project: Project): HTMLLIElement => {
        const orphan = isThreatOrphaned(threat, project);
        const row = el('li', {
            className: 'tp-threat-row',
            role: 'option',
            tabindex: '0',
            'aria-selected': String(threat.id === selectedId),
            'data-threat-id': threat.id,
        });

        const titleEl = el('div', { className: 'tp-threat-title', textContent: threat.title });
        const meta = el('div', { className: 'tp-threat-meta' });
        meta.append(
            el('span', {
                className: `tp-badge tp-badge--${threat.origin}`,
                textContent: threat.origin,
            }),
        );
        if (threat.modified) {
            meta.append(el('span', { className: 'tp-badge tp-badge--modified', textContent: 'edited' }));
        }
        if (orphan) {
            meta.append(el('span', { className: 'tp-badge tp-badge--orphan', textContent: 'orphan' }));
        }
        meta.append(document.createTextNode(threat.priority));

        const editBtn = el('button', { type: 'button', textContent: 'Edit' });
        editBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            editingId = threat.id;
            selectedId = threat.id;
            showAdd = false;
            selection?.set(threat.target);
            render();
        });

        row.append(titleEl, editBtn, meta);

        if (editingId === threat.id) {
            row.append(renderEditor(threat, project));
        }

        const activate = () => {
            selectedId = threat.id;
            selection?.set(threat.target);
            render();
        };
        row.addEventListener('click', activate);
        row.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                activate();
            }
        });

        return row;
    };

    const render = () => {
        const project = store.getState().project;
        body.replaceChildren();

        if (!project) {
            body.append(el('p', { className: 'tp-slot-empty', textContent: 'No project is open.' }));
            addBtn.disabled = true;
            refreshBtn.disabled = true;
            return;
        }

        addBtn.disabled = false;
        refreshBtn.disabled = !onRefresh;

        if (project.threats.length === 0 && !showAdd) {
            body.append(
                el('p', {
                    className: 'tp-slot-empty',
                    textContent: 'No threats yet. Use Refresh suggestions or Add threat.',
                }),
            );
        } else {
            const list = el('div', { role: 'listbox', 'aria-label': 'Threats' });
            for (const group of groupThreats(project)) {
                const details = el('details', { className: 'tp-threats-group' });
                details.open = true;
                details.append(el('summary', { textContent: group.label }));
                for (const [category, threats] of [...group.byCategory.entries()].sort((a, b) =>
                    a[0].localeCompare(b[0]),
                )) {
                    details.append(el('div', { className: 'tp-threats-category', textContent: category }));
                    const ul = el('ul', { className: 'tp-threat-list' });
                    for (const threat of threats) ul.append(renderRow(threat, project));
                    details.append(ul);
                }
                list.append(details);
            }
            body.append(list);
        }

        if (showAdd) body.append(renderAddForm(project));
    };

    render();
    const unsubscribe = store.subscribe(render);

    return () => {
        unsubscribe();
        container.replaceChildren();
    };
}
