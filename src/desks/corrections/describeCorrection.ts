import { isCallOf } from '../../fitting/calls';
import type { Scope } from '../../fitting/instructions/index';
import { isExpansion } from '../../fitting/transformers/modification/Modify';
import type { Call } from '../../model/Work';
import type { Plot } from '../PlotSwitch';
import { selectorWords } from '../selection';

/**
 * One correction the document holds, in words: what the corrections desk lists.
 *
 * Read off the call alone. The list says what was asked, the plot what came of it — the ringed
 * events once the call is selected — and the two are allowed to differ, as a selector naming notes
 * a choice has since set aside reaches nothing.
 */
export interface Correction {
    call: Call;
    /** Which plot it is drawn on, and so in which list it stands. */
    plot: Plot;
    /** What it does to what: `+5 velocity on 3 notes`, `Expand velocity 35 → 20, 54 → 46 on every note`. */
    said: string;
    /**
     * The same, where the plot already says which property: `+5`, `−30 ms`, `35 → 20, 54 → 46`.
     * What the velocity plot writes on a correction's mark.
     */
    amount: string;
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

/** A correction in words, with the scope it was made on: `-6 velocity on 1 note in Part 2`. */
export const saidOf = ({ said, scope }: Correction) => `${said}${scope ? ` in ${scope}` : ''}`;

/** What editing a correction does, as a button or menu entry says it. */
export const editLabel = (edit: 'points' | 'change') => (edit === 'points' ? 'Edit points' : 'Edit amount');

const signed = (n: number) => `${n > 0 ? '+' : ''}${String(n)}`;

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
        const correction = (what: string, about: string, said: string): Correction => ({
            call,
            plot: 'timing',
            said,
            amount: what,
            about,
        });
        const pedal = `pedal ${options.pedal}`;
        if ('remove' in options) return correction('Remove a press', pedal, `Remove ${pedal}`);
        if ('onsetMs' in options && typeof options.onsetMs === 'number') {
            const what = `Add a ${String(options.type)} press`;
            const at = `at ${(options.onsetMs / 1000).toFixed(2)} s`;
            return correction(what, at, `${what} ${at}`);
        }
        return correction('Redraw a pedal line', pedal, `Redraw ${pedal}`);
    }

    if (!isCallOf('Modify')(call)) return undefined;
    const options = call.options;
    const scope: Scope = options.scope ?? 'global';
    const unit = UNIT[options.aspect];

    const amount = isExpansion(options)
        ? `${options.points.map(([from, to]) => `${shown(from)} → ${shown(to)}`).join(', ')}${unit}`
        : `${signed(options.change)}${unit}`;
    const what = isExpansion(options)
        ? `Expand ${options.aspect} ${amount}`
        : `${amount} ${options.aspect}`;

    const about =
        selectorWords(options) ??
        (options.aspect !== 'velocity' && scope === 'global' ? 'every note and pedal' : 'every note');

    return {
        call,
        plot: options.aspect === 'velocity' ? 'velocity' : 'timing',
        said: `${what} on ${about}`,
        amount,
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
