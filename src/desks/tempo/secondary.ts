/** What the tempo desk keeps in the work file, divided by the scope it was measured in. */
import type { Scope } from '../../fitting/instructions/index';
import type { DrawnLine, TempoSegment } from './Tempo';

/**
 * The onset, in seconds, of a date the recording does not sound: the second half of a segment
 * the user split.
 */
export interface SilentOnset {
    date: number;
    onset: number;
}

/** What the desk keeps for one scope. */
export interface TempoScopeData {
    tempoCluster?: TempoSegment[];
    silentOnsets?: SilentOnset[];
    drawnLines?: DrawnLine[];
}

/**
 * The desk's whole bag.
 *
 * A bag without `byScope` holds one `TempoScopeData` directly, which {@link scopeData} reads as
 * the global scope's; {@link withScopeData} writes the divided shape.
 */
export interface TempoSecondaryData extends TempoScopeData {
    byScope?: Record<string, TempoScopeData>;
}

/** A `Scope` as a JSON object key. */
const scopeKey = (scope: Scope): string => (scope === 'global' ? 'global' : String(scope));

const isUndivided = (data: TempoSecondaryData): boolean =>
    data.tempoCluster !== undefined ||
    data.silentOnsets !== undefined ||
    data.drawnLines !== undefined;

const divided = (data: TempoSecondaryData | undefined): Record<string, TempoScopeData> => {
    if (!data) return {};
    if (data.byScope) return data.byScope;
    if (!isUndivided(data)) return {};
    return {
        global: {
            tempoCluster: data.tempoCluster,
            silentOnsets: data.silentOnsets,
            drawnLines: data.drawnLines,
        },
    };
};

/** What this scope has stored, or nothing. */
export const scopeData = (
    data: TempoSecondaryData | undefined,
    scope: Scope,
): TempoScopeData => divided(data)[scopeKey(scope)] ?? {};

/** The bag with one scope's entry updated, in the divided shape whatever shape it arrived in. */
export const withScopeData = (
    data: TempoSecondaryData | undefined,
    scope: Scope,
    update: TempoScopeData,
): TempoSecondaryData => {
    const byScope = divided(data);
    const key = scopeKey(scope);
    return { byScope: { ...byScope, [key]: { ...byScope[key], ...update } } };
};
