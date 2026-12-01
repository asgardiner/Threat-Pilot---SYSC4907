import { describe, expect, it } from 'vitest';
import type { EvaluationContext, Project } from '../../kernel/contracts';
import { ciaMethodology } from './cia';

// Builds a sample project covering externalEntity, process, dataStore, dataFlow, and trustBoundary
function makeSampleProject(methodologyIds: string[] = ['cia']): Project {
  return {
    schemaVersion: 1,
    id: 'project-cia-1',
    title: 'Sample CIA Project',
    owner: 'Jumana',
    description: 'Sample project for testing CIA methodology rules',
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
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
  };
}

describe('ciaMethodology', () => {
  it('defines all 11 CIA rules with stable IDs and expected categories per target type', () => {
    const project = makeSampleProject();
    const context: EvaluationContext = { project };

    // External Entity: C, I
    const eeDrafts = ciaMethodology.evaluate(
      { kind: 'element', item: project.elements[0] },
      context,
    );
    expect(eeDrafts).toHaveLength(2);
    expect(eeDrafts.map((d) => d.category)).toEqual(['Confidentiality', 'Integrity']);
    expect(eeDrafts.map((d) => d.ruleId)).toEqual([
      'cia-ee-confidentiality',
      'cia-ee-integrity',
    ]);

    // Process: C, I, A
    const procDrafts = ciaMethodology.evaluate(
      { kind: 'element', item: project.elements[1] },
      context,
    );
    expect(procDrafts).toHaveLength(3);
    expect(procDrafts.map((d) => d.category)).toEqual([
      'Confidentiality',
      'Integrity',
      'Availability',
    ]);
    expect(procDrafts.map((d) => d.ruleId)).toEqual([
      'cia-proc-confidentiality',
      'cia-proc-integrity',
      'cia-proc-availability',
    ]);

    // Data Store: C, I, A
    const dsDrafts = ciaMethodology.evaluate(
      { kind: 'element', item: project.elements[2] },
      context,
    );
    expect(dsDrafts).toHaveLength(3);
    expect(dsDrafts.map((d) => d.category)).toEqual([
      'Confidentiality',
      'Integrity',
      'Availability',
    ]);
    expect(dsDrafts.map((d) => d.ruleId)).toEqual([
      'cia-ds-confidentiality',
      'cia-ds-integrity',
      'cia-ds-availability',
    ]);

    // Data Flow: C, I, A
    const dfDrafts = ciaMethodology.evaluate(
      { kind: 'dataFlow', item: project.dataFlows[0] },
      context,
    );
    expect(dfDrafts).toHaveLength(3);
    expect(dfDrafts.map((d) => d.category)).toEqual([
      'Confidentiality',
      'Integrity',
      'Availability',
    ]);
    expect(dfDrafts.map((d) => d.ruleId)).toEqual([
      'cia-df-confidentiality',
      'cia-df-integrity',
      'cia-df-availability',
    ]);

    // Total across sample model: 2 + 3 + 3 + 3 = 11 rules
    const totalDrafts = [...eeDrafts, ...procDrafts, ...dsDrafts, ...dfDrafts];
    expect(totalDrafts).toHaveLength(11);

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

    const drafts = ciaMethodology.evaluate(
      { kind: 'trustBoundary', item: project.trustBoundaries[0] },
      context,
    );

    expect(drafts).toEqual([]);
  });

  it('produces deterministic rule IDs and threat content across repeated evaluations', () => {
    const project = makeSampleProject();
    const context: EvaluationContext = { project };

    const firstRun = ciaMethodology.evaluate(
      { kind: 'element', item: project.elements[1] },
      context,
    );
    const secondRun = ciaMethodology.evaluate(
      { kind: 'element', item: project.elements[1] },
      context,
    );

    expect(secondRun).toEqual(firstRun);
  });
});