import type { Diagram, Methodology, Plugin } from './kernel/contracts';
import { bindDiagram } from './kernel/diagramBinding';
import { KernelEventBus } from './kernel/eventBus';
import { makeOnboardingSample } from './kernel/model/fixtures';
import { SCHEMA_VERSION } from './kernel/model/schema';
import { PluginRegistry } from './kernel/pluginRegistry';
import { modelStore } from './kernel/state/store';
import { createProjectIO } from './kernel/services/projectIO';
import { createProjectLibrary, syncLibraryWithStore } from './kernel/services/projectLibrary';
import { createProjectManager } from './kernel/services/projectManager';
import { downloadBlob } from './kernel/services/download';
import { refreshThreats } from './kernel/threats/refresh';
import { createNotice } from './kernel/ui/notice';
import { bindCanvasHighlight, createSelectionBus } from './kernel/ui/selection';
import { mountProjectList } from './kernel/ui/projectList';
import { mountShell, type ShellActions } from './kernel/ui/shell';
import { mountViewToggle } from './kernel/ui/viewToggle';
import { SlotRegistry } from './kernel/ui/slots';
import { mountStartScreen } from './kernel/ui/startScreen';
import { mountThreatsPanel } from './kernel/ui/threatsPanel';
import { registerPlugins } from './plugins/index';

const events = new KernelEventBus();
const registry = new PluginRegistry(events);
const selection = createSelectionBus();

registerPlugins(registry);
// Let the state store announce `ModelChanged` on the bus (the diagram plug-in listens for it).
modelStore.getState().connectEvents(events);

const notice = createNotice();

// K3: projects kept in this browser (memory + localStorage). `sync` keeps the library's copy of the
// open project current, so reopening it from the list restores the latest edits.
const library = createProjectLibrary({
    onProblem(message) {
        console.warn(message);
        notice.show(message, 'error');
    },
    onPersistError(err) {
        console.error('Could not write the project list to localStorage', err);
        notice.show(
            'Could not store the project list in this browser (storage is full or blocked). ' +
            'Projects are kept for this session only, so save to a file to keep your work.',
            'error',
        );
    },
});
const sync = syncLibraryWithStore(library, modelStore);
const manager = createProjectManager({ library, store: modelStore, flush: sync.flush });
window.addEventListener('pagehide', sync.flush);

/** Set by `boot()`; lets toolbar actions switch to the project list. */
let showProjects: (startCreating?: boolean) => void = () => {};

const io = createProjectIO({
    store: modelStore,
    events,
    notify: (message, kind) => notice.show(message, kind),
    download: downloadBlob,
    confirmDiscard: () => window.confirm('You have unsaved changes. Discard them?'),
});

/** First registered plug-in of a kind. A picker can replace this once there is more than one. */
const first = <K extends 'storage' | 'exporter'>(kind: K) =>
    registry.getByKind(kind).find((p): p is Extract<Plugin, { kind: K }> => p.kind === kind);

function withPlugin<P>(plugin: P | undefined, what: string, run: (p: P) => Promise<void>): void {
    if (!plugin) {
        notice.show(`No ${what} plug-in is registered.`, 'error');
        return;
    }
    void run(plugin);
}

async function runThreatRefresh(): Promise<void> {
    const methodologies = registry
        .getByKind('methodology')
        .filter((p): p is Methodology => p.kind === 'methodology');
    const result = await refreshThreats({ store: modelStore, events, methodologies });
    if (!result.ok) {
        notice.show('Open a project before refreshing threats.', 'error');
        return;
    }
    notice.show(
        `Threats refreshed: ${result.added} added, ${result.preserved} kept, ${result.removed} removed.`,
        'info',
    );
}

const actions: ShellActions = {
    onNew() {
        showProjects(true);
    },
    onProjects() {
        showProjects(false);
    },
    onOpen() {
        withPlugin(first('storage'), 'storage', (s) => io.open(s));
    },
    onSave() {
        withPlugin(first('storage'), 'storage', (s) => io.save(s));
    },
    onExport() {
        withPlugin(first('exporter'), 'exporter', (e) => io.exportWith(e));
    },
    onRefreshThreats() {
        void runThreatRefresh();
    },
};

const slots = new SlotRegistry();

slots.add({
    id: 'threats-panel',
    slot: 'threats',
    mount(container) {
        return mountThreatsPanel(container, {
            store: modelStore,
            selection,
            onRefresh: runThreatRefresh,
        });
    },
});

// Warn before leaving with unsaved changes (S1 acceptance: save, reload, open).
window.addEventListener('beforeunload', (event) => {
    if (modelStore.getState().dirty) event.preventDefault();
});

/**
 * Blank project fallback for New / shell mount when nothing is open.
 * Cold start uses the start screen (issue #24) instead of auto-creating this.
 */
function ensureProject(): void {
    if (modelStore.getState().project) return;
    const now = new Date().toISOString();
    modelStore.getState().loadProject({
        schemaVersion: SCHEMA_VERSION,
        id: crypto.randomUUID(),
        title: 'Untitled threat model',
        owner: '',
        description: '',
        reviewers: [],
        methodologyIds: [],
        elements: [],
        dataFlows: [],
        trustBoundaries: [],
        threats: [],
        createdAt: now,
        updatedAt: now,
    });
}

/**
 * Mount the Diagram plug-in into the canvas slot (D1).
 *
 * The visual host and the accessible view are siblings, so `createRoot(visual)` does not wipe
 * the accessible view. A toggle above them switches between the two (D3, NFR 2); both stay
 * mounted and the inactive one is `hidden`.
 *
 * `bindDiagram` is the only thing that connects the plug-in to the store: it mounts the current
 * diagram and turns every `onChange` into store actions, so edits are validated, undoable,
 * marked dirty and announced like any other change. Model changes made elsewhere (undo, New,
 * Open) reach the plug-in through `ModelChanged` on the event bus.
 */
async function registerDiagramSlot(): Promise<void> {
    const diagram = registry.getByKind('diagram').find((p): p is Diagram => p.kind === 'diagram');
    if (!diagram) return;

    await registry.enable(diagram.id);

    slots.add({
        id: diagram.id,
        slot: 'canvas',
        mount(container) {
            const visual = document.createElement('div');
            visual.className = 'tp-canvas-host';
            visual.style.cssText = 'flex:1;min-height:0;height:100%;';
            const accessible = document.createElement('div');
            accessible.className = 'tp-diagram-accessible';
            const toggle = mountViewToggle(container, { canvas: visual, list: accessible });

            const unbind = bindDiagram({ diagram, container: visual, store: modelStore });
            const unbindHighlight = bindCanvasHighlight(visual, selection);
            accessible.append(diagram.getAccessibleView());
            return () => {
                unbindHighlight();
                unbind();
                toggle.destroy();
            };
        },
    });
}

async function enableIoPlugins(): Promise<void> {
    for (const plugin of [...registry.getByKind('storage'), ...registry.getByKind('exporter')]) {
        try {
            await registry.enable(plugin.id);
        } catch (err) {
            console.error(`Plug-in "${plugin.id}" failed to start`, err);
        }
    }
}

async function boot(): Promise<void> {
    for (const [what, start] of [
        ['Storage / exporter', enableIoPlugins],
        ['Diagram', registerDiagramSlot],
    ] as const) {
        try {
            await start();
        } catch (err) {
            // Still show the shell; empty slots and toolbar notices explain what's missing.
            console.error(`${what} plug-in failed to start`, err);
        }
    }

    const root = document.getElementById('root');
    if (!root) throw new Error('#root is missing');

    let unmount: (() => void) | undefined;

    const showShell = () => {
        unmount?.();
        if (!modelStore.getState().project) ensureProject();
        unmount = mountShell(root, { slots, actions, notice: notice.element });
    };

    const loadSample = () => {
        sync.flush();
        const result = modelStore.getState().loadProject(makeOnboardingSample());
        if (!result.ok) {
            console.error('Failed to load sample project', result.errors);
            notice.show('Could not load the sample project.', 'error');
            return;
        }
        showShell();
    };

    showProjects = (startCreating = false) => {
        unmount?.();
        unmount = mountProjectList(root, {
            manager,
            notice: notice.element,
            startCreating,
            confirmDelete: (project) =>
                window.confirm(`Delete "${project.title}"? This can't be undone.`),
            onOpened: () => showShell(),
            onClose: showShell,
            onLoadSample: loadSample,
        });
    };

    const showStart = () => {
        unmount?.();
        unmount = mountStartScreen(root, {
            onLoadSample: loadSample,
            onCreateProject: () => showProjects(true),
        });
    };

    if (modelStore.getState().project) {
        showShell();
    } else if (library.list().length > 0) {
        showProjects();
    } else {
        showStart();
    }
}

void boot();

// Dev-only handle for inspecting the store from the browser console.
if (import.meta.env.DEV) {
    (window as unknown as { threatpilot: unknown }).threatpilot = {
        store: modelStore,
        events,
        registry,
        slots,
    };
}
