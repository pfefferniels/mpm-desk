import { useTheme } from '@mui/material/styles';
import { gutterOf, type Rows } from './rows';
import { accidentalSize } from './smufl';
import type { Signature } from './staff';
import { KeySignature, OctaveNames } from './marks';

interface PitchGutterProps {
    rows: Rows;
    signature: Signature;
    /** Where the key signature stands: in the room the roll leaves above its rows. */
    signatureY: number;
    /** As tall as the roll beside it, so that a name meets its row. */
    height: number;
}

/**
 * Beside a roll, where it stays when the roll is scrolled: the name of every C on its row, and by
 * spelling, the key signature the accidentals on the roll are drawn against.
 *
 * As wide as `gutterOf` says, and drawn in the Desk's own chrome, as the describe desk's gutter is.
 */
export const PitchGutter = ({ rows, signature, signatureY, height }: PitchGutterProps) => {
    const { palette } = useTheme();
    const width = gutterOf(rows.spelled, signature);
    return (
        <svg data-layer="pitch-gutter" width={width} height={height} viewBox={[0, 0, width, height].join(' ')} style={{ flex: '0 0 auto', display: 'block' }} aria-hidden>
            <path d={`M${String(width - 0.5)} 0V${String(height)}`} stroke={palette.divider} />
            <PitchLabels rows={rows} signature={signature} signatureY={signatureY} />
        </svg>
    );
};

interface PitchLabelsProps {
    rows: Rows;
    signature: Signature;
    signatureY: number;
    /** Where the gutter begins, where it shares a column with something else: as `gutterOf` wide from there. */
    left?: number;
}

/** What `PitchGutter` holds, for a column a roll already has beside it, as the names of its pedal lanes. */
export const PitchLabels = ({ rows, signature, signatureY, left = 0 }: PitchLabelsProps) => {
    const { palette, typography } = useTheme();
    return (
        <g data-layer="pitch-labels" transform={left === 0 ? undefined : `translate(${String(left)} 0)`}>
            {rows.spelled && <KeySignature signature={signature} y={signatureY} size={accidentalSize(rows.rowHeight)} fill={palette.text.secondary} />}
            <OctaveNames rows={rows} fill={palette.text.disabled} fontFamily={typography.fontFamily} />
        </g>
    );
};
