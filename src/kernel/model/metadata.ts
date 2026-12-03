import type { Project } from '@kernel/contracts';

/**
 * The editable "about this model" fields of a project (FR 1).
 * They live on `Project` itself, so they are part of the saved JSON.
 */
export type ProjectMetadata = Pick<Project, 'title' | 'owner' | 'description' | 'reviewers'>;

export const DEFAULT_TITLE = 'Untitled threat model';

export type MetadataResult = { ok: true; value: Partial<ProjectMetadata> } | { ok: false; error: string };

/** "Ada, Grace; Linus" or one per line -> ['Ada', 'Grace', 'Linus']. Trims, drops blanks and duplicates. */
export function parseReviewers(text: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of text.split(/[,;\n]/)) {
        const name = raw.trim();
        const key = name.toLowerCase();
        if (name === '' || seen.has(key)) continue;
        seen.add(key);
        out.push(name);
    }
    return out;
}

export function formatReviewers(reviewers: readonly string[]): string {
    return reviewers.join(', ');
}

/**
 * Trims text fields, cleans the reviewer list and rejects a blank title.
 * Only keys present in `patch` are checked and returned.
 */
export function normalizeMetadataPatch(patch: Partial<ProjectMetadata>): MetadataResult {
    const value: Partial<ProjectMetadata> = {};
    if (patch.title !== undefined) {
        const title = patch.title.trim();
        if (title === '') return { ok: false, error: 'Title is required.' };
        value.title = title;
    }
    if (patch.owner !== undefined) value.owner = patch.owner.trim();
    if (patch.description !== undefined) value.description = patch.description.trim();
    if (patch.reviewers !== undefined) value.reviewers = parseReviewers(patch.reviewers.join('\n'));
    return { ok: true, value };
}

/** True when applying `patch` to `project` would change nothing. */
export function isMetadataUnchanged(project: ProjectMetadata, patch: Partial<ProjectMetadata>): boolean {
    return (Object.keys(patch) as Array<keyof ProjectMetadata>).every((key) => {
        const next = patch[key];
        const current = project[key];
        return Array.isArray(next) || Array.isArray(current)
            ? JSON.stringify(next) === JSON.stringify(current)
            : next === current;
    });
}
