import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ElementType, Id, Properties, TrustBoundary } from '@kernel/contracts';
import { ELEMENT_ATTRIBUTES, isChecked, withAttribute } from './attributes';
import { boundariesContaining } from './boundaries';
import { ELEMENT_LABELS } from './convert';

/** What the panel needs to know about the selected element. */
export interface PanelElement {
    id: Id;
    type: ElementType;
    name: string;
    description: string | undefined;
    properties: Properties;
}

export interface PanelElementSummary {
    id: Id;
    name: string;
}

export type ElementPatch = Partial<{ name: string; description: string | undefined; properties: Properties }>;

export interface PanelActions {
    updateElement(id: Id, patch: ElementPatch): void;
    renameBoundary(id: Id, name: string): void;
    setMembership(boundaryId: Id, elementId: Id, member: boolean): void;
    removeBoundary(id: Id): void;
    selectBoundary(id: Id): void;
}

export type PanelSelection =
    | { kind: 'element'; element: PanelElement }
    | { kind: 'boundary'; boundary: TrustBoundary }
    | { kind: 'none'; count: number };

export interface PropertiesPanelProps {
    selection: PanelSelection;
    elements: ReadonlyArray<PanelElementSummary>;
    boundaries: ReadonlyArray<TrustBoundary>;
    actions: PanelActions;
}

interface TextFieldProps {
    label: string;
    value: string;
    multiline?: boolean;
    /** Name-like fields cannot be blank: an empty entry reverts instead of saving. */
    required?: boolean;
    onCommit(value: string): void;
}

/**
 * Text input that saves on blur or Enter and reverts on Escape, so typing "Payments" is one
 * edit (one undo step), not eight. Callers `key` it by the stored value so it re-syncs when the
 * model changes underneath it (undo, load).
 */
function TextField({ label, value, multiline = false, required = false, onCommit }: TextFieldProps) {
    const id = useId();
    const [draft, setDraft] = useState(value);
    // Escape asks for a blur; the blur handler must know it is a cancel, not a save.
    const cancelled = useRef(false);

    const finish = () => {
        if (cancelled.current) {
            cancelled.current = false;
            setDraft(value);
            return;
        }
        const next = draft.trim();
        if (required && next === '') {
            setDraft(value);
            return;
        }
        if (next !== value) onCommit(next);
        setDraft(next);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (e.key === 'Escape') {
            cancelled.current = true;
            e.currentTarget.blur();
        }
        // Enter saves a one-line field; in a textarea it is a newline.
        if (e.key === 'Enter' && !multiline) e.currentTarget.blur();
    };

    return (
        <div className="dfd-field">
            <label htmlFor={id}>{label}</label>
            {multiline ? (
                <textarea
                    id={id}
                    rows={3}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={finish}
                    onKeyDown={onKeyDown}
                />
            ) : (
                <input
                    id={id}
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={finish}
                    onKeyDown={onKeyDown}
                />
            )}
        </div>
    );
}

function CheckboxRow({ label, checked, onChange }: { label: string; checked: boolean; onChange(next: boolean): void }) {
    return (
        <label className="dfd-check">
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
            <span>{label}</span>
        </label>
    );
}

function ElementForm({
                         element,
                         boundaries,
                         actions,
                     }: {
    element: PanelElement;
    boundaries: ReadonlyArray<TrustBoundary>;
    actions: PanelActions;
}) {
    const attributes = ELEMENT_ATTRIBUTES[element.type];
    const memberOf = new Set(boundariesContaining(element.id, boundaries));

    return (
        <>
            <h2>Element properties</h2>
            <p className="dfd-panel__type">Type: {ELEMENT_LABELS[element.type]}</p>

            <TextField
                key={`name:${element.id}:${element.name}`}
                label="Name"
                value={element.name}
                required
                onCommit={(name) => actions.updateElement(element.id, { name })}
            />
            <TextField
                key={`description:${element.id}:${element.description ?? ''}`}
                label="Description"
                value={element.description ?? ''}
                multiline
                onCommit={(text) => actions.updateElement(element.id, { description: text === '' ? undefined : text })}
            />

            <fieldset>
                <legend>{ELEMENT_LABELS[element.type]} attributes</legend>
                {attributes.map((attr) => (
                    <CheckboxRow
                        key={attr.key}
                        label={attr.label}
                        checked={isChecked(element.properties, attr.key)}
                        onChange={(value) =>
                            actions.updateElement(element.id, {
                                properties: withAttribute(element.properties, attr.key, value),
                            })
                        }
                    />
                ))}
            </fieldset>

            <fieldset>
                <legend>Inside trust boundaries</legend>
                {boundaries.length === 0 ? (
                    <p className="dfd-panel__hint">No trust boundaries yet. Use “Add trust boundary”.</p>
                ) : (
                    boundaries.map((b) => (
                        <CheckboxRow
                            key={b.id}
                            label={b.name}
                            checked={memberOf.has(b.id)}
                            onChange={(member) => actions.setMembership(b.id, element.id, member)}
                        />
                    ))
                )}
            </fieldset>
        </>
    );
}

function BoundaryForm({
                          boundary,
                          elements,
                          actions,
                      }: {
    boundary: TrustBoundary;
    elements: ReadonlyArray<PanelElementSummary>;
    actions: PanelActions;
}) {
    const members = new Set(boundary.elementIds);
    return (
        <>
            <h2>Trust boundary</h2>
            <TextField
                key={`name:${boundary.id}:${boundary.name}`}
                label="Name"
                value={boundary.name}
                required
                onCommit={(name) => actions.renameBoundary(boundary.id, name)}
            />

            <fieldset>
                <legend>Elements inside this boundary</legend>
                {elements.length === 0 ? (
                    <p className="dfd-panel__hint">Add elements to the diagram first.</p>
                ) : (
                    elements.map((el) => (
                        <CheckboxRow
                            key={el.id}
                            label={el.name}
                            checked={members.has(el.id)}
                            onChange={(member) => actions.setMembership(boundary.id, el.id, member)}
                        />
                    ))
                )}
            </fieldset>

            <button type="button" className="dfd-panel__danger" onClick={() => actions.removeBoundary(boundary.id)}>
                Delete trust boundary
            </button>
        </>
    );
}

function Nothing({
                     count,
                     boundaries,
                     actions,
                 }: {
    count: number;
    boundaries: ReadonlyArray<TrustBoundary>;
    actions: PanelActions;
}) {
    return (
        <>
            <h2>Properties</h2>
            <p className="dfd-panel__hint">
                {count > 1
                    ? `${count} items selected. Select a single element to edit it.`
                    : 'Select an element to edit its name and attributes.'}
            </p>

            <h3>Trust boundaries</h3>
            {boundaries.length === 0 ? (
                <p className="dfd-panel__hint">None yet. Select some elements, then choose “Add trust boundary”.</p>
            ) : (
                <ul className="dfd-panel__list">
                    {boundaries.map((b) => (
                        <li key={b.id}>
                            <button type="button" onClick={() => actions.selectBoundary(b.id)}>
                                {b.name} ({b.elementIds.length})
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

/**
 * Edits whatever is selected on the canvas: an element (name, description, type-specific
 * attributes, which boundaries it is in) or a trust boundary (name, members, delete).
 * Presentational only: every change goes out through `actions`, and the canvas turns it into an
 * `onChange` so the kernel applies it to the store.
 */
export function PropertiesPanel({ selection, elements, boundaries, actions }: PropertiesPanelProps) {
    return (
        <section className="dfd-panel" aria-label="Element properties">
            {selection.kind === 'element' && (
                <ElementForm element={selection.element} boundaries={boundaries} actions={actions} />
            )}
            {selection.kind === 'boundary' && (
                <BoundaryForm boundary={selection.boundary} elements={elements} actions={actions} />
            )}
            {selection.kind === 'none' && <Nothing count={selection.count} boundaries={boundaries} actions={actions} />}
        </section>
    );
}
