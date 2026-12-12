import type { AlignedNote } from '../../fitting/alignment';
import { signatureOf, spell, stepOf, writes, type Signature, type Spelled } from './staff';

/**
 * Where a roll draws a note down the page: pure, and in the roll's own pixels.
 *
 * Every roll of the Desk lays its notes out the same way, as the describe desk first did: **by
 * spelling**, as welte225.org's roll does, a row to every staff position from the lowest the piece
 * is written on to the highest, one continuous system for both hands, with no break between the
 * staves and no lines. So a key is in one place whichever hand plays it, and a third is as far as
 * a third wherever it is. Or **key by key**, a row to every key the piece reaches, where a reader
 * would rather count semitones.
 *
 * Either way only what the piece reaches is given a row: a piece seldom uses half the keyboard,
 * and a roll drawn from the lowest key to the highest leaves the rest of its height empty and its
 * notes too thin to be told apart. By spelling, a roll needs some six rows in ten of what it needs
 * key by key; between the two, a note is drawn three times as tall in the same height.
 *
 * Rows count upwards, as pitches do; y counts downwards. What goes across, and what else stands
 * above and below the rows, is each roll's own.
 */

export const clamp = (value: number, lo: number, hi: number): number => Math.min(Math.max(value, lo), Math.max(lo, hi));

/** A line one pixel wide falls on a pixel only half-way between two. */
export const crisp = (value: number): number => Math.round(value) + 0.5;

// ---------------------------------------------------------------------------------------------
// What is written
// ---------------------------------------------------------------------------------------------

/** A note to be drawn: its MIDI pitch, and how the score spells it, where it does. */
interface Pitched {
    id: string;
    pitch: number;
    letter?: string;
    alter?: number;
}

/** A note of the alignment, as a roll is handed it: the score's own spelling, which every reading of the note shares. */
export const pitchedOf = (note: Pick<AlignedNote, 'xml:id' | 'midi.pitch' | 'pitchname' | 'accidentals'>): Pitched => ({
    id: note['xml:id'],
    pitch: note['midi.pitch'],
    letter: note.pitchname.toLowerCase(),
    alter: note.accidentals,
});

/** A note as it is written: its spelling, and the staff position that puts it at (see `stepOf`). */
export interface Written extends Spelled {
    step: number;
}

/** What a roll has to show: the keys the piece uses, and the staff positions it is written on. */
export interface Reach {
    keys: readonly [number, number];
    steps: readonly [number, number];
}

export interface Notation {
    /** The key signature, read off the notes. */
    signature: Signature;
    /** Every note by id. */
    written: ReadonlyMap<string, Written>;
    reach: Reach;
}

/** Middle C, where nothing is written. */
const MIDDLE_C = { pitch: 60, step: 28 };

export const reachOf = (written: readonly Pick<Written, 'pitch' | 'step'>[]): Reach => {
    const pitches = written.map((note) => note.pitch);
    const steps = written.map((note) => note.step);
    return written.length
        ? { keys: [Math.min(...pitches), Math.max(...pitches)], steps: [Math.min(...steps), Math.max(...steps)] }
        : { keys: [MIDDLE_C.pitch, MIDDLE_C.pitch], steps: [MIDDLE_C.step, MIDDLE_C.step] };
};

const given = ({ pitch, letter, alter }: Pitched): Spelled | null =>
    letter !== undefined && alter !== undefined && writes({ letter, alter, pitch }) ? { letter, alter, pitch } : null;

/**
 * The notes as they are written, and what follows from all of them together.
 *
 * Each is written as the score spells it. One the score gives no spelling, or one that does not
 * sound the note, is spelled in the key: a sharp or a flat on the wrong key would put it a row
 * off where it sounds. A note named twice, as every reading of one score note is, is written once.
 */
export const notationOf = (notes: readonly Pitched[]): Notation => {
    const spelled = notes.map((note) => ({ id: note.id, pitch: note.pitch, spelling: given(note) }));
    const signature = signatureOf(spelled.flatMap(({ spelling }) => (spelling ? [spelling] : [])));
    const written = new Map<string, Written>();
    for (const { id, pitch, spelling } of spelled) {
        const as = spelling ?? spell(pitch, signature);
        written.set(id, { ...as, step: stepOf(as) });
    }
    return { signature, written, reach: reachOf([...written.values()]) };
};

/** How a note is written: as the notation has it, else spelled in its key. */
export const writtenOf = ({ written, signature }: Notation, note: Pick<Pitched, 'id' | 'pitch'>): Written => {
    const known = written.get(note.id);
    if (known) return known;
    const as = spell(note.pitch, signature);
    return { ...as, step: stepOf(as) };
};

// ---------------------------------------------------------------------------------------------
// Down the roll
// ---------------------------------------------------------------------------------------------

/** The rows of a roll. */
export interface Rows {
    /** By spelling, a row to each staff position; or key by key. */
    spelled: boolean;
    /** Where the highest row's upper edge is. */
    first: number;
    /** Pixels per row. */
    rowHeight: number;
    /** The lowest and the highest row shown. */
    low: number;
    high: number;
    /** What is left over above and below the rows, each. */
    pad: number;
}

interface RowsOptions {
    /** Where the room for the rows begins, and how tall it is. */
    top: number;
    room: number;
    spelled: boolean;
    reach: Reach;
    /** The tallest a row is drawn: what height that leaves is shared above and below. */
    most?: number;
    /** The least, should the room be too small: the rows then run past its foot. */
    least?: number;
}

/** Lays the rows out in the room there is: every row the piece reaches, as tall as the room allows. */
export const rowsOf = ({ top, room, spelled, reach, most = Infinity, least = 3 }: RowsOptions): Rows => {
    const [low, high] = spelled ? reach.steps : reach.keys;
    const count = high - low + 1;
    const rowHeight = clamp(room / count, least, most);
    const pad = Math.max(0, (room - rowHeight * count) / 2);
    return { spelled, first: top + pad, rowHeight, low, high, pad };
};

/** How tall the rows of a reach are, at `rowHeight` each: what a roll that sets the height of its rows asks for. */
export const heightOf = (reach: Reach, spelled: boolean, rowHeight: number): number => {
    const [low, high] = spelled ? reach.steps : reach.keys;
    return (high - low + 1) * rowHeight;
};

/** The row a note is drawn in: its staff position, or its key. */
export const rowOf = (rows: Pick<Rows, 'spelled'>, { step, pitch }: Pick<Written, 'step' | 'pitch'>): number => (rows.spelled ? step : pitch);

/** The middle of a row. */
export const yOf = (rows: Rows, row: number): number => rows.first + (rows.high - row + 0.5) * rows.rowHeight;

/** The rows a line runs under, one under every C, so that the octaves can be counted; and what each C is called. */
export const octavesOf = (rows: Rows): { row: number; name: string }[] => {
    const cs: { row: number; name: string }[] = [];
    if (rows.spelled) {
        for (let step = Math.ceil(rows.low / 7) * 7; step <= rows.high; step += 7) cs.push({ row: step, name: `C${String(step / 7)}` });
    } else {
        for (let pitch = Math.ceil(rows.low / 12) * 12; pitch <= rows.high; pitch += 12) cs.push({ row: pitch, name: `C${String(pitch / 12 - 1)}` });
    }
    return cs;
};

/** What a written note is called, "F♯3", C4 being middle C: the octave is the letter's, as with the Cs. */
export const nameOf = ({ letter, alter, step }: Pick<Written, 'letter' | 'alter' | 'step'>): string =>
    `${letter.toUpperCase()}${(alter > 0 ? '♯' : '♭').repeat(Math.abs(alter))}${String(Math.floor(step / 7))}`;

// ---------------------------------------------------------------------------------------------
// Beside the roll
// ---------------------------------------------------------------------------------------------

/** Beside a roll: room for the name of a C; and by spelling, for each accidental of the key signature. */
const GUTTER = 34;
/** How far apart the accidentals of the key signature stand. */
export const SIGN = 7;
/** Where the key signature's first accidental stands in the gutter. */
export const SIGN_LEFT = 9;

/** How wide the gutter is: by spelling, as wide as the key signature needs. */
export const gutterOf = (spelled: boolean, signature: Signature): number =>
    spelled ? Math.max(GUTTER, SIGN_LEFT + SIGN * signature.size + 8) : GUTTER;
