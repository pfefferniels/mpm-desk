import { isCallOf } from '../../fitting/calls';
import type { Scope } from '../../fitting/instructions/index';
import { isExpansion } from '../../fitting/transformers/modification/Modify';
import type { Call } from '../../model/Work';

/** Which plot a correction is drawn on, and so in which list it stands. */
export type CorrectionPlot = 'velocity' | 'timing';

/**
 * One correction the document holds, in words: what the corrections desk lists.
 *
 * Read off the call alone. The list says what was asked, the plot what came of it — the ringed
 * events once the call is selected — and the two are allowed to differ, as a selector naming notes
 * a choice has since set aside reaches nothing.
 */
export interface Correction {
    call: Call;
    plot: CorrectionPlot;
    /** What it does: `+5 velocity`, `−30 ms onset`, `Expand velocity 35 → 20, 54 → 46`. */
    what: string;
    /** What it reaches: `3 notes`, `ticks 1440–2880`, `every note`, `pedal soft-0`. */
    about: string;
    /**
     * The scope it was made on, where that is not the one on the picker: `all parts` for a global
     * call seen from a part, `Part 2` for a part's call seen from the whole piece.
     */
    scope?: string;
    /**
     * How the desk edits it: the points of an expansion or the amount of a shift, typed in.
     * Absent for a pedal's line, which is redrawn on the roll rather than typed.
     */
    edit?: 'points' | 'change';
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${String(n)}`;

const count = (n: number, what: string) => `${String(n)} ${what}${n === 1 ? '' : 's'}`;

/** Two decimals at most, which is as fine as anything on either plot can be read. */
const shown = (n: number) => String(Math.round(n * 100) / 100);

const UNIT = { velocity: '', onset: ' ms', duration: ' ms' } as const;

/** The scope as the part picker names it, where no part has a name of its own. */
const scopeName = (scope: Scope) => (scope === 'global' ? 'all parts' : `Part ${String(scope + 1)}`);

/** Whether a call made on `scope` reaches what the desk shows on `part`. */
const reaches = (scope: Scope, part: Scope) =>
    scope === 'global' || part === 'global' || scope === part;

/**
 * The correction a call is, or `undefined` for a call this desk does not make.
 *
 * @param part the scope on the picker, which a call is said against.
 */
const describeCorrection = (call: Call, part: Scope): Correction | undefined => {
    if (isCallOf('CorrectPedal')(call)) {
        const options = call.options;
        if ('remove' in options)
            return { call, plot: 'timing', what: 'Remove a press', about: `pedal ${options.pedal}` };
        if ('onsetMs' in options && typeof options.onsetMs === 'number')
            return {
                call,
                plot: 'timing',
                what: `Add a ${String(options.type)} press`,
                about: `at ${(options.onsetMs / 1000).toFixed(2)} s`,
            };
        return { call, plot: 'timing', what: 'Redraw a pedal line', about: `pedal ${options.pedal}` };
    }

    if (!isCallOf('Modify')(call)) return undefined;
    const options = call.options;
    const scope: Scope = options.scope ?? 'global';
    const unit = UNIT[options.aspect];

    const what = isExpansion(options)
        ? `Expand ${options.aspect} ${options.points
              .map(([from, to]) => `${shown(from)} → ${shown(to)}`)
              .join(', ')}${unit}`
        : `${signed(options.change)}${unit} ${options.aspect}`;

    const about =
        Array.isArray(options.noteIDs)
            ? count(options.noteIDs.length, 'note')
            : Array.isArray(options.pedalIDs)
              ? count(options.pedalIDs.length, 'pedal')
              : options.from !== undefined && options.to !== undefined
                ? options.from === options.to
                    ? `tick ${String(options.from)}`
                    : `ticks ${String(options.from)}–${String(options.to)}`
                : options.aspect !== 'velocity' && scope === 'global'
                  ? 'every note and pedal'
                  : 'every note';

    return {
        call,
        plot: options.aspect === 'velocity' ? 'velocity' : 'timing',
        what,
        about,
        ...(scope !== part && { scope: scopeName(scope) }),
        edit: isExpansion(options) ? 'points' : 'change',
    };
};

/**
 * The corrections that reach what the desk shows on `part`, in the order the chain runs them:
 * the pedal lines, then the expansions, then the shifts — each kind as the file has it.
 *
 * A press belongs to no part, so a correction of one reaches every scope.
 */
export const correctionsOf = (calls: readonly Call[], part: Scope): Correction[] => {
    const scopeOf = (call: Call) => (call.options.scope as Scope | undefined) ?? 'global';
    const all = calls
        .map((call) => describeCorrection(call, part))
        .filter((correction): correction is Correction => correction !== undefined)
        .filter(({ call }) => call.name !== 'Modify' || reaches(scopeOf(call), part));

    const rank = ({ call, edit }: Correction) =>
        call.name === 'CorrectPedal' ? 0 : edit === 'points' ? 1 : 2;
    // `sort` is stable, so each kind keeps the file's order.
    return all.sort((a, b) => rank(a) - rank(b));
};
