import type { Step } from '../../fitting/description/expand';
import type { Remark } from './document';

/**
 * Which side of the work a remark is on, as far as which desks show it.
 *
 * - **The base text**: which reading is taken, and what the roll scan read wrong. Base Text and
 *   the corrections desk.
 * - **The interpretation**: what the pianist made of that text. Every other desk.
 *
 * A remark holds no such thing. It is read off what the remark came to: the steps the expert made
 * of it and the calls made by hand it points to. So nothing is asked of the reader when a remark
 * is made, and a remark whose steps change sides goes with them.
 */
export type Side = 'text' | 'interpretation';

/** Which remarks are shown: those on one side, or all of them. */
export type RemarkFilter = Side | 'all';

/** What the reader is told a side is. */
export const SIDE_NAMES: Readonly<Record<Side, string>> = {
    text: 'the base text',
    interpretation: 'the interpretation',
};

/**
 * The calls that settle the base text: a reading taken, and a correction to the recording, of a
 * note or of a pedal. Every other call a remark comes to is interpretation.
 */
export const TEXT_CALLS: ReadonlySet<string> = new Set(['MakeChoice', 'Modify', 'CorrectPedal']);

const sideOfCall = (name: string): Side => (TEXT_CALLS.has(name) ? 'text' : 'interpretation');

/** The names of the calls a step makes: its own, or for a `Repeat` the call it repeats. */
const namesOf = (step: Step): string[] => {
    const repeated = step.options['call'] as Partial<Step> | undefined;
    return step.name === 'Repeat' && typeof repeated?.name === 'string' ? [repeated.name] : [step.name];
};

/**
 * The sides a remark is on: one, both where its steps or calls are of both, or neither while
 * nothing has come of it yet.
 *
 * @param nameOf the name of a call the remark points to, by its id; undefined for one the
 * document no longer holds.
 */
export const sidesOf = (
    remark: Pick<Remark, 'steps' | 'pointsTo'>,
    nameOf: (id: string) => string | undefined,
): ReadonlySet<Side> =>
    new Set([
        ...remark.steps.flatMap(namesOf),
        ...remark.pointsTo.flatMap((id) => nameOf(id) ?? []),
    ].map(sideOfCall));

/**
 * Whether a remark on these sides is shown under a filter.
 *
 * A remark on neither side is shown under any: it is words nothing has come of yet, being read
 * by the expert or waiting for calls to be pointed to, and would otherwise vanish as it is said.
 */
export const passes = (filter: RemarkFilter, sides: ReadonlySet<Side>): boolean =>
    filter === 'all' || sides.size === 0 || sides.has(filter);
