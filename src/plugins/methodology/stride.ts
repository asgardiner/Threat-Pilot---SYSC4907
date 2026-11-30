import type {
  DiagramTarget,
  EvaluationContext,
  Methodology,
  MethodologyRule,
  Priority,
  ThreatDraft,
} from '../../kernel/contracts';

type StrideTargetType = 'externalEntity' | 'process' | 'dataStore' | 'dataFlow';

interface StrideRuleDefinition {
  targetType: StrideTargetType;
  defaultPriority: Priority;
  mitigation: string;
  rule: MethodologyRule;
}

const STRIDE_CATEGORIES = [
  'Spoofing',
  'Tampering',
  'Repudiation',
  'Information Disclosure',
  'Denial of Service',
  'Elevation of Privilege',
];

const STRIDE_RULE_DEFINITIONS: StrideRuleDefinition[] = [
  // External Entity: S, R
  {
    targetType: 'externalEntity',
    defaultPriority: 'medium',
    mitigation:
      'Require strong authentication (such as OIDC, mTLS, or signed tokens) and verify identity claims on every request.',
    rule: {
      id: 'stride-ee-spoofing',
      name: 'External Entity Spoofing',
      description:
        'An attacker could impersonate this external actor or client when interacting with the system.',
      category: 'Spoofing',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'externalEntity',
    defaultPriority: 'medium',
    mitigation:
      'Record authenticated actor identities, timestamps, and request correlation IDs in trustworthy, tamper-evident audit logs.',
    rule: {
      id: 'stride-ee-repudiation',
      name: 'External Entity Repudiation',
      description:
        'An external actor could dispute having initiated a request or action if sufficient, trustworthy audit evidence is unavailable.',
      category: 'Repudiation',
      appliesTo: ['element'],
    },
  },

  // Process: S, T, R, I, D, E (6 rules)
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation:
      'Authenticate callers centrally before processing requests and reject unauthenticated or invalid credentials.',
    rule: {
      id: 'stride-proc-spoofing',
      name: 'Process Spoofing',
      description:
        'This process could accept forged or unverified caller identity if authentication checks are missing or bypassed.',
      category: 'Spoofing',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation:
      'Validate and sanitize all inputs against strict schemas and protect process configuration and runtime state.',
    rule: {
      id: 'stride-proc-tampering',
      name: 'Process Tampering',
      description:
        'Untrusted input or unauthorized modifications could alter the process state, configuration, or execution flow.',
      category: 'Tampering',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation:
      'Emit structured audit logs recording actor identity, action, target resource ID, and UTC timestamp.',
    rule: {
      id: 'stride-proc-repudiation',
      name: 'Process Repudiation',
      description:
        'Security-relevant operations executed by this process could lack sufficient audit evidence to establish accountability.',
      category: 'Repudiation',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation:
      'Enforce least-privilege responses, redact secrets and sensitive fields from logs, and return generic error messages externally.',
    rule: {
      id: 'stride-proc-info-disclosure',
      name: 'Process Information Disclosure',
      description:
        'Sensitive data, credentials, or internal error details could leak through responses, logs, or error output.',
      category: 'Information Disclosure',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation:
      'Apply rate limiting, request payload limits, execution timeouts, and graceful degradation under heavy load.',
    rule: {
      id: 'stride-proc-dos',
      name: 'Process Denial of Service',
      description:
        'Excessive traffic, oversized payloads, or unhandled faults could exhaust resources and degrade or crash this process.',
      category: 'Denial of Service',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'process',
    defaultPriority: 'medium',
    mitigation:
      'Enforce explicit authorization (RBAC/ABAC and resource ownership checks) on every privileged operation.',
    rule: {
      id: 'stride-proc-elevation',
      name: 'Process Elevation of Privilege',
      description:
        'A lower-privilege caller could gain elevated permissions or bypass access controls within this process.',
      category: 'Elevation of Privilege',
      appliesTo: ['element'],
    },
  },

  // Data Store: T, R, I, D (4 rules)
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation:
      'Restrict write access using least privilege, enforce schema/integrity constraints, and monitor unauthorized mutations.',
    rule: {
      id: 'stride-ds-tampering',
      name: 'Data Store Tampering',
      description:
        'Stored records, files, or configuration in this data store could be altered or deleted without authorization.',
      category: 'Tampering',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation:
      'Enable database or storage audit logging for reads and writes on sensitive tables and records.',
    rule: {
      id: 'stride-ds-repudiation',
      name: 'Data Store Repudiation',
      description:
        'Modifications or access to stored data could be disputed if audit logs do not provide sufficient, trustworthy evidence of activity.',
      category: 'Repudiation',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation:
      'Enable encryption at rest with managed keys, restrict network exposure, and enforce least-privilege read access.',
    rule: {
      id: 'stride-ds-info-disclosure',
      name: 'Data Store Information Disclosure',
      description:
        'Stored data or backups could be exposed due to overly broad read permissions or missing encryption at rest.',
      category: 'Information Disclosure',
      appliesTo: ['element'],
    },
  },
  {
    targetType: 'dataStore',
    defaultPriority: 'medium',
    mitigation:
      'Configure connection pooling, query timeouts, proper indexing, and storage capacity monitoring.',
    rule: {
      id: 'stride-ds-dos',
      name: 'Data Store Denial of Service',
      description:
        'Expensive queries, connection exhaustion, or storage saturation could make this data store unavailable.',
      category: 'Denial of Service',
      appliesTo: ['element'],
    },
  },

  // Data Flow: T, I, D (3 rules)
  {
    targetType: 'dataFlow',
    defaultPriority: 'medium',
    mitigation:
      'Protect data in transit with authenticated TLS (TLS 1.2+ or mTLS), message integrity checks, and separate replay protection (such as nonces, timestamps, or sequence numbers) where needed.',
    rule: {
      id: 'stride-df-tampering',
      name: 'Data Flow Tampering',
      description:
        'Data traveling across this flow could be modified or injected in transit, and replay attacks may also be possible since replay protection is a separate concern from integrity checks.',
      category: 'Tampering',
      appliesTo: ['dataFlow'],
    },
  },
  {
    targetType: 'dataFlow',
    defaultPriority: 'medium',
    mitigation:
      'Enforce encrypted transport (TLS), avoid placing sensitive values in URLs or logs, and minimize transmitted data.',
    rule: {
      id: 'stride-df-info-disclosure',
      name: 'Data Flow Information Disclosure',
      description:
        'Sensitive payload data crossing this flow could be intercepted or exposed in transit.',
      category: 'Information Disclosure',
      appliesTo: ['dataFlow'],
    },
  },
  {
    targetType: 'dataFlow',
    defaultPriority: 'medium',
    mitigation:
      'Set connection and read timeouts, limit payload sizes, and use bounded retries with backoff.',
    rule: {
      id: 'stride-df-dos',
      name: 'Data Flow Denial of Service',
      description:
        'Traffic floods, dropped packets, or slow consumers could disrupt communication along this data flow.',
      category: 'Denial of Service',
      appliesTo: ['dataFlow'],
    },
  },
];

function getStrideTargetType(target: DiagramTarget): StrideTargetType | null {
  if (target.kind === 'element') {
    return target.item.type;
  }
  if (target.kind === 'dataFlow') {
    return 'dataFlow';
  }
  return null;
}

export const strideMethodology: Methodology = {
  id: 'stride',
  name: 'STRIDE Threat Modeling',
  version: '1.0.0',
  kind: 'methodology',
  permissions: [],
  categories: STRIDE_CATEGORIES,
  rules: STRIDE_RULE_DEFINITIONS.map((def) => def.rule),

  evaluate(target: DiagramTarget, _context: EvaluationContext): ThreatDraft[] {
    if (!_context.project) {
      return [];
    }

    const targetType = getStrideTargetType(target);
    if (!targetType) {
      return [];
    }

    const itemName = target.item.name;

    return STRIDE_RULE_DEFINITIONS.filter((def) => def.targetType === targetType).map((def) => ({
      ruleId: def.rule.id,
      title: `${def.rule.name}: ${itemName}`,
      description: def.rule.description,
      category: def.rule.category,
      priority: def.defaultPriority,
      mitigation: def.mitigation,
    }));
  },
};