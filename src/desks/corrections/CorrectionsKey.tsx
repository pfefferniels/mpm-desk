import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { EVIDENCE_COLOUR } from '../evidence';
import { COMMITTED_GHOST, PENDING_GHOST } from './DeltaGhost';
import { PEDAL_LINE, SELECTED, SELECTED_EDGE } from './PressLine';
import type { Plot } from '../PlotSwitch';

const WIDTH = 30;
const HEIGHT = 20;

/** A dot as the velocity plot draws one; `heavy` as it draws a selected one. */
const Dot = ({ cx, cy, heavy = false }: { cx: number; cy: number; heavy?: boolean }) => (
    <circle
        cx={cx}
        cy={cy}
        r={3}
        fill="black"
        fillOpacity={0.4}
        stroke="black"
        strokeWidth={heavy ? 3 : 1}
    />
);

interface GhostProps {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    color: string;
}

/** A ghost as `DeltaGhost` draws one: a hollow dot where the event was, dashes to where it is. */
const Ghost = ({ x1, y1, x2, y2, color }: GhostProps) => (
    <g>
        <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={color}
            strokeWidth={1}
            strokeDasharray="3 2"
            strokeOpacity={0.6}
        />
        <circle cx={x1} cy={y1} r={3} fill="none" stroke={color} strokeWidth={1.5} strokeOpacity={0.6} />
    </g>
);

interface BarProps {
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
}

/** A note as the roll draws one. */
const Bar = ({ fill = 'black', stroke = 'none', strokeWidth = 0.8 }: BarProps) => (
    <rect
        x={9}
        y={7}
        width={18}
        height={6}
        fill={fill}
        fillOpacity={fill === 'black' ? 0.45 : 0.75}
        stroke={stroke}
        strokeWidth={strokeWidth}
    />
);

/** A press's line, down and back up, as the roll draws one or the line it had. */
const PressShape = ({ color, dashed = false }: { color: string; dashed?: boolean }) => (
    <polyline
        points="2,4 8,4 12,16 22,16 26,4 28,4"
        fill="none"
        stroke={color}
        strokeWidth={dashed ? 1 : 1.5}
        strokeDasharray={dashed ? '3 2' : undefined}
        strokeOpacity={dashed ? 0.6 : 1}
    />
);

const VELOCITY: readonly { swatch: ReactNode; says: string }[] = [
    {
        swatch: <Dot cx={15} cy={10} />,
        says: 'A velocity the roll recorded. A chord struck at several velocities has a dot for each.',
    },
    {
        swatch: (
            <>
                <Ghost x1={15} y1={4} x2={15} y2={16} color={COMMITTED_GHOST} />
                <Dot cx={15} cy={16} />
            </>
        ),
        says: 'Grey ring and dashes: where the roll had it, before the corrections listed here.',
    },
    { swatch: <Dot cx={15} cy={10} heavy />, says: 'Heavy outline: selected. Drag it up or down.' },
    {
        swatch: (
            <>
                <Ghost x1={15} y1={16} x2={15} y2={4} color={PENDING_GHOST} />
                <Dot cx={15} cy={4} />
            </>
        ),
        says: 'Blue ring and dashes: where a drag took it from. Nothing changes until Apply.',
    },
    {
        swatch: (
            <>
                <circle cx={15} cy={10} r={6} fill="none" stroke={EVIDENCE_COLOUR} strokeWidth={1.5} />
                <Dot cx={15} cy={10} />
            </>
        ),
        says: 'Blue ring round a dot: changed by the correction selected in the list.',
    },
    {
        swatch: (
            <rect
                x={3}
                y={2}
                width={24}
                height={16}
                fill="steelblue"
                fillOpacity={0.1}
                stroke="steelblue"
                strokeDasharray="4 2"
            />
        ),
        says: 'Shaded stretch: what a shift-press reached, every note in it.',
    },
];

const TIMING: readonly { swatch: ReactNode; says: string }[] = [
    {
        swatch: <Bar />,
        says: 'A note as the roll recorded it: its onset on the left, its release on the right.',
    },
    {
        swatch: <Bar fill={SELECTED} stroke={SELECTED_EDGE} />,
        says: 'Blue: selected. Drag the body for the onset, the right edge for the release.',
    },
    {
        swatch: <Bar stroke={EVIDENCE_COLOUR} strokeWidth={1.5} />,
        says: 'Blue outline: changed by the correction selected in the list.',
    },
    {
        swatch: (
            <>
                <Ghost x1={5} y1={10} x2={9} y2={10} color={COMMITTED_GHOST} />
                <Bar />
            </>
        ),
        says: 'Grey ring and dashes: where its onset or release was, before the corrections listed here.',
    },
    {
        swatch: <PressShape color={PEDAL_LINE} />,
        says: 'A pedal line: how far down the pedal was, and when.',
    },
    {
        swatch: <PressShape color={COMMITTED_GHOST} dashed />,
        says: 'Dashed grey line: the pedal line the roll had, before it was redrawn.',
    },
    {
        swatch: <PressShape color={PENDING_GHOST} dashed />,
        says: 'Dashed blue line: the line a drawn correction replaces. Nothing changes until Apply.',
    },
];

/**
 * What every mark on the plot in front means.
 *
 * The desk draws three kinds of blue — the selection, a correction drawn and not yet applied, and
 * what the correction selected in the list changed — and a grey that is the recording before
 * any of it. Nothing on the plot itself says which is which, and a reader who has only seen the
 * desk once has no way to tell. So each is drawn here as the plot draws it, beside what it means.
 */
export const CorrectionsKey = ({ plot }: { plot: Plot }) => (
    <Box
        component="ul"
        data-key={plot}
        aria-label="What the marks mean"
        sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}
    >
        {(plot === 'velocity' ? VELOCITY : TIMING).map(({ swatch, says }) => (
            <Box
                component="li"
                key={says}
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    fontSize: '0.75rem',
                    color: 'text.secondary',
                }}
            >
                <svg
                    width={WIDTH}
                    height={HEIGHT}
                    viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
                    aria-hidden
                    style={{ flex: '0 0 auto' }}
                >
                    {swatch}
                </svg>
                <span>{says}</span>
            </Box>
        ))}
    </Box>
);
