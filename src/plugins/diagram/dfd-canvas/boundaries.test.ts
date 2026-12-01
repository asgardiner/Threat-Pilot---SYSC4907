import { describe, expect, it } from 'vitest';
import type { TrustBoundary } from '@kernel/contracts';
import { ELEMENT_ATTRIBUTES, isChecked, withAttribute } from './attributes';
import {
    BOUNDARY_LABEL_SPACE,
    BOUNDARY_PADDING,
    boundariesContaining,
    createBoundary,
    enclosingRect,
    setMember,
    toBoundaryNodes,
} from './boundaries';
import type { DfdNode } from './convert';

const node = (id: string, x: number, y: number, extra: Partial<DfdNode> = {}): DfdNode => ({
    id,
    type: 'dataStore',
    position: { x, y },
    data: { name: id, properties: {} },
    ...extra,
});

describe('enclosingRect', () => {
    it('is null when there is nothing to enclose', () => {
        expect(enclosingRect([])).toBeNull();
    });

    it('pads the bounding box and leaves room above for the label', () => {
        const box = enclosingRect([
            { x: 100, y: 100, width: 120, height: 70 },
            { x: 300, y: 200, width: 120, height: 70 },
        ]);
        expect(box).toEqual({
            x: 100 - BOUNDARY_PADDING,
            y: 100 - BOUNDARY_PADDING - BOUNDARY_LABEL_SPACE,
            width: 320 + BOUNDARY_PADDING * 2,
            height: 170 + BOUNDARY_PADDING * 2 + BOUNDARY_LABEL_SPACE,
        });
    });
});

describe('toBoundaryNodes', () => {
    const nodes = [node('a', 0, 0), node('b', 200, 0), node('c', 600, 0)];

    it('draws one box per boundary around its members only', () => {
        const [box, ...rest] = toBoundaryNodes([{ id: 'tb1', name: 'Backend', elementIds: ['a', 'b'] }], nodes, null);
        expect(rest).toEqual([]);
        expect(box!.id).toBe('trust-boundary:tb1');
        expect(box!.position.x).toBe(-BOUNDARY_PADDING);
        // a starts at 0 and b is 200 + 120 wide: c (x = 600) is outside the box.
        expect(box!.width).toBe(320 + BOUNDARY_PADDING * 2);
        expect(box!.data).toEqual({ boundaryId: 'tb1', name: 'Backend', selected: false });
    });

    it('uses the measured size when React Flow has one', () => {
        const [box] = toBoundaryNodes(
            [{ id: 'tb1', name: 'B', elementIds: ['a'] }],
            [node('a', 0, 0, { measured: { width: 300, height: 90 } })],
            null,
        );
        expect(box!.width).toBe(300 + BOUNDARY_PADDING * 2);
    });

    it('skips boundaries with no members, and members that no longer exist', () => {
        expect(toBoundaryNodes([{ id: 'tb1', name: 'Empty', elementIds: [] }], nodes, null)).toEqual([]);
        expect(toBoundaryNodes([{ id: 'tb1', name: 'Gone', elementIds: ['zzz'] }], nodes, null)).toEqual([]);
    });

    it('flags the selected boundary and keeps boxes out of the way of the elements', () => {
        const [box] = toBoundaryNodes([{ id: 'tb1', name: 'B', elementIds: ['a'] }], nodes, 'tb1');
        expect(box!.data.selected).toBe(true);
        expect(box).toMatchObject({ draggable: false, selectable: false, deletable: false, zIndex: -1 });
    });
});

describe('membership helpers', () => {
    const boundary: TrustBoundary = { id: 'tb1', name: 'B', elementIds: ['a'] };

    it('adds and removes a member without mutating', () => {
        const added = setMember(boundary, 'b', true);
        expect(added.elementIds).toEqual(['a', 'b']);
        expect(setMember(added, 'a', false).elementIds).toEqual(['b']);
        expect(boundary.elementIds).toEqual(['a']);
    });

    it('is idempotent: no duplicates, no change when already in the requested state', () => {
        expect(setMember(boundary, 'a', true)).toBe(boundary);
        expect(setMember(boundary, 'zzz', false)).toBe(boundary);
    });

    it('finds the boundaries that contain an element', () => {
        const all: TrustBoundary[] = [boundary, { id: 'tb2', name: 'C', elementIds: ['a', 'b'] }, { id: 'tb3', name: 'D', elementIds: [] }];
        expect(boundariesContaining('a', all)).toEqual(['tb1', 'tb2']);
        expect(boundariesContaining('b', all)).toEqual(['tb2']);
        expect(boundariesContaining('x', all)).toEqual([]);
    });

    it('names new boundaries with the first free number', () => {
        expect(createBoundary('x', [], []).name).toBe('Trust boundary 1');
        expect(createBoundary('x', ['Trust boundary 1', 'Trust boundary 3'], ['a']).name).toBe('Trust boundary 2');
        expect(createBoundary('x', [], ['a', 'b']).elementIds).toEqual(['a', 'b']);
    });
});

describe('element attributes', () => {
    it('offers "stores sensitive data" on data stores, and different attributes per type', () => {
        expect(ELEMENT_ATTRIBUTES.dataStore.map((a) => a.key)).toContain('storesSensitiveData');
        const keys = Object.values(ELEMENT_ATTRIBUTES).map((attrs) => attrs.map((a) => a.key).join());
        expect(new Set(keys).size).toBe(3);
    });

    it('sets one attribute and keeps every other property, including unknown ones', () => {
        const before = { encrypted: false, legacyNote: 'keep me', retentionDays: 30 };
        const after = withAttribute(before, 'storesSensitiveData', true);
        expect(after).toEqual({ ...before, storesSensitiveData: true });
        expect(before).not.toHaveProperty('storesSensitiveData');
    });

    it('reads absent and false as unticked', () => {
        expect(isChecked({}, 'encrypted')).toBe(false);
        expect(isChecked({ encrypted: false }, 'encrypted')).toBe(false);
        expect(isChecked({ encrypted: true }, 'encrypted')).toBe(true);
    });
});
