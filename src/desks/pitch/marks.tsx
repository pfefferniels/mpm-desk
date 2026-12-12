import { crisp, octavesOf, SIGN, SIGN_LEFT, yOf, type Rows } from './rows';
import { ACCIDENTAL_GLYPH, accidentalBaseline, MUSIC_FONT } from './smufl';
import type { Signature } from './staff';

/**
 * What the rolls of the Desk draw of their rows: a line under every C, the name of each C beside
 * the roll, the key signature there too, and on a note that departs from it, its accidental.
 *
 * No staff is drawn. The lines under the Cs are what the octaves are counted by, where a roll
 * draws them, and a note on a row shared by two keys, C and C sharp, is told from the other by
 * the accidental it carries.
 * Each takes its colours from the roll it is drawn on.
 */

/** A line under every C, across the roll. */
export const Octaves = ({ rows, width, stroke, strokeOpacity = 0.8 }: { rows: Rows; width: number; stroke: string; strokeOpacity?: number }) => (
    <path
        data-layer="octaves"
        d={octavesOf(rows)
            .map(({ row }) => `M0 ${String(crisp(yOf(rows, row - 0.5)))}H${String(width)}`)
            .join('')}
        fill="none"
        stroke={stroke}
        strokeOpacity={strokeOpacity}
        pointerEvents="none"
    />
);

interface OctaveNamesProps {
    rows: Rows;
    /** Where the names begin, in the gutter. */
    x?: number;
    fill: string;
    fontFamily?: string;
}

/** The name of every C, on its row: in the gutter beside the roll, where it stays when the roll is scrolled. */
export const OctaveNames = ({ rows, x = 7, fill, fontFamily }: OctaveNamesProps) => (
    <g data-layer="octave-names" fontFamily={fontFamily} fontSize={10.5} fill={fill} pointerEvents="none">
        {octavesOf(rows).map(({ row, name }) => (
            <text key={row} data-octave={name} x={x} y={yOf(rows, row)} dominantBaseline="central">
                {name}
            </text>
        ))}
    </g>
);

interface KeySignatureProps {
    signature: Signature;
    /** The line or space it is drawn on, and how large. */
    y: number;
    size: number;
    fill: string;
}

/** The key signature the accidentals are drawn against, in a row, in the gutter. */
export const KeySignature = ({ signature, y, size, fill }: KeySignatureProps) => {
    if (signature.size === 0) return null;
    const sign = [...signature.values()].some((alter) => alter < 0) ? -1 : 1;
    return (
        <g data-signature={signature.size * sign} fontFamily={MUSIC_FONT} fill={fill} pointerEvents="none">
            {[...signature.keys()].map((letter, index) => (
                <text key={letter} x={SIGN_LEFT + (index + 1) * SIGN} y={accidentalBaseline(y, size)} textAnchor="end" fontSize={size}>
                    {ACCIDENTAL_GLYPH.get(sign)}
                </text>
            ))}
        </g>
    );
};

interface AccidentalProps {
    id: string;
    alter: number;
    /** Where it ends, which is a little before the note it is on, and the middle of the note's row. */
    right: number;
    y: number;
    size: number;
    fill: string;
    fillOpacity?: number;
}

/** The accidental of a note that departs from the key signature, ending just before the note. */
export const Accidental = ({ id, alter, right, y, size, fill, fillOpacity }: AccidentalProps) => (
    <text
        data-accidental={id}
        x={right}
        y={accidentalBaseline(y, size)}
        textAnchor="end"
        fontFamily={MUSIC_FONT}
        fontSize={size}
        fill={fill}
        fillOpacity={fillOpacity}
        pointerEvents="none"
    >
        {ACCIDENTAL_GLYPH.get(alter)}
    </text>
);
