import type { ElementType, Properties } from '@kernel/contracts';

/**
 * The type-specific attributes the properties panel offers, stored in `Element.properties`.
 *
 * The keys are the contract with methodology rules (a rule matches on e.g. `encrypted === false`),
 * so treat them as public: rename one and rules that match on it silently stop firing.
 *
 * Every attribute is a yes/no question. An attribute the user has never touched is *absent*
 * from `properties` ("unknown"); once they tick or untick it, it is stored as `true` / `false`.
 * Properties that are not listed here (e.g. from a hand-edited file) are left alone.
 */
export interface AttributeDef {
    key: string;
    label: string;
}

export const ELEMENT_ATTRIBUTES: Record<ElementType, ReadonlyArray<AttributeDef>> = {
    process: [
        { key: 'authenticated', label: 'Authenticates callers' },
        { key: 'validatesInput', label: 'Validates input' },
        { key: 'logsActivity', label: 'Logs activity' },
    ],
    dataStore: [
        { key: 'storesSensitiveData', label: 'Stores sensitive data' },
        { key: 'encrypted', label: 'Encrypted at rest' },
        { key: 'accessControlled', label: 'Access controlled' },
    ],
    externalEntity: [
        { key: 'thirdParty', label: 'Third party' },
        { key: 'trusted', label: 'Trusted' },
    ],
};

/** `properties` with one attribute set. Returns a new object; never mutates. */
export function withAttribute(properties: Properties, key: string, value: boolean): Properties {
    return { ...properties, [key]: value };
}

/** True only when the attribute is explicitly `true`. Absent and `false` both read as unticked. */
export function isChecked(properties: Properties, key: string): boolean {
    return properties[key] === true;
}