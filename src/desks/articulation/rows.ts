import type { AlignedNote } from '../../fitting/alignment';
import { heightOf, notationOf, pitchedOf, reachOf, rowOf, rowsOf, writtenOf, yOf, type Notation, type Rows } from '../pitch/rows';
import { accidentalOf } from '../pitch/staff';

/**
 * Where the articulation desk draws a note down the page: on the Desk's rows (`../pitch/rows.ts`),
 * from the lowest note in scope to the highest and no further.
 *
 * The rows are of a set height rather than shared out of a box: the desk scrolls along the score,
 * and is as tall as the notes in scope need. By spelling a staff position is `STEP` tall; key by
 * key a row is seven twelfths of that, so that an octave is as tall either way and the plot keeps
 * its height when the reader changes how it is drawn.
 */

/** Pixels per staff position. A bar is as thick as its velocity is off in MIDI steps, so ten steps off is about a row. */
export const STEP = 12;

/** Room above the top row: for the key signature beside the roll, and the readout over a note under the pointer. */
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
    /** By spelling, the accidental a note is drawn with, where it departs from the key signature. */
    accidentalOf: (note: AlignedNote) => number | null;
}

/**
 * @param every the notes of the piece, which the key signature is read off
 * @param shown the notes in scope, which the rows reach
 */
export const articulationRowsOf = (every: readonly AlignedNote[], shown: readonly AlignedNote[], spelled: boolean): ArticulationRows => {
    const notation = notationOf(every.map(pitchedOf));
    const written = (note: AlignedNote) => writtenOf(notation, pitchedOf(note));
    const reach = reachOf(shown.map(written));
    const rowHeight = spelled ? STEP : (STEP * 7) / 12;
    const room = heightOf(reach, spelled, rowHeight);
    const rows = rowsOf({ top: HEAD, room, spelled, reach, most: rowHeight, least: rowHeight });
    return {
        rows,
        notation,
        height: HEAD + room + FOOT,
        yOf: (note) => yOf(rows, rowOf(rows, written(note))),
        accidentalOf: (note) => (spelled ? accidentalOf(written(note), notation.signature) : null),
    };
};
