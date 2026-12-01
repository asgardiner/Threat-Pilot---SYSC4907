import type { DiagramState, ElementType } from '@kernel/contracts';
import './accessible-view.css';
import { ELEMENT_LABELS } from './convert';
import {
    GROUP_KEYS,
    addBoundary,
    addElement,
    addFlow,
    buildTree,
    itemName,
    keyFor,
    removeItem,
    renameItem,
    type TreeNode,
} from './listOps';

/**
 * Non-visual equivalent of the canvas (NFR 2, WCAG 2.1 AA): the same diagram as a keyboard-
 * and screen-reader-operable tree, with actions to add, rename and delete.
 *
 * Layout of `element`:
 *   - action buttons (ordinary Tab stops),
 *   - an inline form slot (new data flow / new trust boundary / rename),
 *   - the tree: three groups (Elements, Data flows, Trust boundaries), ARIA tree pattern with a
 *     roving tabindex. One Tab stop; arrow keys move inside it,
 *   - a polite live region that announces what an action did.
 *
 * The view never owns the diagram. It reads `host.getState()` and reports every edit as a whole
 * new `DiagramState` through `host.commit`; the plug-in turns that into `onChange` for the kernel
 * and pushes it into the canvas, exactly like a canvas edit. Text is only ever set with
 * `textContent`, so element names can never inject markup.
 */

export interface AccessibleViewHost {
    getState(): DiagramState;
    commit(next: DiagramState): void;
}

export interface AccessibleView {
    readonly element: HTMLElement;
    /** Redraw from `state`. Keeps focus and selection on the same item where it still exists. */
    render(state: DiagramState): void;
}

type FormSpec = { kind: 'flow' } | { kind: 'boundary' } | { kind: 'rename'; node: TreeNode };

let instances = 0;

function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Record<string, string> = {},
    ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...children);
    return node;
}

const flatten = (nodes: ReadonlyArray<TreeNode>): TreeNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

export function createAccessibleView(host: AccessibleViewHost): AccessibleView {
    const uid = `dfd-list-${++instances}`;
    let counter = 0;
    const freshId = (part: string) => `${uid}-${part}-${++counter}`;

    let model: TreeNode[] = [];
    let selectedKey: string | null = null;
    /** The one tree item with tabindex 0 (roving tabindex). */
    let focusKey: string | null = null;
    const collapsed = new Set<string>();
    const items = new Map<string, HTMLElement>();
    let form: HTMLFormElement | null = null;
    let formOpener: HTMLElement | null = null;
    let flip = false;

    const tree = h('ul', { role: 'tree', class: 'dfd-list__tree', 'aria-label': 'Diagram structure' });
    const formSlot = h('div', { class: 'dfd-list__form-slot' });
    const status = h('div', { role: 'status', 'aria-live': 'polite', class: 'dfd-sr-only' });
    const actions = h('div', { role: 'group', 'aria-label': 'Diagram list actions', class: 'dfd-list__actions' });
    const element = h('section', { class: 'dfd-list', 'aria-label': 'Diagram contents as text' }, actions, formSlot, tree, status);

    // ── helpers ──────────────────────────────────────────────────────────────

    const nodes = () => flatten(model);
    const find = (key: string | null) => (key === null ? undefined : nodes().find((n) => n.key === key));

    function visible(list: ReadonlyArray<TreeNode> = model): TreeNode[] {
        return list.flatMap((n) => (collapsed.has(n.key) ? [n] : [n, ...visible(n.children)]));
    }

    /** Screen readers drop a repeated identical message, so alternate a trailing no-break space. */
    function announce(message: string): void {
        flip = !flip;
        status.textContent = flip ? message : `${message}\u00a0`;
    }

    // ── tree rendering ───────────────────────────────────────────────────────

    function buildItem(node: TreeNode, level: number, position: number, size: number): HTMLLIElement {
        const li = h('li', {
            role: 'treeitem',
            'data-key': node.key,
            'data-kind': node.kind,
            'aria-level': String(level),
            'aria-posinset': String(position),
            'aria-setsize': String(size),
        });
        const label = h('span', { id: freshId('label'), class: 'dfd-list__label' });
        label.textContent = node.label;
        // Name from the label only: the <li> also contains its children, which must not be read as part of the name.
        li.setAttribute('aria-labelledby', label.id);
        li.append(label);

        if (node.children.length > 0) {
            const open = !collapsed.has(node.key);
            li.setAttribute('aria-expanded', String(open));
            if (open) {
                const group = h('ul', { role: 'group' });
                node.children.forEach((child, i) => group.append(buildItem(child, level + 1, i + 1, node.children.length)));
                li.append(group);
            }
        }
        items.set(node.key, li);
        return li;
    }

    function syncRoving(): void {
        for (const [key, li] of items) {
            li.setAttribute('tabindex', key === focusKey ? '0' : '-1');
            if (li.dataset.kind !== 'group') li.setAttribute('aria-selected', String(key === selectedKey));
        }
    }

    function renderTree(state: DiagramState = host.getState()): void {
        model = buildTree(state);
        const known = new Set(nodes().map((n) => n.key));
        if (selectedKey && !known.has(selectedKey)) selectedKey = null;
        const shown = visible();
        if (!focusKey || !shown.some((n) => n.key === focusKey)) {
            focusKey = shown.find((n) => n.key === selectedKey)?.key ?? shown[0]?.key ?? null;
        }

        // Rebuilding destroys the focused <li>, so remember whether focus was in the tree and put it back.
        const hadFocus = tree.contains(document.activeElement);
        items.clear();
        tree.replaceChildren(...model.map((n, i) => buildItem(n, 1, i + 1, model.length)));
        syncRoving();
        if (hadFocus && focusKey) items.get(focusKey)?.focus();
    }

    /** Move focus to an item. Selection follows focus; a group heading has no selection. */
    function focusItem(key: string): void {
        const node = find(key);
        if (!node) return;
        focusKey = key;
        selectedKey = node.kind === 'group' ? null : key;
        syncRoving();
        items.get(key)?.focus();
    }

    function setExpanded(key: string, expanded: boolean): void {
        if (expanded) collapsed.delete(key);
        else collapsed.add(key);
        focusKey = key;
        renderTree();
    }

    function commit(next: DiagramState, message: string): void {
        host.commit(next);
        renderTree();
        announce(message);
    }

    // ── actions ──────────────────────────────────────────────────────────────

    function addElementAction(type: ElementType): void {
        const added = addElement(host.getState(), type);
        collapsed.delete(GROUP_KEYS.elements);
        focusKey = selectedKey = keyFor({ kind: 'element', id: added.id });
        commit(added.state, `Added ${added.name}.`);
    }

    function deleteNode(node: TreeNode | undefined): void {
        if (!node?.ref) {
            announce('Nothing selected to delete. Move to an item in the list first.');
            return;
        }
        // Where focus goes next: the following sibling, else the previous one, else the parent.
        const parent = find(node.parentKey);
        const siblings = parent?.children ?? [];
        const at = siblings.indexOf(node);
        const next = siblings[at + 1] ?? siblings[at - 1] ?? parent;
        focusKey = next?.key ?? null;
        selectedKey = next && next.kind !== 'group' ? next.key : null;

        const removed = removeItem(host.getState(), node.ref);
        commit(removed.state, removed.message);
    }

    // ── inline forms ─────────────────────────────────────────────────────────

    function closeForm(restoreFocus: boolean): void {
        form?.remove();
        form = null;
        const opener = formOpener;
        formOpener = null;
        if (!restoreFocus) return;
        if (opener?.isConnected) opener.focus();
        else if (focusKey) items.get(focusKey)?.focus();
    }

    function field(labelText: string, control: HTMLElement): HTMLDivElement {
        const id = freshId('field');
        control.id = id;
        return h('div', {}, h('label', { for: id }, labelText), control);
    }

    function openForm(spec: FormSpec): void {
        closeForm(false);
        formOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const state = host.getState();
        const error = h('p', { role: 'alert', class: 'dfd-list__error' });
        const submit = h('button', { type: 'submit' });
        const cancel = h('button', { type: 'button' }, 'Cancel');
        let title: string;
        let body: HTMLElement[];
        let first: HTMLElement;
        let onSubmit: () => void;

        const optionsFor = (select: HTMLSelectElement, chosen: string) => {
            for (const e of state.elements) {
                const option = h('option', { value: e.id });
                option.textContent = `${e.name} (${ELEMENT_LABELS[e.type]})`;
                option.selected = e.id === chosen;
                select.append(option);
            }
        };

        if (spec.kind === 'flow') {
            title = 'New data flow';
            submit.textContent = 'Create data flow';
            const preselected = state.elements.find((e) => keyFor({ kind: 'element', id: e.id }) === selectedKey);
            const fromId = (preselected ?? state.elements[0])!.id;
            const toId = (state.elements.find((e) => e.id !== fromId) ?? state.elements[0])!.id;
            const from = h('select');
            const to = h('select');
            optionsFor(from, fromId);
            optionsFor(to, toId);
            const name = h('input', { type: 'text', autocomplete: 'off' });
            body = [field('From', from), field('To', to), field('Name (optional)', name)];
            first = from;
            onSubmit = () => {
                const added = addFlow(host.getState(), from.value, to.value, name.value);
                if (!added) {
                    error.textContent = 'Choose two different elements.';
                    to.focus();
                    return;
                }
                const nameOf = (id: string) => state.elements.find((e) => e.id === id)?.name ?? id;
                collapsed.delete(GROUP_KEYS.flows);
                focusKey = selectedKey = keyFor({ kind: 'dataFlow', id: added.id });
                closeForm(true);
                commit(added.state, `Added data flow ${added.name} from ${nameOf(from.value)} to ${nameOf(to.value)}.`);
            };
        } else if (spec.kind === 'boundary') {
            title = 'New trust boundary';
            submit.textContent = 'Create trust boundary';
            const name = h('input', { type: 'text', autocomplete: 'off' });
            const members = h('fieldset', {}, h('legend', {}, 'Elements inside this boundary'));
            const boxes: HTMLInputElement[] = [];
            if (state.elements.length === 0) members.append(h('p', {}, 'No elements yet. The boundary will start empty.'));
            for (const e of state.elements) {
                const box = h('input', { type: 'checkbox', value: e.id });
                box.checked = keyFor({ kind: 'element', id: e.id }) === selectedKey;
                boxes.push(box);
                members.append(h('label', { class: 'dfd-list__check' }, box, h('span', {}, e.name)));
            }
            body = [field('Name (optional)', name), members];
            first = name;
            onSubmit = () => {
                const added = addBoundary(
                    host.getState(),
                    name.value,
                    boxes.filter((b) => b.checked).map((b) => b.value),
                );
                collapsed.delete(GROUP_KEYS.boundaries);
                focusKey = selectedKey = keyFor({ kind: 'trustBoundary', id: added.id });
                closeForm(true);
                commit(added.state, `Added trust boundary ${added.name}.`);
            };
        } else {
            const { ref } = spec.node;
            title = 'Rename';
            submit.textContent = 'Rename';
            const name = h('input', { type: 'text', autocomplete: 'off' });
            // Edit the bare name, not the descriptive label ("API (Process)").
            name.value = ref ? itemName(state, ref) : '';
            body = [field('Name', name)];
            first = name;
            onSubmit = () => {
                const next = ref ? renameItem(host.getState(), ref, name.value) : null;
                if (!next) {
                    error.textContent = 'Enter a name.';
                    name.focus();
                    return;
                }
                closeForm(true);
                commit(next, `Renamed to ${name.value.trim()}.`);
            };
        }

        form = h('form', { class: 'dfd-list__form', 'aria-label': title }, h('h2', {}, title), ...body, error, h('div', { class: 'dfd-list__buttons' }, submit, cancel));
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            onSubmit();
        });
        cancel.addEventListener('click', () => closeForm(true));
        form.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            closeForm(true);
        });
        formSlot.replaceChildren(form);
        first.focus();
    }

    function startFlow(): void {
        if (host.getState().elements.length < 2) {
            announce('A data flow needs two elements. Add another element first.');
            return;
        }
        openForm({ kind: 'flow' });
    }

    function startRename(node: TreeNode | undefined): void {
        if (!node?.ref || node.ref.kind === 'member') {
            announce('Select an element, data flow or trust boundary to rename.');
            return;
        }
        openForm({ kind: 'rename', node });
    }

    // ── wiring ───────────────────────────────────────────────────────────────

    const buttons: ReadonlyArray<[string, () => void]> = [
        ['Add process', () => addElementAction('process')],
        ['Add data store', () => addElementAction('dataStore')],
        ['Add external entity', () => addElementAction('externalEntity')],
        ['Add data flow', startFlow],
        ['Add trust boundary', () => openForm({ kind: 'boundary' })],
        ['Rename selected', () => startRename(find(selectedKey))],
        ['Delete selected', () => deleteNode(find(selectedKey))],
    ];
    for (const [label, run] of buttons) {
        const button = h('button', { type: 'button' }, label);
        button.addEventListener('click', run);
        actions.append(button);
    }

    const itemOf = (event: Event): TreeNode | undefined => {
        const li = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="treeitem"]') : null;
        return find(li?.dataset.key ?? null);
    };

    tree.addEventListener('click', (event) => {
        const node = itemOf(event);
        if (!node) return;
        focusItem(node.key);
        if (node.children.length > 0 && node.kind === 'group') setExpanded(node.key, collapsed.has(node.key));
    });

    tree.addEventListener('keydown', (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const node = itemOf(event);
        if (!node) return;
        const shown = visible();
        const at = shown.indexOf(node);
        const hasChildren = node.children.length > 0;

        switch (event.key) {
            case 'ArrowDown':
                focusItem(shown[Math.min(at + 1, shown.length - 1)]!.key);
                break;
            case 'ArrowUp':
                focusItem(shown[Math.max(at - 1, 0)]!.key);
                break;
            case 'Home':
                focusItem(shown[0]!.key);
                break;
            case 'End':
                focusItem(shown[shown.length - 1]!.key);
                break;
            case 'ArrowRight':
                if (hasChildren && collapsed.has(node.key)) setExpanded(node.key, true);
                else if (hasChildren) focusItem(node.children[0]!.key);
                break;
            case 'ArrowLeft':
                if (hasChildren && !collapsed.has(node.key)) setExpanded(node.key, false);
                else if (node.parentKey) focusItem(node.parentKey);
                break;
            case 'Enter':
            case ' ':
                if (node.kind === 'group' && hasChildren) setExpanded(node.key, collapsed.has(node.key));
                else focusItem(node.key);
                break;
            case 'Delete':
            case 'Backspace':
                deleteNode(node);
                break;
            case 'F2':
                startRename(node);
                break;
            default:
                return; // Tab, letters, ...: not ours.
        }
        // React Flow deletes its own selected nodes on Backspace/Delete from a listener on `document`.
        // Without this, deleting here would also delete whatever is still selected on the hidden canvas.
        event.preventDefault();
        event.stopPropagation();
    });

    renderTree(host.getState());

    return {
        element,
        render: (state) => renderTree(state),
    };
}
