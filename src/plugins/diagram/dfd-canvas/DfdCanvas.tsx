import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Background,
    Controls,
    Panel,
    ReactFlow,
    ReactFlowProvider,
    applyEdgeChanges,
    applyNodeChanges,
    useReactFlow,
    type Connection,
    type EdgeChange,
    type NodeChange,
} from '@xyflow/react';
import type { DiagramState, ElementType, Id, TrustBoundary } from '@kernel/contracts';
import '@xyflow/react/dist/style.css';
import './dfd-canvas.css';
import { createBoundary, setMember, toBoundaryNodes, type BoundaryNode } from './boundaries';
import {
    ELEMENT_LABELS,
    connectionToEdge,
    fromFlow,
    newId,
    nextName,
    snapToGrid,
    toFlowEdge,
    toFlowNode,
    type DfdEdge,
    type DfdNode,
} from './convert';
import { NodeActionsContext, nodeTypes, type NodeActions } from './nodes';
import { PropertiesPanel, type PanelActions, type PanelSelection } from './PropertiesPanel';

/** Everything React Flow draws: the model's elements plus the derived boundary boxes. */
type CanvasNode = DfdNode | BoundaryNode;

/** How the plug-in pushes model changes it did not make itself (undo, load, ...) into the canvas. */
export interface ExternalSync {
    subscribe(listener: (state: DiagramState) => void): () => void;
}

export interface DfdCanvasProps {
    initialState: DiagramState;
    /** Called once per user gesture that changes the diagram, with the full new state. */
    onCommit(state: DiagramState): void;
    external: ExternalSync;
}

const DELETE_KEYS = ['Backspace', 'Delete'];
const ELEMENT_TYPES: ElementType[] = ['process', 'dataStore', 'externalEntity'];

function Canvas({ initialState, onCommit, external }: DfdCanvasProps) {
    const flow = useReactFlow<DfdNode, DfdEdge>();
    const wrapper = useRef<HTMLDivElement>(null);

    const [nodes, setNodesState] = useState<DfdNode[]>(() => initialState.elements.map(toFlowNode));
    const [edges, setEdgesState] = useState<DfdEdge[]>(() => initialState.dataFlows.map(toFlowEdge));

    // Refs hold the latest value so handlers can read it synchronously, before React re-renders.
    const nodesRef = useRef(nodes);
    const edgesRef = useRef(edges);
    const [boundaries, setBoundariesState] = useState<TrustBoundary[]>(initialState.trustBoundaries);
    const boundariesRef = useRef(boundaries);
    // Boundaries are selected from the panel or a box label, not through React Flow, because a
    // boundary box is decoration drawn from its members (see boundaries.ts).
    const [selectedBoundaryId, setSelectedBoundaryId] = useState<Id | null>(null);

    const setNodes = useCallback((next: DfdNode[]) => {
        nodesRef.current = next;
        setNodesState(next);
    }, []);
    const setEdges = useCallback((next: DfdEdge[]) => {
        edgesRef.current = next;
        setEdgesState(next);
    }, []);
    const setBoundaries = useCallback((next: TrustBoundary[]) => {
        boundariesRef.current = next;
        setBoundariesState(next);
    }, []);

    // Set when a whole different diagram was loaded (New / Open), so the view is re-fitted once
    // the new nodes have rendered. Not set for undo/redo, so those never move the viewport.
    const refitPending = useRef(false);

    // One user gesture can produce several React Flow callbacks (deleting a node reports the
    // node and each of its edges separately). Coalescing them into one commit means one store
    // update, so one undo step.
    const commitScheduled = useRef(false);
    const scheduleCommit = useCallback(() => {
        if (commitScheduled.current) return;
        commitScheduled.current = true;
        queueMicrotask(() => {
            commitScheduled.current = false;
            const state = fromFlow(nodesRef.current, edgesRef.current, boundariesRef.current);
            setBoundaries(state.trustBoundaries);
            onCommit(state);
        });
    }, [onCommit, setBoundaries]);

    // Model changes made elsewhere (undo/redo, loading a project) replace the canvas contents
    // while keeping selection and measured sizes, so the view does not jump or flicker.
    useEffect(
        () =>
            external.subscribe((state) => {
                const oldNodes = new Map(nodesRef.current.map((n) => [n.id, n]));
                const oldEdges = new Map(edgesRef.current.map((e) => [e.id, e]));
                setBoundaries(state.trustBoundaries);
                setSelectedBoundaryId((id) => (state.trustBoundaries.some((b) => b.id === id) ? id : null));
                refitPending.current =
                    state.elements.length > 0 && !state.elements.some((el) => oldNodes.has(el.id));
                setNodes(
                    state.elements.map((el) => {
                        const node = toFlowNode(el);
                        const old = oldNodes.get(el.id);
                        return old
                            ? { ...node, selected: old.selected, measured: old.measured, width: old.width, height: old.height }
                            : node;
                    }),
                );
                setEdges(
                    state.dataFlows.map((f) => {
                        const edge = toFlowEdge(f);
                        return { ...edge, selected: oldEdges.get(f.id)?.selected };
                    }),
                );
            }),
        [external, setNodes, setEdges, setBoundaries],
    );

    useEffect(() => {
        if (!refitPending.current) return;
        refitPending.current = false;
        void flow.fitView({ duration: 0 });
    }, [nodes, flow]);

    const onNodesChange = useCallback(
        // React Flow also reports the boundary boxes it draws; `applyNodeChanges` ignores ids it
        // does not hold, so only the model's elements are ever updated here.
        (changes: NodeChange<CanvasNode>[]) => {
            setNodes(applyNodeChanges(changes as NodeChange<DfdNode>[], nodesRef.current));
            if (changes.some((c) => c.type === 'select' && c.selected)) setSelectedBoundaryId(null);
            // Positions stream in while dragging; only the end of a move (or a keyboard nudge,
            // which also reports `dragging: false`) or a removal is a real edit.
            if (changes.some((c) => c.type === 'remove' || (c.type === 'position' && !c.dragging))) {
                scheduleCommit();
            }
        },
        [setNodes, scheduleCommit],
    );

    const onEdgesChange = useCallback(
        (changes: EdgeChange<DfdEdge>[]) => {
            setEdges(applyEdgeChanges(changes, edgesRef.current));
            if (changes.some((c) => c.type === 'remove')) scheduleCommit();
        },
        [setEdges, scheduleCommit],
    );

    const onConnect = useCallback(
        (connection: Connection) => {
            const edge = connectionToEdge(connection, edgesRef.current, newId('flow'));
            if (!edge) return;
            setEdges([...edgesRef.current, edge]);
            scheduleCommit();
        },
        [setEdges, scheduleCommit],
    );

    const addNode = useCallback(
        (type: ElementType) => {
            const rect = wrapper.current?.getBoundingClientRect();
            const centre = flow.screenToFlowPosition({
                x: (rect?.left ?? 0) + (rect?.width ?? 0) / 2,
                y: (rect?.top ?? 0) + (rect?.height ?? 0) / 2,
            });
            // Stagger new nodes so repeated clicks do not stack them exactly on top of each other.
            const stagger = (nodesRef.current.length % 6) * 20;
            const node: DfdNode = {
                id: newId('el'),
                type,
                position: { x: snapToGrid(centre.x - 60 + stagger), y: snapToGrid(centre.y - 40 + stagger) },
                data: {
                    name: nextName(
                        ELEMENT_LABELS[type],
                        nodesRef.current.map((n) => n.data.name),
                    ),
                    properties: {},
                },
            };
            setNodes([...nodesRef.current, node]);
            scheduleCommit();
        },
        [flow, setNodes, scheduleCommit],
    );

    const clearBoundarySelection = useCallback(() => setSelectedBoundaryId(null), []);

    const selectBoundary = useCallback(
        (id: Id) => {
            setSelectedBoundaryId(id);
            // One thing is selected at a time, so the panel is never ambiguous.
            if (nodesRef.current.some((n) => n.selected)) {
                setNodes(nodesRef.current.map((n) => (n.selected ? { ...n, selected: false } : n)));
            }
        },
        [setNodes],
    );

    const removeBoundary = useCallback(
        (id: Id) => {
            setBoundaries(boundariesRef.current.filter((b) => b.id !== id));
            setSelectedBoundaryId((current) => (current === id ? null : current));
            scheduleCommit();
        },
        [setBoundaries, scheduleCommit],
    );

    /** Selected elements become the members of the new boundary, so "select, then group" works. */
    const addBoundary = useCallback(() => {
        const members = nodesRef.current.filter((n) => n.selected).map((n) => n.id);
        const boundary = createBoundary(
            newId('tb'),
            boundariesRef.current.map((b) => b.name),
            members,
        );
        setBoundaries([...boundariesRef.current, boundary]);
        selectBoundary(boundary.id);
        scheduleCommit();
    }, [setBoundaries, selectBoundary, scheduleCommit]);

    const deleteSelected = useCallback(() => {
        if (selectedBoundaryId !== null) removeBoundary(selectedBoundaryId);
        void flow.deleteElements({
            nodes: nodesRef.current.filter((n) => n.selected),
            edges: edgesRef.current.filter((e) => e.selected),
        });
    }, [flow, selectedBoundaryId, removeBoundary]);

    const updateElement = useCallback<PanelActions['updateElement']>(
        (id, patch) => {
            setNodes(nodesRef.current.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
            scheduleCommit();
        },
        [setNodes, scheduleCommit],
    );

    const renameBoundary = useCallback<PanelActions['renameBoundary']>(
        (id, name) => {
            setBoundaries(boundariesRef.current.map((b) => (b.id === id ? { ...b, name } : b)));
            scheduleCommit();
        },
        [setBoundaries, scheduleCommit],
    );

    const setMembership = useCallback<PanelActions['setMembership']>(
        (boundaryId, elementId, member) => {
            setBoundaries(boundariesRef.current.map((b) => (b.id === boundaryId ? setMember(b, elementId, member) : b)));
            scheduleCommit();
        },
        [setBoundaries, scheduleCommit],
    );

    const rename = useCallback<NodeActions['rename']>((id, name) => updateElement(id, { name }), [updateElement]);

    const actions = useMemo<NodeActions>(() => ({ rename, selectBoundary }), [rename, selectBoundary]);
    const panelActions = useMemo<PanelActions>(
        () => ({ updateElement, renameBoundary, setMembership, removeBoundary, selectBoundary }),
        [updateElement, renameBoundary, setMembership, removeBoundary, selectBoundary],
    );

    const canvasNodes = useMemo<CanvasNode[]>(
        () => [...toBoundaryNodes(boundaries, nodes, selectedBoundaryId), ...nodes],
        [boundaries, nodes, selectedBoundaryId],
    );

    const selection = useMemo<PanelSelection>(() => {
        const boundary = boundaries.find((b) => b.id === selectedBoundaryId);
        if (boundary) return { kind: 'boundary', boundary };
        const selected = nodes.filter((n) => n.selected);
        const only = selected.length === 1 ? selected[0] : undefined;
        if (only) {
            return {
                kind: 'element',
                element: {
                    id: only.id,
                    type: only.type ?? 'process',
                    name: only.data.name,
                    description: only.data.description,
                    properties: only.data.properties,
                },
            };
        }
        return { kind: 'none', count: selected.length };
    }, [boundaries, nodes, selectedBoundaryId]);

    const elementSummaries = useMemo(() => nodes.map((n) => ({ id: n.id, name: n.data.name })), [nodes]);

    return (
        <div className="dfd-layout">
            <div ref={wrapper} className="dfd-layout__canvas">
                <NodeActionsContext.Provider value={actions}>
                    <ReactFlow<CanvasNode, DfdEdge>
                        nodes={canvasNodes}
                        edges={edges}
                        nodeTypes={nodeTypes}
                        onNodesChange={onNodesChange}
                        onEdgesChange={onEdgesChange}
                        onConnect={onConnect}
                        onNodeDragStop={scheduleCommit}
                        onPaneClick={clearBoundarySelection}
                        onEdgeClick={clearBoundarySelection}
                        isValidConnection={(c) => c.source !== c.target}
                        deleteKeyCode={DELETE_KEYS}
                        snapToGrid
                        snapGrid={[10, 10]}
                        minZoom={0.2}
                        maxZoom={2}
                        fitView
                    >
                        <Background />
                        <Controls showInteractive={false} />
                        <Panel position="top-left">
                            <div className="dfd-toolbar" role="toolbar" aria-label="Diagram tools">
                                {ELEMENT_TYPES.map((type) => (
                                    <button key={type} type="button" onClick={() => addNode(type)}>
                                        Add {ELEMENT_LABELS[type].toLowerCase()}
                                    </button>
                                ))}
                                <button type="button" onClick={addBoundary}>
                                    Add trust boundary
                                </button>
                                <button type="button" onClick={deleteSelected}>
                                    Delete selected
                                </button>
                            </div>
                        </Panel>
                    </ReactFlow>
                </NodeActionsContext.Provider>
            </div>
            <PropertiesPanel
                selection={selection}
                elements={elementSummaries}
                boundaries={boundaries}
                actions={panelActions}
            />
        </div>
    );
}

export function DfdCanvas(props: DfdCanvasProps) {
    return (
        <ReactFlowProvider>
            <Canvas {...props} />
        </ReactFlowProvider>
    );
}
