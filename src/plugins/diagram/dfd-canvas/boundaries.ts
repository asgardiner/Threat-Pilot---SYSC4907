import type { Node } from '@xyflow/react';
import type { ElementType, Id, TrustBoundary } from '@kernel/contracts';
import type { DfdNode } from './convert';

/**
 * Trust boundaries on the canvas.
 *
 * The model stores only `{ id, name, elementIds }`, so a boundary has no position or size of its
 * own. Its box is *derived*: the bounding rectangle of its member elements plus some padding.
 * Dragging a member therefore resizes the box, and membership (what the JSON records and what
 * methodology rules read) is the only thing the user ever edits.
 *
 * Pure functions, no React: unit-testable in plain Node.
 */

export const BOUNDARY_PADDING = 24;
/** Extra room above the members for the boundary's name. */
export const BOUNDARY_LABEL_SPACE = 28;
export const BOUNDARY_LABEL = 'Trust boundary';
export const BOUNDARY_NODE_PREFIX = 'trust-boundary:';

export type BoundaryData = { boundaryId: Id; name: string; selected: boolean };
/** React Flow node that draws a boundary box. Never written back to the model. */
export type BoundaryNode = Node<BoundaryData, 'trustBoundary'>;

export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Fallback sizes (match the CSS minimums) for nodes React Flow has not measured yet, e.g. in jsdom. */
const DEFAULT_SIZE: Record<ElementType, { width: number; height: number }> = {
    process: { width: 120, height: 100 },
    dataStore: { width: 120, height: 70 },
    externalEntity: { width: 120, height: 70 },
};

export function nodeRect(node: DfdNode): Rect {
    const fallback = DEFAULT_SIZE[node.type ?? 'process'];
    return {
        x: node.position.x,
        y: node.position.y,
        width: node.measured?.width ?? node.width ?? fallback.width,
        height: node.measured?.height ?? node.height ?? fallback.height,
    };
}

/** Smallest box containing every rect, padded; `null` when there is nothing to enclose. */
export function enclosingRect(rects: ReadonlyArray<Rect>): Rect | null {
    if (rects.length === 0) return null;
    const left = Math.min(...rects.map((r) => r.x));
    const top = Math.min(...rects.map((r) => r.y));
    const right = Math.max(...rects.map((r) => r.x + r.width));
    const bottom = Math.max(...rects.map((r) => r.y + r.height));
    return {
        x: left - BOUNDARY_PADDING,
        y: top - BOUNDARY_PADDING - BOUNDARY_LABEL_SPACE,
        width: right - left + BOUNDARY_PADDING * 2,
        height: bottom - top + BOUNDARY_PADDING * 2 + BOUNDARY_LABEL_SPACE,
    };
}

/**
 * The boxes to draw. A boundary with no (remaining) members has no box; it is still listed in
 * the properties panel so it can be selected, filled or deleted.
 */
export function toBoundaryNodes(
    boundaries: ReadonlyArray<TrustBoundary>,
    nodes: ReadonlyArray<DfdNode>,
    selectedId: Id | null,
): BoundaryNode[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const result: BoundaryNode[] = [];
    for (const boundary of boundaries) {
        const members = boundary.elementIds.flatMap((id) => {
            const node = byId.get(id);
            return node ? [node] : [];
        });
        const box = enclosingRect(members.map(nodeRect));
        if (!box) continue;
        result.push({
            id: `${BOUNDARY_NODE_PREFIX}${boundary.id}`,
            type: 'trustBoundary',
            position: { x: box.x, y: box.y },
            width: box.width,
            height: box.height,
            zIndex: -1,
            // Boxes are decoration: only the label (a button) is interactive, so a box never
            // steals clicks, drags or the delete key from the elements inside it.
            draggable: false,
            selectable: false,
            connectable: false,
            deletable: false,
            focusable: false,
            data: { boundaryId: boundary.id, name: boundary.name, selected: boundary.id === selectedId },
        });
    }
    return result;
}

// ── membership ───────────────────────────────────────────────────────────────

/** `boundary` with `elementId` added or removed. Idempotent; keeps order and never duplicates. */
export function setMember(boundary: TrustBoundary, elementId: Id, member: boolean): TrustBoundary {
    const has = boundary.elementIds.includes(elementId);
    if (member === has) return boundary;
    return {
        ...boundary,
        elementIds: member ? [...boundary.elementIds, elementId] : boundary.elementIds.filter((id) => id !== elementId),
    };
}

/** Ids of the boundaries that contain the element. */
export function boundariesContaining(elementId: Id, boundaries: ReadonlyArray<TrustBoundary>): Id[] {
    return boundaries.filter((b) => b.elementIds.includes(elementId)).map((b) => b.id);
}

export function createBoundary(id: Id, existingNames: Iterable<string>, memberIds: ReadonlyArray<Id>): TrustBoundary {
    const used = new Set(existingNames);
    let n = 1;
    while (used.has(`${BOUNDARY_LABEL} ${n}`)) n += 1;
    return { id, name: `${BOUNDARY_LABEL} ${n}`, elementIds: [...memberIds] };
}
