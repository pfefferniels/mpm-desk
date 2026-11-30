/**
 * The roll a take is read against: the recording as played, with the document's own corrections
 * of it applied, the score positions of the notes it plays, its pedalling, chords and bars.
 *
 * "As played" is the alignment as loaded with the calls that edit the recording run over it, and
 * nothing else: which voice a note is in, which reading is preferred, and the corrections of
 * velocity, timing and pedalling. That is the recording the other desks fit to, and what the
 * take's calls are fitted to has to be the same, or a tempo read off the voice would be laid on
 * a clock the chain does not have.
 */
import type { Alignment } from '../alignment';
import { buildChain } from '../chain';
import { createMpm } from '../instructions/index';
import type { Call } from '../../model/Work';
import { groupBy } from './math';
import { QUARTER, type Midi, type Seconds, type Ticks } from './units';

export interface RollNote {
    /** The written note's `xml:id`. */
    readonly id: string;
    readonly pitch: Midi;
    /** The written note's position and length. */
    readonly date: Ticks;
    readonly duration: Ticks;
    /** When the roll plays it, in seconds from its first note. */
    readonly onset: Seconds;
    readonly end: Seconds;
    readonly velocity: Midi;
}

/** A pedal held from `onset` to `end`. */
export interface Press {
    readonly kind: 'sustain' | 'soft';
    readonly onset: Seconds;
    readonly end: Seconds;
}

/** The notes written at one date, in the order they sound. */
export interface Chord {
    readonly date: Ticks;
    readonly notes: readonly RollNote[];
    /** When its first and its last note sound. */
    readonly first: Seconds;
    readonly last: Seconds;
    /**
     * The velocity the dynamics are fitted to: the mean of its notes, or for a spread chord the
     * loudest, the way up to it being the spread's dynamics gradient.
     */
    readonly velocity: number;
}

export interface Bar {
    /** Counted from 1 through the piece as played, the repeat written out; an upbeat is bar 0. */
    readonly number: number;
    readonly date: Ticks;
    readonly length: Ticks;
}

export interface Roll {
    readonly notes: readonly RollNote[];
    readonly chords: readonly Chord[];
    readonly presses: readonly Press[];
    readonly bars: readonly Bar[];
    readonly end: Ticks;
}

export class RollError extends Error {
    override name = 'RollError';
}

/** A chord whose first and last notes sound at least this far apart is spread. */
export const SPREAD: Seconds = 0.03;

/** The calls that edit the recording itself, in the order the chain runs them. */
const GROUND = new Set(['ProcessVoices', 'MakeChoice', 'CorrectPedal', 'Modify']);

/** Runs `work` with the console quiet: the transformers report on the console as they go. */
const silently = <T>(work: () => T): T => {
    const { log, warn, error } = console;
    console.log = console.warn = console.error = () => undefined;
    try {
        return work();
    } finally {
        Object.assign(console, { log, warn, error });
    }
};

/**
 * The recording as played: the alignment as loaded, with the calls of the document that edit the
 * recording run over a copy of it. Needs the transformer registry (`transformers/Order`).
 */
export function playedOf(pristine: Alignment, calls: readonly Call[]): Alignment {
    const played = pristine.deepClone();
    const mpm = createMpm();
    const ground = buildChain(calls.filter((call) => GROUND.has(call.name))).transformers.filter((transformer) =>
        GROUND.has(transformer.name),
    );
    silently(() => {
        for (const transformer of ground) transformer.run(played, mpm);
    });
    return played;
}

/** The roll of a recording on one reading. */
export function rollOf(played: Alignment): Roll {
    if (played.unchosenNotes() > 0) throw new RollError('the recording still stands on more than one reading');
    const timed = played.allNotes.filter(
        (note) => Number.isFinite(note['milliseconds.date']) && Number.isFinite(note['milliseconds.date.end']),
    );
    if (timed.length === 0) throw new RollError('no recorded note is aligned with the score');
    const first = Math.min(...timed.map((note) => note['milliseconds.date']));
    const seconds = (ms: number): Seconds => (ms - first) / 1000;

    const notes: RollNote[] = timed
        .map((note) => ({
            id: note['xml:id'],
            pitch: note['midi.pitch'],
            date: note.date,
            duration: note.duration,
            onset: seconds(note['milliseconds.date']),
            end: seconds(note['milliseconds.date.end']),
            velocity: note.velocity,
        }))
        .sort((a, b) => a.onset - b.onset);
    const presses: Press[] = played.pedals
        .filter((pedal) => Number.isFinite(pedal['milliseconds.date']))
        .map((pedal) => ({
            kind: pedal.type,
            onset: seconds(pedal['milliseconds.date']),
            end: seconds(pedal['milliseconds.date.end']),
        }))
        .sort((a, b) => a.onset - b.onset);

    // bars by the time signatures; a first bar shorter than the next is an upbeat, bar 0
    const signatures = played.timeSignatures
        .map((t) => ({ date: t.date, length: (t.numerator * 4 * QUARTER) / t.denominator }))
        .filter((t) => t.length > 0)
        .sort((x, y) => x.date - y.date);
    if (signatures.length === 0) signatures.push({ date: 0, length: 4 * QUARTER });
    const end = played.end;
    const bars: Bar[] = [];
    const upbeat = signatures.length > 1 && signatures[1].date - signatures[0].date < signatures[1].length;
    for (let date = signatures[0].date; date < end; ) {
        const signature = signatures.findLast((t) => t.date <= date) ?? signatures[0];
        const next = signatures.find((t) => t.date > date);
        const length = Math.min(signature.length, (next?.date ?? Infinity) - date);
        bars.push({ number: bars.length + (upbeat ? 0 : 1), date, length });
        date += length;
    }
    return { notes, chords: chordsOf(notes), presses, bars, end };
}

/** The notes grouped by date into chords, in score order. */
function chordsOf(notes: readonly RollNote[]): Chord[] {
    return [...groupBy(notes, (n) => n.date)]
        .map(
            ([date, members]): Chord => ({
                date,
                notes: members,
                first: members[0].onset,
                last: members[members.length - 1].onset,
                velocity:
                    members[members.length - 1].onset - members[0].onset >= SPREAD
                        ? Math.max(...members.map((n) => n.velocity))
                        : members.reduce((sum, n) => sum + n.velocity, 0) / members.length,
            }),
        )
        .sort((a, b) => a.date - b.date);
}

/**
 * When the roll is at a score position: linear between the chords' first notes, extrapolated from
 * the nearest two beyond the ends.
 */
export function timeAt(roll: Roll, date: Ticks): Seconds {
    const c = roll.chords;
    let i = 0;
    while (i + 2 < c.length && c[i + 1].date <= date) i++;
    const a = c[i];
    const b = c[i + 1];
    return a.first + ((date - a.date) / (b.date - a.date)) * (b.first - a.first);
}

/** The score position the roll is at at a time: the inverse of `timeAt`. */
export function dateAt(roll: Roll, time: Seconds): Ticks {
    const c = roll.chords;
    let i = 0;
    while (i + 2 < c.length && c[i + 1].first <= time) i++;
    const a = c[i];
    const b = c[i + 1];
    if (b.first === a.first) return a.date;
    return a.date + ((time - a.first) / (b.first - a.first)) * (b.date - a.date);
}

/** A stretch of whole bars, `firstBar` to `lastBar` (counted from 1), and its score range. */
export interface Section {
    readonly firstBar: number;
    readonly lastBar: number;
    readonly from: Ticks;
    readonly to: Ticks;
}

export function sectionOf(roll: Roll, firstBar: number, lastBar: number): Section {
    const first = roll.bars.find((b) => b.number === firstBar);
    const last = roll.bars.find((b) => b.number === lastBar);
    if (!first || !last || lastBar < firstBar) throw new RollError(`no bars ${firstBar} to ${lastBar}`);
    // an upbeat belongs to bar 1
    const upbeat = roll.bars.find((b) => b.number === 0);
    return {
        firstBar,
        lastBar,
        from: firstBar === 1 && upbeat ? upbeat.date : first.date,
        to: last.date + last.length,
    };
}
