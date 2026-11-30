import type { DiagramState, ElementType, Id } from '@kernel/contracts';
import { createBoundary, setMember } from './boundaries';
import { ELEMENT_LABELS, FLOW_LABEL, newId, nextName } from './convert';

/**
 * Pure model for the accessible list view (D3): the tree the view shows, and the edits it can
 * make. No DOM, no React: unit-testable in plain Node.
 *
 * Every edit returns a whole new `DiagramState` that keeps the diagram consistent (no flow
 * without both ends, no boundary member that does not exist), because the kernel rejects a
 * malformed state outright (see `assertConsistent` in diagramBinding.ts).
 */

/** What a tree item stands for. A `member` is an element listed under a trust boundary. */
export type ItemRef =
    | { kind: 'element'; id: Id }
    | { kind: 'dataFlow'; id: Id }
    | { kind: 'trustBoundary'; id: Id }
    | { kind: 'member'; id: Id; boundaryId: Id };

export type NodeKind = 'group' | ItemRef['kind'];

export interface TreeNode {
    /** Stable across re-renders, so focus and selection survive a refresh. */
    key: string;
    kind: NodeKind;
    /** Visible text; also the accessible name. */
    label: string;
    /** Undefined for the three group headings. */
    ref?: ItemRef;
    parentKey: string | null;
    children: TreeNode[];
}

export const GROUP_KEYS = {
    elements: 'group:elements',
    flows: 'group:flows',
    boundaries: 'group:boundaries',
} as const;

export function keyFor(ref: ItemRef): string {
    switch (ref.kind) {
        case 'element':
            return `element:${ref.id}`;
        case 'dataFlow':
            return `flow:${ref.id}`;
        case 'trustBoundary':
            return `boundary:${ref.id}`;
        case 'member':
            return `member:${ref.boundaryId}:${ref.id}`;
    }
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

// ── the tree ─────────────────────────────────────────────────────────────────

export function buildTree(state: DiagramState): TreeNode[] {
    const names = new Map(state.elements.map((e) => [e.id, e.name]));
    const nameOf = (id: Id) => names.get(id) ?? id;

    const leaf = (ref: ItemRef, label: string, parentKey: string, children: TreeNode[] = []): TreeNode => ({
        key: keyFor(ref),
        kind: ref.kind,
        label,
        ref,
        parentKey,
        children,
    });

    const elements = state.elements.map((e) =>
        leaf({ kind: 'element', id: e.id }, `${e.name} (${ELEMENT_LABELS[e.type]})`, GROUP_KEYS.elements),
    );

    const flows = state.dataFlows.map((f) => {
        const extras = [f.protocol, f.dataClassification].filter(Boolean).join(', ');
        return leaf(
            { kind: 'dataFlow', id: f.id },
            `${f.name}: ${nameOf(f.sourceId)} to ${nameOf(f.targetId)}${extras ? ` (${extras})` : ''}`,
            GROUP_KEYS.flows,
        );
    });

    const boundaries = state.trustBoundaries.map((b) => {
        const ref: ItemRef = { kind: 'trustBoundary', id: b.id };
        const members = b.elementIds.map((id) =>
            leaf({ kind: 'member', id, boundaryId: b.id }, nameOf(id), keyFor(ref)),
        );
        return leaf(ref, `${b.name} (${plural(members.length, 'element')})`, GROUP_KEYS.boundaries, members);
    });

    const group = (key: string, title: string, children: TreeNode[]): TreeNode => ({
        key,
        kind: 'group',
        label: `${title} (${children.length})`,
        parentKey: null,
        children,
    });

    return [
        group(GROUP_KEYS.elements, 'Elements', elements),
        group(GROUP_KEYS.flows, 'Data flows', flows),
        group(GROUP_KEYS.boundaries, 'Trust boundaries', boundaries),
    ];
}

// ── edits ────────────────────────────────────────────────────────────────────

export interface Added {
    state: DiagramState;
    id: Id;
    name: string;
}

/** Where the n-th element goes: a grid of four columns, so list-made elements never stack. */
export function nextPosition(count: number): { x: number; y: number } {
    return { x: 80 + (count % 4) * 200, y: 80 + Math.floor(count / 4) * 160 };
}

export function addElement(state: DiagramState, type: ElementType, id: Id = newId('el')): Added {
    const name = nextName(
        ELEMENT_LABELS[type],
        state.elements.map((e) => e.name),
    );
    const element = { id, type, name, position: nextPosition(state.elements.length), properties: {} };
    return { state: { ...state, elements: [...state.elements, element] }, id, name };
}

/** `null` when the ends are missing or the same element (self-loops are not allowed on the canvas either). */
export function addFlow(
    state: DiagramState,
    sourceId: Id,
    targetId: Id,
    requestedName = '',
    id: Id = newId('flow'),
): Added | null {
    const has = (x: Id) => state.elements.some((e) => e.id === x);
    if (sourceId === targetId || !has(sourceId) || !has(targetId)) return null;
    const name =
        requestedName.trim() ||
        nextName(
            FLOW_LABEL,
            state.dataFlows.map((f) => f.name),
        );
    const flow = { id, name, sourceId, targetId, properties: {} };
    return { state: { ...state, dataFlows: [...state.dataFlows, flow] }, id, name };
}

export function addBoundary(state: DiagramState, requestedName: string, memberIds: ReadonlyArray<Id>, id: Id = newId('tb')): Added {
    const existing = new Set(state.elements.map((e) => e.id));
    const members = [...new Set(memberIds)].filter((m) => existing.has(m));
    const made = createBoundary(
        id,
        state.trustBoundaries.map((b) => b.name),
        members,
    );
    const boundary = { ...made, name: requestedName.trim() || made.name };
    return { state: { ...state, trustBoundaries: [...state.trustBoundaries, boundary] }, id, name: boundary.name };
}

export function itemName(state: DiagramState, ref: ItemRef): string {
    const pool = ref.kind === 'element' || ref.kind === 'member' ? state.elements : ref.kind === 'dataFlow' ? state.dataFlows : state.trustBoundaries;
    return pool.find((i) => i.id === ref.id)?.name ?? ref.id;
}

/** Deleting an element also deletes its flows and drops it from boundaries, as the store does. */
export function removeItem(state: DiagramState, ref: ItemRef): { state: DiagramState; message: string } {
    const name = itemName(state, ref);
    switch (ref.kind) {
        case 'element': {
            const flows = state.dataFlows.filter((f) => f.sourceId !== ref.id && f.targetId !== ref.id);
            const lost = state.dataFlows.length - flows.length;
            return {
                state: {
                    elements: state.elements.filter((e) => e.id !== ref.id),
                    dataFlows: flows,
                    trustBoundaries: state.trustBoundaries.map((b) => setMember(b, ref.id, false)),
                },
                message: `Deleted ${name}.${lost > 0 ? ` Also deleted ${plural(lost, 'data flow')}.` : ''}`,
            };
        }
        case 'dataFlow':
            return {
                state: { ...state, dataFlows: state.dataFlows.filter((f) => f.id !== ref.id) },
                message: `Deleted data flow ${name}.`,
            };
        case 'trustBoundary':
            return {
                state: { ...state, trustBoundaries: state.trustBoundaries.filter((b) => b.id !== ref.id) },
                message: `Deleted trust boundary ${name}.`,
            };
        case 'member': {
            const boundary = itemName(state, { kind: 'trustBoundary', id: ref.boundaryId });
            return {
                state: {
                    ...state,
                    trustBoundaries: state.trustBoundaries.map((b) => (b.id === ref.boundaryId ? setMember(b, ref.id, false) : b)),
                },
                message: `Removed ${name} from ${boundary}.`,
            };
        }
    }
}

/** `null` for a blank name or an item that cannot be renamed (a boundary member is just a reference). */
export function renameItem(state: DiagramState, ref: ItemRef, requestedName: string): DiagramState | null {
    const name = requestedName.trim();
    if (name === '' || ref.kind === 'member') return null;
    const rename = <T extends { id: Id; name: string }>(items: T[]): T[] =>
        items.map((i) => (i.id === ref.id ? { ...i, name } : i));
    if (ref.kind === 'element') return { ...state, elements: rename(state.elements) };
    if (ref.kind === 'dataFlow') return { ...state, dataFlows: rename(state.dataFlows) };
    return { ...state, trustBoundaries: rename(state.trustBoundaries) };
}
