import { describe, expect, it } from 'vitest';
import type { DiagramState } from '@kernel/contracts';
import {
    addBoundary,
    addElement,
    addFlow,
    buildTree,
    keyFor,
    nextPosition,
    removeItem,
    renameItem,
} from './listOps';

const el = (id: string, name: string, type: 'process' | 'dataStore' | 'externalEntity' = 'process') => ({
    id,
    type,
    name,
    position: { x: 0, y: 0 },
    properties: {},
});

const diagram = (): DiagramState => ({
    elements: [el('a', 'API'), el('b', 'DB', 'dataStore'), el('c', 'User', 'externalEntity')],
    dataFlows: [
        { id: 'f1', name: 'Query', sourceId: 'a', targetId: 'b', protocol: 'TLS', properties: {} },
        { id: 'f2', name: 'Login', sourceId: 'c', targetId: 'a', properties: {} },
    ],
    trustBoundaries: [{ id: 't1', name: 'Backend', elementIds: ['a', 'b'] }],
});

const empty = (): DiagramState => ({ elements: [], dataFlows: [], trustBoundaries: [] });

describe('buildTree', () => {
    it('always has the three groups, with counts, even for an empty diagram', () => {
        const tree = buildTree(empty());
        expect(tree.map((g) => g.label)).toEqual(['Elements (0)', 'Data flows (0)', 'Trust boundaries (0)']);
        expect(tree.every((g) => g.kind === 'group' && g.children.length === 0)).toBe(true);
    });

    it('describes elements, flows and boundaries in words', () => {
        const [elements, flows, boundaries] = buildTree(diagram());
        expect(elements!.children.map((n) => n.label)).toEqual(['API (Process)', 'DB (Data store)', 'User (External entity)']);
        expect(flows!.children.map((n) => n.label)).toEqual(['Query: API to DB (TLS)', 'Login: User to API']);
        expect(boundaries!.children[0]!.label).toBe('Backend (2 elements)');
    });

    it('lists boundary members as children, named after the element', () => {
        const boundary = buildTree(diagram())[2]!.children[0]!;
        expect(boundary.children.map((n) => n.label)).toEqual(['API', 'DB']);
        expect(boundary.children[0]).toMatchObject({ kind: 'member', parentKey: 'boundary:t1' });
    });

    it('gives every item a unique, stable key', () => {
        const keys = (s: DiagramState) => buildTree(s).flatMap((g) => [g, ...g.children.flatMap((c) => [c, ...c.children])]).map((n) => n.key);
        expect(new Set(keys(diagram())).size).toBe(keys(diagram()).length);
        expect(keys(diagram())).toEqual(keys(diagram()));
    });

    it('falls back to the id when a flow points at a missing element', () => {
        const state = diagram();
        state.dataFlows.push({ id: 'f3', name: 'Ghost', sourceId: 'a', targetId: 'zzz', properties: {} });
        expect(buildTree(state)[1]!.children[2]!.label).toBe('Ghost: API to zzz');
    });
});

describe('addElement', () => {
    it('adds a numbered element and leaves the input untouched', () => {
        const before = empty();
        const first = addElement(before, 'process', 'x1');
        const second = addElement(first.state, 'process', 'x2');
        expect(before.elements).toHaveLength(0);
        expect(second.state.elements.map((e) => e.name)).toEqual(['Process 1', 'Process 2']);
        expect(second.state.elements[1]).toMatchObject({ id: 'x2', type: 'process', properties: {} });
    });

    it('does not stack new elements on top of each other', () => {
        const positions = Array.from({ length: 9 }, (_, i) => nextPosition(i));
        expect(new Set(positions.map((p) => `${p.x},${p.y}`)).size).toBe(9);
        expect(positions.every((p) => p.x % 10 === 0 && p.y % 10 === 0)).toBe(true); // on the canvas grid
    });
});

describe('addFlow', () => {
    it('adds a named flow between two elements', () => {
        const added = addFlow(diagram(), 'a', 'c', '  Reply ', 'f9')!;
        expect(added.name).toBe('Reply');
        expect(added.state.dataFlows.at(-1)).toMatchObject({ id: 'f9', sourceId: 'a', targetId: 'c', properties: {} });
    });

    it('numbers a blank name like the canvas does', () => {
        const state = { ...empty(), elements: [el('a', 'A'), el('b', 'B')] };
        const one = addFlow(state, 'a', 'b', '')!;
        expect(one.name).toBe('Flow 1');
        expect(addFlow(one.state, 'b', 'a', '  ')!.name).toBe('Flow 2');
    });

    it('rejects self-loops and unknown elements', () => {
        expect(addFlow(diagram(), 'a', 'a')).toBeNull();
        expect(addFlow(diagram(), 'a', 'nope')).toBeNull();
        expect(addFlow(diagram(), 'nope', 'a')).toBeNull();
    });
});

describe('addBoundary', () => {
    it('adds a boundary with only the members that exist, once each', () => {
        const added = addBoundary(diagram(), '', ['a', 'a', 'ghost', 'c'], 't9');
        expect(added.state.trustBoundaries.at(-1)).toEqual({ id: 't9', name: 'Trust boundary 1', elementIds: ['a', 'c'] });
    });

    it('uses a given name, and can start empty', () => {
        const added = addBoundary(empty(), ' DMZ ', [], 't1');
        expect(added.state.trustBoundaries).toEqual([{ id: 't1', name: 'DMZ', elementIds: [] }]);
    });
});

describe('removeItem', () => {
    it('deleting an element removes its flows and its boundary membership', () => {
        const { state, message } = removeItem(diagram(), { kind: 'element', id: 'a' });
        expect(state.elements.map((e) => e.id)).toEqual(['b', 'c']);
        expect(state.dataFlows).toEqual([]);
        expect(state.trustBoundaries[0]!.elementIds).toEqual(['b']);
        expect(message).toBe('Deleted API. Also deleted 2 data flows.');
    });

    it('says nothing about flows when there were none', () => {
        const state = { ...diagram(), dataFlows: [] };
        expect(removeItem(state, { kind: 'element', id: 'c' }).message).toBe('Deleted User.');
    });

    it('deletes a flow or a boundary and keeps the elements', () => {
        const flow = removeItem(diagram(), { kind: 'dataFlow', id: 'f1' });
        expect(flow.state.dataFlows.map((f) => f.id)).toEqual(['f2']);
        expect(flow.state.elements).toHaveLength(3);

        const boundary = removeItem(diagram(), { kind: 'trustBoundary', id: 't1' });
        expect(boundary.state.trustBoundaries).toEqual([]);
        expect(boundary.state.elements).toHaveLength(3);
    });

    it('deleting a boundary member only removes the membership', () => {
        const { state, message } = removeItem(diagram(), { kind: 'member', id: 'a', boundaryId: 't1' });
        expect(state.trustBoundaries[0]!.elementIds).toEqual(['b']);
        expect(state.elements).toHaveLength(3);
        expect(message).toBe('Removed API from Backend.');
    });

    it('keeps the diagram consistent: no flow or member without its element', () => {
        const { state } = removeItem(diagram(), { kind: 'element', id: 'b' });
        const ids = new Set(state.elements.map((e) => e.id));
        expect(state.dataFlows.every((f) => ids.has(f.sourceId) && ids.has(f.targetId))).toBe(true);
        expect(state.trustBoundaries.every((b) => b.elementIds.every((id) => ids.has(id)))).toBe(true);
    });
});

describe('renameItem', () => {
    it('renames an element, flow or boundary, trimming the name', () => {
        expect(renameItem(diagram(), { kind: 'element', id: 'a' }, ' Gateway ')!.elements[0]!.name).toBe('Gateway');
        expect(renameItem(diagram(), { kind: 'dataFlow', id: 'f1' }, 'Read')!.dataFlows[0]!.name).toBe('Read');
        expect(renameItem(diagram(), { kind: 'trustBoundary', id: 't1' }, 'Core')!.trustBoundaries[0]!.name).toBe('Core');
    });

    it('refuses a blank name and a boundary member', () => {
        expect(renameItem(diagram(), { kind: 'element', id: 'a' }, '   ')).toBeNull();
        expect(renameItem(diagram(), { kind: 'member', id: 'a', boundaryId: 't1' }, 'X')).toBeNull();
    });
});

describe('keyFor', () => {
    it('keeps different kinds of item with the same id apart', () => {
        expect(keyFor({ kind: 'element', id: '1' })).not.toBe(keyFor({ kind: 'dataFlow', id: '1' }));
    });
});
