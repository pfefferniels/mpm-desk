import type { Step } from '../../fitting/description/expand';
import type { Remark } from './document';

/** Which side of the work a remark is on: the base text, or the interpretation. */
type Side = 'text' | 'interpretation';

/** The calls that settle the base text: readings taken, and note and pedal corrections. */
export const TEXT_CALLS: ReadonlySet<string> = new Set(['MakeChoice', 'Modify', 'CorrectPedal']);

const sideOfCall = (name: string): Side => (TEXT_CALLS.has(name) ? 'text' : 'interpretation');

/** The names of the calls a step makes: its own, or for a `Repeat` the call it repeats. */
const namesOf = (step: Step): string[] => {
    const repeated = step.options['call'] as Partial<Step> | undefined;
    return step.name === 'Repeat' && typeof repeated?.name === 'string' ? [repeated.name] : [step.name];
};

/**
 * The sides a remark is on: one, both, or neither while nothing has come of it yet. `nameOf`
 * gives a pointed call's name, or undefined for one the document no longer holds.
 */
export const sidesOf = (
    remark: Pick<Remark, 'steps' | 'pointsTo'>,
    nameOf: (id: string) => string | undefined,
): ReadonlySet<Side> =>
    new Set([
        ...remark.steps.flatMap(namesOf),
        ...remark.pointsTo.flatMap((id) => nameOf(id) ?? []),
    ].map(sideOfCall));

/** Whether a remark on `sides` is shown where `side` is; one on neither side shows everywhere. */
export const passes = (side: Side, sides: ReadonlySet<Side>): boolean => sides.size === 0 || sides.has(side);
