import type { AlignedNote } from '../../fitting/alignment';
import { signatureOf, spell, stepOf, writes, type Signature, type Spelled } from './staff';

/**
 * Where a roll draws a note down the page: pure, and in the roll's own pixels.
 *
 * Every roll of the Desk lays its notes out by spelling: a row to every staff position from the
 * lowest the piece is written on to the highest, one continuous system for both hands. Rows
 * count upwards, as pitches do; y counts downwards.
 */

export const clamp = (value: number, lo: number, hi: number): number => Math.min(Math.max(value, lo), Math.max(lo, hi));

/** A line one pixel wide falls on a pixel only half-way between two. */
export const crisp = (value: number): number => Math.round(value) + 0.5;

// What is written

/** A note to be drawn: its MIDI pitch, and how the score spells it, where it does. */
interface Pitched {
    id: string;
    pitch: number;
    letter?: string;
    alter?: number;
}

/** A note of the alignment as a roll is handed it, with the score's own spelling. */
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

/** What a roll has to show: the staff positions the piece is written on. */
export interface Reach {
    steps: readonly [number, number];
}

export interface Notation {
    /** The key signature, read off the notes. */
    signature: Signature;
    /** Every note by id. */
    written: ReadonlyMap<string, Written>;
    reach: Reach;
}

/** The staff position of middle C, where nothing is written. */
const MIDDLE_C = 28;

export const reachOf = (written: readonly Pick<Written, 'step'>[]): Reach => {
    const steps = written.map((note) => note.step);
    return { steps: written.length ? [Math.min(...steps), Math.max(...steps)] : [MIDDLE_C, MIDDLE_C] };
};

const given = ({ pitch, letter, alter }: Pitched): Spelled | null =>
    letter !== undefined && alter !== undefined && writes({ letter, alter, pitch }) ? { letter, alter, pitch } : null;

/**
 * The notes as they are written, and what follows from all of them together.
 *
 * A note the score does not spell, or spells as another key, is spelled in the key. A note
 * named twice, as every reading of one score note is, is written once.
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

// Down the roll

/** The rows of a roll, a row to each staff position. */
export interface Rows {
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
    reach: Reach;
    /** The tallest a row is drawn: what height that leaves is shared above and below. */
    most?: number;
    /** The least, should the room be too small: the rows then run past its foot. */
    least?: number;
}

/** Lays out every row the piece reaches, as tall as the room allows. */
export const rowsOf = ({ top, room, reach, most = Infinity, least = 3 }: RowsOptions): Rows => {
    const [low, high] = reach.steps;
    const count = high - low + 1;
    const rowHeight = clamp(room / count, least, most);
    const pad = Math.max(0, (room - rowHeight * count) / 2);
    return { first: top + pad, rowHeight, low, high, pad };
};

/** How tall the rows of a reach are at `rowHeight` each. */
export const heightOf = (reach: Reach, rowHeight: number): number => {
    const [low, high] = reach.steps;
    return (high - low + 1) * rowHeight;
};

/** The middle of a row. */
export const yOf = (rows: Rows, row: number): number => rows.first + (rows.high - row + 0.5) * rows.rowHeight;

/** The rows that get a line, one under every C, and what each C is called. */
export const octavesOf = (rows: Rows): { row: number; name: string }[] => {
    const cs: { row: number; name: string }[] = [];
    for (let step = Math.ceil(rows.low / 7) * 7; step <= rows.high; step += 7) cs.push({ row: step, name: `C${String(step / 7)}` });
    return cs;
};

/** What a written note is called, "F♯3", with C4 middle C and the octave the letter's. */
export const nameOf = ({ letter, alter, step }: Pick<Written, 'letter' | 'alter' | 'step'>): string =>
    `${letter.toUpperCase()}${(alter > 0 ? '♯' : '♭').repeat(Math.abs(alter))}${String(Math.floor(step / 7))}`;

// Beside the roll

/** Beside a roll: room for the name of a C, and for each accidental of the key signature. */
const GUTTER = 34;
/** How far apart the accidentals of the key signature stand. */
export const SIGN = 7;
/** Where the key signature's first accidental stands in the gutter. */
export const SIGN_LEFT = 9;

/** How wide the gutter is: as wide as the key signature needs. */
export const gutterOf = (signature: Signature): number => Math.max(GUTTER, SIGN_LEFT + SIGN * signature.size + 8);
