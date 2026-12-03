import './startScreen.css';

export interface MountStartScreenOptions {
    /** Called when the user clicks "Load sample". */
    onLoadSample(): void;
    /** Optional: shows a "Create project" button (K3). */
    onCreateProject?(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Record<string, string> = {},
    children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (key === 'className') node.className = value;
        else if (key === 'textContent') node.textContent = value;
        else node.setAttribute(key, value);
    }
    for (const child of children) {
        node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
}

/**
 * Start screen shown when no project is open.
 * Primary action loads a small demo model so newcomers can find a threat quickly.
 */
export function mountStartScreen(root: HTMLElement, options: MountStartScreenOptions): () => void {
    const { onLoadSample, onCreateProject } = options;

    const heading = el('h1', { className: 'tp-start-title', textContent: 'ThreatPilot' });

    const lead = el('p', {
        className: 'tp-start-lead',
        textContent:
            'Threat modeling for beginners: load a tiny sample, then look at the diagram and the Threats panel.',
    });

    const hints = el('ul', { className: 'tp-start-hints' }, [
        el('li', {
            textContent:
                'Click Load sample to open a Browser → API → Database model with one trust boundary.',
        }),
        el('li', {
            textContent:
                'Open the Threats panel to find the pre-seeded spoofing finding on the API.',
        }),
        el('li', {
            textContent: 'Use the diagram area to see how the parts connect across the boundary.',
        }),
    ]);

    const loadButton = el('button', {
        type: 'button',
        className: 'tp-start-load',
        textContent: 'Load sample',
    });
    loadButton.addEventListener('click', () => {
        onLoadSample();
    });

    const createButton = el('button', {
        type: 'button',
        className: 'tp-start-create',
        textContent: 'Create project',
    });
    createButton.addEventListener('click', () => {
        onCreateProject?.();
    });

    const actionRow = el('div', { className: 'tp-start-actions' }, onCreateProject ? [loadButton, createButton] : [loadButton]);
    const inner = el('div', { className: 'tp-start-inner' }, [heading, lead, hints, actionRow]);
    const screen = el('div', { className: 'tp-start', role: 'main', 'aria-label': 'Start' }, [inner]);

    root.replaceChildren(screen);

    return () => {
        root.replaceChildren();
    };
}
