/** @vitest-environment happy-dom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateModel } from '../model/schema';
import { makeOnboardingSample } from '../model/fixtures';
import { createModelStore } from '../state/store';
import { mountStartScreen } from './startScreen';

describe('makeOnboardingSample', () => {
    it('validates and matches the onboarding shape (Browser, API, Database, one boundary, threat on API)', () => {
        const sample = makeOnboardingSample();
        const result = validateModel(sample);
        expect(result.ok).toBe(true);

        expect(sample.elements.map((e) => e.name)).toEqual(['Browser', 'API', 'Database']);
        expect(sample.elements.map((e) => e.type)).toEqual([
            'externalEntity',
            'process',
            'dataStore',
        ]);
        expect(sample.trustBoundaries).toHaveLength(1);
        expect(sample.trustBoundaries[0]!.elementIds).toEqual(['e2', 'e3']);
        expect(sample.threats.length).toBeGreaterThanOrEqual(1);
        expect(sample.threats[0]).toMatchObject({
            target: { kind: 'element', id: 'e2' },
            title: expect.stringMatching(/API/i),
        });
    });

    it('loads into the model store', () => {
        const store = createModelStore();
        const result = store.getState().loadProject(makeOnboardingSample());
        expect(result.ok).toBe(true);
        expect(store.getState().project?.title).toBe('Sample web app');
        expect(store.getState().dirty).toBe(false);
    });
});

describe('mountStartScreen', () => {
    let root: HTMLElement;

    beforeEach(() => {
        document.body.innerHTML = '';
        root = document.createElement('div');
        root.id = 'root';
        document.body.append(root);
    });

    it('shows ThreatPilot heading, plain-language hints, and a Load sample button', () => {
        mountStartScreen(root, { onLoadSample: vi.fn() });

        expect(root.querySelector('h1')?.textContent).toBe('ThreatPilot');
        expect(root.textContent).toMatch(/Load sample/i);
        expect(root.textContent).toMatch(/Threats/i);
        expect(root.textContent).toMatch(/diagram/i);
        expect(root.textContent).toMatch(/Browser/i);
        expect(root.textContent).toMatch(/API/i);
        expect(root.textContent).toMatch(/Database/i);

        const button = [...root.querySelectorAll('button')].find(
            (b) => b.textContent === 'Load sample',
        );
        expect(button).toBeTruthy();
    });

    it('invokes onLoadSample when Load sample is clicked', () => {
        const onLoadSample = vi.fn();
        mountStartScreen(root, { onLoadSample });

        const button = [...root.querySelectorAll('button')].find(
            (b) => b.textContent === 'Load sample',
        ) as HTMLButtonElement;
        button.click();

        expect(onLoadSample).toHaveBeenCalledOnce();
    });

    it('clears the root on unmount', () => {
        const unmount = mountStartScreen(root, { onLoadSample: vi.fn() });
        expect(root.children.length).toBeGreaterThan(0);
        unmount();
        expect(root.children.length).toBe(0);
    });
});
