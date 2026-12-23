/** A remark's passage as the MPM renders it, carried onto the recording's clock. */
import type { BroughtOut, Roll, RollNote, Sounded } from '../../../fitting/description/client';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import { pedalled, pressesOf, struck, type Heard } from './hearing';
import { playedFor, playedFrom, soundsOf, timesOf } from './passage';

type Performed = BroughtOut['notes'][number];

interface Laid {
    /** Every note of the rendering, carried as far as the roll carried it. */
    notes: ReadonlyMap<string, Sounded>;
    /** A moment of the rendering's own clock, carried as far as the note struck last before it. */
    moment: (ms: number) => number;
}

/**
 * The rendering `out` carried onto the roll's clock, tempo by tempo, by way of `plain`: the MPM as
 * it stands, which the roll's notes were laid from, on the same clock as `out`.
 */
export const lay = (
    notes: readonly RollNote[],
    plain: readonly Performed[],
    out: readonly Performed[],
): Laid => {
    const plainly = new Map(plain.map((note) => [note.id, note]));
    const performed = new Map(out.map((note) => [note.id, note]));
    const laid = new Map<string, Sounded>();
    const carried: { ms: number; by: number }[] = [];
    for (const note of notes) {
        const sounds = performed.get(note.id);
        const stood = plainly.get(note.id);
        if (!sounds || !stood) continue;
        const by = note.mpm.ms - stood.ms;
        laid.set(note.id, {
            ms: sounds.ms + by,
            msEnd: sounds.msEnd + by,
            velocity: sounds.velocity,
        });
        carried.push({ ms: sounds.ms, by });
    }
    carried.sort((a, b) => a.ms - b.ms);
    return {
        notes: laid,
        moment: (ms) => ms + ((carried.findLast((note) => note.ms <= ms) ?? carried[0])?.by ?? 0),
    };
};

/** A remark as it is played. */
export interface Rendering {
    /** The notes struck in the stretch, in ms of the recording; null as the MPM stands. */
    moved: ReadonlyMap<string, Sounded> | null;
    heard: Heard;
    /** The stretch that is played, in ms of the recording. */
    from: number;
    until: number;
}

/**
 * A remark's passage, its own notes and nothing around them, or null where there is nothing to
 * play. `line` is where a whole-piece remark plays from; a null `brought` plays the MPM as it is.
 */
export const renderingOf = (
    roll: Roll,
    place: DescribedPlace,
    line: number,
    brought: { plain: BroughtOut; out: BroughtOut } | null,
): Rendering | null => {
    const whole = place.kind === 'piece';
    const fresh = whole ? playedFrom(roll, line) : playedFor(roll, place);
    if (!fresh) return null;
    const laid = brought && lay(roll.notes, brought.plain.notes, brought.out.notes);
    const carried = (note: RollNote) => laid?.notes.get(note.id) ?? note.mpm;

    // The first played chord stays where the roll has it; the rest keep their distance from it.
    const first = Math.min(...fresh.map((note) => note.date));
    const opening = fresh.filter((note) => note.date === first);
    const shift =
        Math.min(...opening.map((note) => note.mpm.ms)) -
        Math.min(...opening.map((note) => carried(note).ms));
    const soundOf = (note: RollNote): Sounded => {
        const at = laid?.notes.get(note.id);
        if (!at) return note.mpm;
        return { ms: at.ms + shift, msEnd: at.msEnd + shift, velocity: at.velocity };
    };
    const { from, until } = timesOf(fresh.map(soundOf));
    return {
        moved: laid
            ? new Map((whole ? roll.notes : fresh).map((note) => [note.id, soundOf(note)]))
            : null,
        heard: {
            notes: struck(soundsOf(fresh, soundOf)),
            pedals:
                laid && brought
                    ? pressesOf(
                          brought.out.pedal.map(({ ms, value }) => ({
                              ms: laid.moment(ms) + shift,
                              value,
                          })),
                          until,
                      )
                    : pedalled(roll, 'rendered'),
        },
        from,
        until,
    };
};
