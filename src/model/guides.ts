/**
 * The guides of the dynamics curve, moved with the expansions of velocity.
 *
 * A guide of `InsertDynamics` is set on the velocity scale every velocity `Modify` with `points`
 * has expanded, so it moves with that scale when such a call comes or goes.
 */
import type { Call } from './Work';
import { expansion, inverseExpansion, type ExpansionPoint } from '../fitting/expansion';

/** What of an expansion of velocity a guide can be moved by. */
interface VelocityExpansion {
    id: string;
    scope: unknown;
    range?: { from: number; to: number };
    points: ExpansionPoint[];
}

const isPoint = (point: unknown): point is ExpansionPoint =>
    Array.isArray(point) && point.length === 2 && point.every((v) => typeof v === 'number');

/**
 * The call as an expansion a guide can follow, or `null`: a velocity `Modify` over the score's
 * dates or everything, not over a list of notes.
 */
const velocityExpansion = (call: Call): VelocityExpansion | null => {
    if (call.name !== 'Modify') return null;
    const { aspect, points, noteIDs, pedalIDs, from, to, scope } = call.options;
    if (aspect !== 'velocity' || !Array.isArray(points) || !points.every(isPoint)) return null;
    if (noteIDs !== undefined || pedalIDs !== undefined) return null;
    const range = typeof from === 'number' && typeof to === 'number' ? { from, to } : undefined;
    return { id: call.id, scope: scope ?? 'global', range, points };
};

/** Whether a velocity expansion reaches a guide of a curve in `scope` at `date`. */
const reaches = (expansion: VelocityExpansion, scope: unknown, date: number) =>
    (expansion.scope === 'global' || expansion.scope === scope) &&
    (!expansion.range || (expansion.range.from <= date && date <= expansion.range.to));

/** Whether the call is one that, added or removed, moves guides. */
export const movesGuides = (call: Call): boolean => velocityExpansion(call) !== null;

/** Whether two expansions are the same call saying the same thing. */
const sameExpansion = (a: VelocityExpansion, b: VelocityExpansion): boolean =>
    a.id === b.id &&
    JSON.stringify([a.scope, a.range, a.points]) === JSON.stringify([b.scope, b.range, b.points]);

/**
 * A guide's value moved from the scale one series of expansions drew to the one another draws.
 *
 * The shared prefix is kept, the rest of the old series undone last first, the rest of the new one
 * applied. An expansion that draws no map is skipped; one with no inverse leaves the value as is.
 */
const move = (value: number, was: readonly VelocityExpansion[], is: readonly VelocityExpansion[]): number => {
    let shared = 0;
    while (shared < was.length && shared < is.length && sameExpansion(was[shared], is[shared])) shared++;
    if (shared === was.length && shared === is.length) return value;

    let moved = value;
    for (const { points } of was.slice(shared).reverse()) {
        if (!expansion(points)) continue;
        const back = inverseExpansion(points);
        if (!back) return value;
        moved = back(moved);
    }
    for (const { points } of is.slice(shared)) moved = expansion(points)?.(moved) ?? moved;
    return moved;
};

/**
 * `after`, with the guides of every `InsertDynamics` call moved from the scale the
 * velocity expansions of `before` drew to the one those of `after` draw.
 *
 * A call whose guides do not move is returned by reference, and `before` is left unchanged.
 */
export const followExpansions = (before: readonly Call[], after: readonly Call[]): Call[] => {
    const was = before.map(velocityExpansion).filter((e): e is VelocityExpansion => e !== null);
    const is = after.map(velocityExpansion).filter((e): e is VelocityExpansion => e !== null);

    return after.map((call) => {
        if (call.name !== 'InsertDynamics') return call;
        const guides = call.options.guides;
        if (!(guides instanceof Map) || guides.size === 0) return call;
        const scope = call.options.scope ?? 'global';

        let changed = false;
        const moved = new Map<unknown, unknown>();
        for (const [date, value] of guides as Map<unknown, unknown>) {
            if (typeof date !== 'number' || typeof value !== 'number') {
                moved.set(date, value);
                continue;
            }
            const next = move(
                value,
                was.filter((e) => reaches(e, scope, date)),
                is.filter((e) => reaches(e, scope, date)),
            );
            if (next !== value) changed = true;
            moved.set(date, next);
        }
        return changed ? { ...call, options: { ...call.options, guides: moved } } : call;
    });
};
