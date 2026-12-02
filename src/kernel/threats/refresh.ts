import type { EventBus, Methodology, Threat } from '../contracts';
import { evaluateModelRules } from '../rule-engine';
import type { ModelStore } from '../state/store';
import type { StoreApi } from 'zustand/vanilla';
import { refreshGenerated } from '../threat-manager';
import { createMockStrideMethodology } from './mockMethodology';

export interface RefreshThreatsOptions {
    store: StoreApi<ModelStore>;
    events: EventBus;
    /** Methodology plug-ins from the registry. Falls back to a mock STRIDE pack if empty. */
    methodologies?: Methodology[];
}

export type RefreshThreatsResult =
    | { ok: true; added: number; preserved: number; removed: number }
    | { ok: false; reason: 'no-project' };

function countDiff(before: Threat[], after: Threat[]): { added: number; preserved: number; removed: number } {
    const beforeIds = new Set(before.map((t) => t.id));
    const afterIds = new Set(after.map((t) => t.id));
    let added = 0;
    let preserved = 0;
    let removed = 0;
    for (const id of afterIds) {
        if (beforeIds.has(id)) preserved += 1;
        else added += 1;
    }
    for (const id of beforeIds) {
        if (!afterIds.has(id)) removed += 1;
    }
    return { added, preserved, removed };
}

/**
 * Run methodologies, merge with T1 refreshGenerated, replace threats in the store, emit ThreatsRefreshed.
 */
export async function refreshThreats(options: RefreshThreatsOptions): Promise<RefreshThreatsResult> {
    const project = options.store.getState().project;
    if (!project) return { ok: false, reason: 'no-project' };

    const methodologies =
        options.methodologies && options.methodologies.length > 0
            ? options.methodologies
            : [createMockStrideMethodology()];

    // Ensure mock/pack ids are enabled for this project so the rule engine runs them.
    const enabledIds = new Set(project.methodologyIds);
    const missing = methodologies.map((m) => m.id).filter((id) => !enabledIds.has(id));
    const projectForEval =
        missing.length === 0
            ? project
            : { ...project, methodologyIds: [...project.methodologyIds, ...missing] };

    const generated = await evaluateModelRules(projectForEval, methodologies);
    const merged = refreshGenerated(project.threats, generated, projectForEval);
    const stats = countDiff(project.threats, merged);

    options.store.getState().replaceThreats(merged);
    options.events.emit('ThreatsRefreshed', stats);

    return { ok: true, ...stats };
}
