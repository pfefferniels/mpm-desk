import type { AlignedNote } from '../../fitting/alignment';
import { heightOf, notationOf, pitchedOf, reachOf, rowsOf, writtenOf, yOf, type Notation, type Rows } from '../pitch/rows';
import { accidentalOf } from '../pitch/staff';

/**
 * Where the articulation desk draws a note down the page: on the Desk's rows
 * (`../pitch/rows.ts`), from the lowest note in scope to the highest.
 *
 * Rows have a set height, so an octave is as tall by spelling as key by key.
 */

/** Pixels per staff position; ten MIDI steps of velocity off make a bar about a row thick. */
export const STEP = 12;

/** Room above the top row, for the key signature and the readout over a hovered note. */
const HEAD = 30;
/** Room under the bottom row, for the half of a thick bar that hangs below it. */
const FOOT = 16;

/** Where the key signature stands in the gutter: in the room above the rows. */
export const SIGNATURE_Y = HEAD / 2;

interface ArticulationRows {
    rows: Rows;
    notation: Notation;
    /** How tall the plot is. */
    height: number;
    /** The middle of a note's row. */
    yOf: (note: AlignedNote) => number;
    /** By spelling, the accidental a note is drawn with where it departs from the key. */
    accidentalOf: (note: AlignedNote) => number | null;
}

/**
 * @param every the notes of the piece, which the key signature is read off
 * @param shown the notes in scope, which the rows reach
 */
export const articulationRowsOf = (every: readonly AlignedNote[], shown: readonly AlignedNote[]): ArticulationRows => {
    const notation = notationOf(every.map(pitchedOf));
    const written = (note: AlignedNote) => writtenOf(notation, pitchedOf(note));
    const reach = reachOf(shown.map(written));
    const room = heightOf(reach, STEP);
    const rows = rowsOf({ top: HEAD, room, reach, most: STEP, least: STEP });
    return {
        rows,
        notation,
        height: HEAD + room + FOOT,
        yOf: (note) => yOf(rows, written(note).step),
        accidentalOf: (note) => accidentalOf(written(note), notation.signature),
    };
};
