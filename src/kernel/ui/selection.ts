import type { ThreatTargetRef } from '../contracts';

export type SelectionListener = (target: ThreatTargetRef | null) => void;

/**
 * Kernel-only selection bus for highlighting a diagram target from the threats panel.
 * Not part of contracts.ts — wired in main between the panel and the canvas host.
 */
export function createSelectionBus() {
    let current: ThreatTargetRef | null = null;
    const listeners = new Set<SelectionListener>();

    return {
        get(): ThreatTargetRef | null {
            return current;
        },
        set(target: ThreatTargetRef | null): void {
            current = target;
            for (const listener of [...listeners]) listener(current);
        },
        subscribe(listener: SelectionListener): () => void {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

export type SelectionBus = ReturnType<typeof createSelectionBus>;

function clearHighlights(host: HTMLElement): void {
    for (const node of host.querySelectorAll('[data-tp-highlight]')) {
        node.removeAttribute('data-tp-highlight');
    }
}

/**
 * Apply a CSS highlight on matching React Flow nodes/edges inside `host`.
 * Element/flow ids match `data-id`. Boundary boxes use `data-id` prefixed in RF; we also
 * match `[data-id="<id>"]` and any node whose id equals the target.
 */
export function bindCanvasHighlight(host: HTMLElement, selection: SelectionBus): () => void {
    const apply = (target: ThreatTargetRef | null) => {
        clearHighlights(host);
        if (!target) {
            delete host.dataset.highlightId;
            delete host.dataset.highlightKind;
            return;
        }
        host.dataset.highlightId = target.id;
        host.dataset.highlightKind = target.kind;

        const matches = host.querySelectorAll(
            `.react-flow__node[data-id="${CSS.escape(target.id)}"], .react-flow__edge[data-id="${CSS.escape(target.id)}"]`,
        );
        for (const node of matches) {
            node.setAttribute('data-tp-highlight', 'true');
        }
    };

    apply(selection.get());
    return selection.subscribe(apply);
}
