import type { DiagramTarget, EvaluationContext, Methodology, ThreatDraft } from '../contracts';

/**
 * Stand-in STRIDE pack until R2 lands. Used so Refresh suggestions works in the prototype
 * (issue #23: build against a mocked methodology / T1 first).
 */
export function createMockStrideMethodology(): Methodology {
    return {
        id: 'stride',
        name: 'STRIDE (mock)',
        version: '0.1.0',
        kind: 'methodology',
        permissions: [{ type: 'model', access: 'read' }],
        categories: ['Spoofing', 'Tampering', 'Repudiation', 'Information Disclosure', 'Denial of Service', 'Elevation of Privilege'],
        rules: [
            {
                id: 'mock-spoof-process',
                name: 'Spoof process',
                description: 'A process may be impersonated.',
                category: 'Spoofing',
                appliesTo: ['element'],
            },
            {
                id: 'mock-tamper-store',
                name: 'Tamper data store',
                description: 'Stored data may be altered.',
                category: 'Tampering',
                appliesTo: ['element'],
            },
            {
                id: 'mock-info-flow',
                name: 'Disclose on flow',
                description: 'Data on a flow may be observed.',
                category: 'Information Disclosure',
                appliesTo: ['dataFlow'],
            },
        ],
        evaluate(target: DiagramTarget, context: EvaluationContext): ThreatDraft[] {
            void context;
            if (target.kind === 'element' && target.item.type === 'process') {
                return [
                    {
                        ruleId: 'mock-spoof-process',
                        title: `Spoofing of ${target.item.name}`,
                        description: `An attacker may impersonate ${target.item.name}.`,
                        category: 'Spoofing',
                        priority: 'high',
                    },
                ];
            }
            if (target.kind === 'element' && target.item.type === 'dataStore') {
                const encrypted = target.item.properties.encrypted === true;
                if (!encrypted) {
                    return [
                        {
                            ruleId: 'mock-tamper-store',
                            title: `Tampering of ${target.item.name}`,
                            description: `${target.item.name} is not marked encrypted and may be altered.`,
                            category: 'Tampering',
                            priority: 'medium',
                        },
                    ];
                }
            }
            if (target.kind === 'dataFlow') {
                return [
                    {
                        ruleId: 'mock-info-flow',
                        title: `Disclosure on ${target.item.name}`,
                        description: `Traffic on ${target.item.name} may be observed in transit.`,
                        category: 'Information Disclosure',
                        priority: 'low',
                    },
                ];
            }
            return [];
        },
    };
}
