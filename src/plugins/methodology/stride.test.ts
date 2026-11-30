import { describe, expect, it } from 'vitest';
import type { EvaluationContext, Project } from '../../kernel/contracts';
import { runRules } from '../../kernel/rule-engine';
import { refreshGenerated } from '../../kernel/threat-manager';
import { strideMethodology } from './stride';

// Builds a sample project covering externalEntity, process, dataStore, dataFlow, and trustBoundary
function makeSampleProject(methodologyIds: string[] = ['stride']): Project {
  return {
    schemaVersion: 1,
    id: 'project-stride-1',
    title: 'Sample STRIDE Project',
    owner: 'Jumana',
    description: 'Sample project for testing STRIDE methodology rules',
    reviewers: [],
    methodologyIds,
    elements: [
      {
        id: 'el-customer',
        type: 'externalEntity',
        name: 'Customer Browser',
        position: { x: 50, y: 100 },
        properties: {},
      },
      {
        id: 'el-checkout',
        type: 'process',
        name: 'Checkout Service',
        position: { x: 200, y: 100 },
        properties: {},
      },
      {
        id: 'el-orders-db',
        type: 'dataStore',
        name: 'Orders Database',
        position: { x: 350, y: 100 },
        properties: {},
      },
    ],
    dataFlows: [
      {
        id: 'df-checkout-db',
        name: 'Checkout to Orders DB',
        sourceId: 'el-checkout',
        targetId: 'el-orders-db',
        protocol: 'HTTPS',
        dataClassification: 'PII',
        properties: {},
      },
    ],
    trustBoundaries: [
      {
        id: 'tb-backend',
        name: 'Backend Trust Zone',
        elementIds: ['el-checkout', 'el-orders-db'],
      },
    ],
    threats: [],
    createdAt: '2026-11-28T12:00:00.000Z',
    updatedAt: '2026-11-28T12:00:00.000Z',
  };
}

describe('strideMethodology (R2)', () => {
  it('defines all 15 STRIDE rules with stable IDs and expected categories per target type', () => {
    const project = makeSampleProject();
    const context: EvaluationContext = { project };

    // External Entity: S, R (2 rules)
    const eeDrafts = strideMethodology.evaluate(
      { kind: 'element', item: project.elements[0] },
      context,
    );
    expect(eeDrafts).toHaveLength(2);
    expect(eeDrafts.map((d) => d.category)).toEqual(['Spoofing', 'Repudiation']);
    expect(eeDrafts.map((d) => d.ruleId)).toEqual([
      'stride-ee-spoofing',
      'stride-ee-repudiation',
    ]);

    // Process: S, T, R, I, D, E (6 rules)
    const procDrafts = strideMethodology.evaluate(
      { kind: 'element', item: project.elements[1] },
      context,
    );
    expect(procDrafts).toHaveLength(6);
    expect(procDrafts.map((d) => d.category)).toEqual([
      'Spoofing',
      'Tampering',
      'Repudiation',
      'Information Disclosure',
      'Denial of Service',
      'Elevation of Privilege',
    ]);
    expect(procDrafts.map((d) => d.ruleId)).toEqual([
      'stride-proc-spoofing',
      'stride-proc-tampering',
      'stride-proc-repudiation',
      'stride-proc-info-disclosure',
      'stride-proc-dos',
      'stride-proc-elevation',
    ]);

    // Data Store: T, R, I, D (4 rules)
    const dsDrafts = strideMethodology.evaluate(
      { kind: 'element', item: project.elements[2] },
      context,
    );
    expect(dsDrafts).toHaveLength(4);
    expect(dsDrafts.map((d) => d.category)).toEqual([
      'Tampering',
      'Repudiation',
      'Information Disclosure',
      'Denial of Service',
    ]);
    expect(dsDrafts.map((d) => d.ruleId)).toEqual([
      'stride-ds-tampering',
      'stride-ds-repudiation',
      'stride-ds-info-disclosure',
      'stride-ds-dos',
    ]);

    // Data Flow: T, I, D (3 rules)
    const dfDrafts = strideMethodology.evaluate(
      { kind: 'dataFlow', item: project.dataFlows[0] },
      context,
    );
    expect(dfDrafts).toHaveLength(3);
    expect(dfDrafts.map((d) => d.category)).toEqual([
      'Tampering',
      'Information Disclosure',
      'Denial of Service',
    ]);
    expect(dfDrafts.map((d) => d.ruleId)).toEqual([
      'stride-df-tampering',
      'stride-df-info-disclosure',
      'stride-df-dos',
    ]);

    // Total across sample model: 2 + 6 + 4 + 3 = 15 rules
    const totalDrafts = [...eeDrafts, ...procDrafts, ...dsDrafts, ...dfDrafts];
    expect(totalDrafts).toHaveLength(15);

    for (const draft of totalDrafts) {
      expect(draft.title.length).toBeGreaterThan(0);
      expect(draft.description.length).toBeGreaterThan(0);
      expect(draft.category.length).toBeGreaterThan(0);
      expect(draft.mitigation?.length).toBeGreaterThan(0);
      expect(draft.priority).toBeDefined();
    }
  });

  it('returns zero threats for a trust boundary', () => {
    const project = makeSampleProject();
    const context: EvaluationContext = { project };

    const drafts = strideMethodology.evaluate(
      { kind: 'trustBoundary', item: project.trustBoundaries[0] },
      context,
    );

    expect(drafts).toEqual([]);
  });

  it('generates zero threats when STRIDE is not enabled on the project', async () => {
    const project = makeSampleProject([]);
    const threats = await runRules(project, [strideMethodology]);

    expect(threats).toEqual([]);
  });

  it('produces deterministic rule IDs and threat content across repeated evaluations', () => {
    const project = makeSampleProject();
    const context: EvaluationContext = { project };

    const firstRun = strideMethodology.evaluate(
      { kind: 'element', item: project.elements[1] },
      context,
    );
    const secondRun = strideMethodology.evaluate(
      { kind: 'element', item: project.elements[1] },
      context,
    );

    expect(secondRun).toEqual(firstRun);
  });

  it('sets origin to generated and modified to false, and refreshes without duplicating threats', async () => {
    const project = makeSampleProject();
    const generatedFirst = await runRules(project, [strideMethodology]);

    expect(generatedFirst).toHaveLength(15);
    for (const threat of generatedFirst) {
      expect(threat.origin).toBe('generated');
      expect(threat.modified).toBe(false);
    }

    const generatedSecond = await runRules(project, [strideMethodology]);
    const refreshed = refreshGenerated(
      generatedFirst,
      generatedSecond,
      project,
      '2026-11-28T12:15:00.000Z',
    );

    expect(refreshed).toHaveLength(15);
    const uniqueKeys = new Set(
      refreshed.map((t) => `${t.methodologyId}:${t.ruleId}:${t.target.kind}:${t.target.id}`),
    );
    expect(uniqueKeys.size).toBe(15);
  });
});