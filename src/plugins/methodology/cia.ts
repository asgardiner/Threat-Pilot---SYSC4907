import type {
  DiagramTarget,
  EvaluationContext,
  Methodology,
  MethodologyRule,
  Priority,
  ThreatDraft,
} from '../../kernel/contracts';

type CIATargetType = 'externalEntity' | 'process' | 'dataStore' | 'dataFlow';

interface CIARuleDefinition {
    targetType: CIATargetType;
    defaultPriority: Priority;
    mitigation: string;
    rule: MethodologyRule;
}

const CIA_CATEGORIES = [
  'Confidentiality',
  'Integrity',
  'Availability',
];

const CIA_RULE_DEFINITIONS: CIARuleDefinition[] = [
  // External Entity: Confidentiality, Integrity
  {
    targetType: 'externalEntity',
    defaultPriority: 'medium',
    mitigation: 'Authenticate external actors strongly and validate incoming requests.',
    rule: {
      id: 'cia-ee-confidentiality',
      name: 'External Entity Confidentiality Exposure',
      description: 'Sensitive data exchanged with this external entity could be exposed to unauthorized parties.',
      category: 'Confidentiality',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'externalEntity',
    defaultPriority: 'medium',
    mitigation: 'Verify message authenticity and enforce strict input validation.',
    rule: {
      id: 'cia-ee-integrity',
      name: 'External Entity Integrity Risk',
      description: 'Data originating from or sent to this external entity could be forged or altered.',
      category: 'Integrity',
      appliesTo: ['element'],
    },
  },

  // Process: Confidentiality, Integrity, Availability
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation: 'Enforce access controls and prevent leaking sensitive data in logs or errors.',
    rule: {
      id: 'cia-proc-confidentiality',
      name: 'Process Confidentiality Exposure',
      description: 'Sensitive information processed in memory or logs could be disclosed without authorization.',
      category: 'Confidentiality',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation: 'Validate inputs, enforce authorization checks, and protect runtime state.',
    rule: {
      id: 'cia-proc-integrity',
      name: 'Process Integrity Risk',
      description: 'Process state or logic could be corrupted or manipulated by unauthorized actions.',
      category: 'Integrity',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation: 'Apply rate limiting, timeouts, and resilient error handling.',
    rule: {
      id: 'cia-proc-availability',
      name: 'Process Availability Disruption',
      description: 'Resource exhaustion or unhandled failures could make this process unavailable.',
      category: 'Availability',
      appliesTo: ['element'],
    },
  },

  // Data Store: Confidentiality, Integrity, Availability
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation: 'Encrypt stored data at rest and restrict read permissions to least privilege.',
    rule: {
      id: 'cia-ds-confidentiality',
      name: 'Data Store Confidentiality Exposure',
      description: 'Stored records could be read by unauthorized users or services.',
      category: 'Confidentiality',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation: 'Enforce write permissions, integrity checks, and auditable mutations.',
    rule: {
      id: 'cia-ds-integrity',
      name: 'Data Store Integrity Risk',
      description: 'Stored data could be unauthorizedly modified or deleted.',
      category: 'Integrity',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation: 'Use connection pooling, backups, and capacity monitoring.',
    rule: {
      id: 'cia-ds-availability',
      name: 'Data Store Availability Disruption',
      description: 'Downtime, lock contention, or storage exhaustion could block access to stored data.',
      category: 'Availability',
      appliesTo: ['element'],
    },
  },

  // Data Flow: Confidentiality, Integrity, Availability
  {
    targetType: 'dataFlow',
    defaultPriority: 'medium',
    mitigation: 'Encrypt traffic in transit (e.g., TLS) and avoid sensitive data in URLs.',
    rule: {
      id: 'cia-df-confidentiality',
      name: 'Data Flow Confidentiality Exposure',
      description: 'Data in transit along this flow could be intercepted or eavesdropped on.',
      category: 'Confidentiality',
      appliesTo: ['dataFlow'],
    },
  },
  {
    targetType: 'dataFlow',
    defaultPriority: 'medium',
    mitigation: 'Use authenticated channels and integrity verification on transmitted payloads.',
    rule: {
      id: 'cia-df-integrity',
      name: 'Data Flow Integrity Risk',
      description: 'Messages crossing this flow could be altered, replayed, or injected in transit.',
      category: 'Integrity',
      appliesTo: ['dataFlow'],
    },
  },
  {
    targetType: 'dataFlow',
    defaultPriority: 'medium',
    mitigation: 'Configure timeouts, payload size limits, and bounded retries.',
    rule: {
      id: 'cia-df-availability',
      name: 'Data Flow Availability Disruption',
      description: 'Network congestion, drops, or slow endpoints could disrupt this data flow.',
      category: 'Availability',
      appliesTo: ['dataFlow'],
    },
  },
];

function getCIATargetType(target: DiagramTarget): CIATargetType | null {
    if (target.kind === 'element') {
        return target.item.type;
    }
    if (target.kind === 'dataFlow') {
        return 'dataFlow';
    }
    return null;
}

export const ciaMethodology: Methodology = {
    id: 'cia',
    name: 'CIA Triad Threat Modeling',
    version: '1.0.0',
    kind: 'methodology',
    permissions: [],
    categories: CIA_CATEGORIES,
    rules: CIA_RULE_DEFINITIONS.map((def) => def.rule),

    evaluate(target: DiagramTarget, _context: EvaluationContext): ThreatDraft[] {
        if (!_context.project) {
          return [];
        }
    
        const targetType = getCIATargetType(target);
        if (!targetType) {
          return [];
        }
    
        const itemName = target.item.name;
    
        return CIA_RULE_DEFINITIONS.filter((def) => def.targetType === targetType).map((def) => ({
          ruleId: def.rule.id,
          title: `${def.rule.name}: ${itemName}`,
          description: def.rule.description,
          category: def.rule.category,
          priority: def.defaultPriority,
          mitigation: def.mitigation,
        }));
      },
};