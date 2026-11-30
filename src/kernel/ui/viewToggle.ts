/**
 * Canvas / list view switch for the diagram slot (D3, NFR 2).
 *
 * Both views stay mounted; the inactive one gets the `hidden` attribute, which removes it from
 * the tab order and from the accessibility tree. Keeping the canvas mounted means switching
 * never loses its viewport, selection or React Flow state.
 *
 * The control is a toggle button with a fixed label and `aria-pressed` (pressed = list view),
 * not a button whose label changes, so a screen reader reads the same name every time and just
 * reports the state. A polite live region announces each switch, since focus stays on the button.
 */

export type DiagramView = 'canvas' | 'list';

export interface ViewToggleOptions {
    canvas: HTMLElement;
    list: HTMLElement;
    initial?: DiagramView;
}

export interface ViewToggle {
    view(): DiagramView;
    set(view: DiagramView): void;
    destroy(): void;
}

const ANNOUNCEMENTS: Record<DiagramView, string> = {
    canvas: 'Canvas view shown.',
    list: 'List view shown. Use the list to add, select and delete elements with the keyboard.',
};

export function mountViewToggle(container: HTMLElement, options: ViewToggleOptions): ViewToggle {
    const { canvas, list } = options;
    let current: DiagramView = options.initial ?? 'canvas';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tp-view-toggle__button';
    button.textContent = 'List view';

    const status = document.createElement('div');
    status.className = 'tp-visually-hidden';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const bar = document.createElement('div');
    bar.className = 'tp-view-toggle';
    bar.append(button, status);

    function apply(announce: boolean): void {
        const showList = current === 'list';
        button.setAttribute('aria-pressed', String(showList));
        canvas.hidden = showList;
        list.hidden = !showList;
        container.dataset.view = current;
        if (announce) status.textContent = ANNOUNCEMENTS[current];
    }

    const onClick = () => {
        current = current === 'list' ? 'canvas' : 'list';
        apply(true);
    };
    button.addEventListener('click', onClick);

    container.replaceChildren(bar, canvas, list);
    apply(false);

    return {
        view: () => current,
        set(view) {
            current = view;
            apply(true);
        },
        destroy() {
            button.removeEventListener('click', onClick);
            bar.remove();
        },
    };
}
