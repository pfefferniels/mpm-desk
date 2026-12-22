import { clamp } from './rows';

/**
 * The accidentals, as Bravura Text holds them: the SMuFL font the Desk ships, in its form for
 * running text.
 *
 * Its glyphs are registered against a staff whose bottom line is the baseline: one em is five
 * staff spaces (ten staff positions), and an accidental is centred on the middle line.
 */
export const MUSIC_FONT = "'Bravura Text'";

/** Alteration in semitones to the accidental that writes it. */
export const ACCIDENTAL_GLYPH: ReadonlyMap<number, string> = new Map([
    [-2, ''],
    [-1, ''],
    [0, ''],
    [1, ''],
    [2, ''],
]);

/** How far above the baseline the line or space an accidental is on runs, in em. */
const ACCIDENTAL_RISE = 0.4;

/**
 * The font size of an accidental, drawn to go with a row's box rather than a notehead, and never
 * too small to tell a sharp from a natural.
 */
export const accidentalSize = (rowHeight: number): number => clamp(rowHeight * 4.2, 20, 36);

/** The baseline that puts an accidental of `size` on the line or space at `y`. */
export const accidentalBaseline = (y: number, size: number): number => y + ACCIDENTAL_RISE * size;
