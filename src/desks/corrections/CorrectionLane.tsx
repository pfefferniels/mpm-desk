import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { Box, Tooltip } from '@mui/material';
import { Close, EditOutlined, UnfoldMore } from '@mui/icons-material';
import type { Alignment } from '../../fitting/alignment';
import { useSymbolicZoom } from '../../hooks/ZoomProvider';
import type { Correction } from './describeCorrection';
import { reachOf, stack, type Reach } from './correctionLane';

export interface CorrectionLaneProps {
    /** The velocity corrections that reach the scope on the picker, in the order the chain runs them. */
    corrections: readonly Correction[];
    active: ReadonlySet<string>;
    /** False in the viewer: a mark can be selected and read, and nothing else. */
    editable: boolean;
    /** @param additive the selection is to grow or shrink by this call rather than be replaced */
    onSelect: (id: string, additive: boolean) => void;
    onEdit: (correction: Correction) => void;
    onRemove: (id: string) => void;
}

interface Frame {
    msm: Alignment;
    /** Pixels from the lane's left edge to tick 0, which is where the chart above has it. */
    origin: number;
    /** The width of the chart above, in pixels. */
    width: number;
    /** How tall the chart above is, for the shade over what a mark reaches. */
    chartHeight: number;
}

/** One row of marks. */
const ROW = 20;
/** The height of a mark, which leaves the rest of its row between it and the next. */
const BAR = 14;
/** Above the first row and below the last. */
const PAD = 4;
/** Half the width of a column of dots: a mark reaches this far past a date, to cover its dot. */
const DOT = 4;
const FONT = 11;
/** Between a label and the edges of its mark. */
const INSET = 4;
/**
 * The width of a label, guessed rather than measured: the marks are packed before anything is
 * drawn, and a guess on the generous side only costs a little air between two marks.
 */
const labelWidth = (label: string, icon: boolean) => label.length * FONT * 0.6 + (icon ? FONT + 2 : 0);

/** The colours of a mark at rest and selected, each with its fill under the pointer. */
const COLOURS = {
    rest: { fill: '#f3f4f6', hover: '#e5e7eb', edge: '#9ca3af', text: '#374151' },
    // Warm, as a selected call is on the other desks; the dots it changed are ringed in the
    // evidence colour, the blue of `../evidence.ts`.
    selected: { fill: '#fed7aa', hover: '#fdba74', edge: '#ea580c', text: '#7c2d12' },
} as const;
/** Over the dots the mark under the pointer reaches. */
const SHADE = 'rgba(234, 88, 12, 0.09)';

const ordinal = (n: number) => {
    const tens = n % 100;
    const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
    return `${String(n)}${suffix}`;
};

/**
 * Where the mark of a call goes, in pixels from tick 0, how wide it is, and the ticks it reaches.
 *
 * A stretch is drawn as wide as it is, reaching half a dot past either end, and its label is set
 * inside where it fits and after it where not. One date — a single tick, or the notes of one
 * chord — is a label centred on its column: its middle is what says where it is, and a mark one
 * dot wide would have the label beside it, over the next column. So is a call that reaches
 * nothing the plot draws, at the start.
 */
const place = (reach: Reach, end: number, stretchX: number, room: number) => {
    if (reach.kind === 'everything')
        return { left: 0, bar: end * stretchX, inside: true, ticks: [0, end] as const };
    if (reach.kind === 'nothing') return { left: -DOT, bar: room, inside: true, ticks: [-1, -1] as const };
    if (reach.from === reach.to)
        return {
            left: reach.from * stretchX - room / 2,
            bar: room,
            inside: true,
            ticks: [reach.from, reach.to] as const,
        };
    const bar = (reach.to - reach.from) * stretchX + 2 * DOT;
    return {
        left: reach.from * stretchX - DOT,
        bar,
        inside: bar >= room,
        ticks: [reach.from, reach.to] as const,
    };
};

/**
 * The velocity corrections, drawn under the dots they reach: the list the desk used to keep
 * under the plot, laid out on the plot's own time axis.
 *
 * Each correction is a mark as wide as the stretch of the score its selector names — a range of
 * ticks, the dates of the notes it names, or the whole plot for one about every note — labelled
 * with what it does there: `-6`, or the points of an expansion. It scrolls and zooms with the dots,
 * and resting on it shades the columns it reaches.
 *
 * ## In the order they run
 *
 * Reading down is reading in the chain's order: a mark lies below every earlier one that reaches
 * the same stretch (see `stack`). The expansion about every note is first, the shifts under it.
 *
 * ## What it is a handle on
 *
 * A correction writes no instruction, so nothing else on the plot stands for the call; the grey
 * ghosts say that a dot was moved, not by which call. Clicking a mark selects the call, which
 * rings what it changed and lights the mark; ⌘ or shift adds it to the selection. A selected mark
 * carries the two things to do with it — retype it (Edit…, or a double click) and take it back
 * (✕, or Delete, as any selected call) — and the viewer offers neither.
 */
export const CorrectionLane = ({
    corrections,
    active,
    editable,
    onSelect,
    onEdit,
    onRemove,
    msm,
    origin,
    width,
    chartHeight,
}: CorrectionLaneProps & Frame) => {
    const stretchX = useSymbolicZoom();
    const [hovered, setHovered] = useState<string>();

    const marks = useMemo(() => {
        const laid = corrections.map((correction) => {
            const reach = reachOf(correction.call, msm);
            const expansion = correction.edit === 'points';
            const label = [correction.amount, correction.scope].filter(Boolean).join(' · ');
            const room = labelWidth(label, expansion) + 2 * INSET;
            const { left, bar, inside, ticks } = place(reach, msm.end, stretchX, room);
            const right = inside ? left + bar : left + bar + room;
            return { correction, reach, left, bar, ticks, expansion, label, inside, right };
        });
        const rows = stack(laid.map(({ ticks, left, right }) => ({ reach: ticks, span: [left, right] })));
        return laid.map((mark, i) => ({ ...mark, row: rows[i] ?? 0 }));
    }, [corrections, msm, stretchX]);

    if (corrections.length === 0 && !editable) return null;

    const rows = Math.max(1, ...marks.map(({ row }) => row + 1));
    const height = rows * ROW + PAD - (ROW - BAR) + PAD;
    const shaded = marks.find(({ correction }) => correction.call.id === hovered)?.reach;

    const select = (id: string) => (event: MouseEvent) => {
        // The second click of a double click, which edits; it is not a second selection.
        if (event.detail > 1) return;
        onSelect(id, event.metaKey || event.ctrlKey || event.shiftKey);
    };

    return (
        <Box
            data-corrections="velocity"
            sx={{
                position: 'relative',
                width,
                height,
                borderTop: '1px solid #e5e7eb',
                bgcolor: '#fafafa',
                fontSize: FONT,
                fontVariantNumeric: 'tabular-nums',
            }}
        >
            {shaded && shaded.kind !== 'nothing' && (
                <Shade reach={shaded} origin={origin} end={msm.end} stretchX={stretchX} height={chartHeight} />
            )}

            {marks.length === 0 && (
                <Box
                    component="span"
                    sx={{
                        position: 'sticky',
                        left: 8,
                        display: 'inline-block',
                        lineHeight: `${String(height)}px`,
                        color: 'text.secondary',
                        whiteSpace: 'nowrap',
                    }}
                >
                    No velocity corrections yet. Press a dot, drag it up or down, and Apply. Or Expand… to
                    map the recorded range onto another.
                </Box>
            )}

            {marks.map(({ correction, reach, left, bar, expansion, label, inside, row }, i) => {
                const { call, what, about, scope, edit } = correction;
                const selected = active.has(call.id);
                const colour = selected ? COLOURS.selected : COLOURS.rest;
                const said = [what, about, scope].filter(Boolean).join(' · ');
                const handles = selected && editable;

                return (
                    <Box
                        key={call.id}
                        data-call={call.id}
                        data-row={row}
                        sx={{
                            position: 'absolute',
                            top: PAD + row * ROW,
                            left: origin + left,
                            height: BAR,
                            width: bar,
                            zIndex: selected ? 2 : 1,
                        }}
                    >
                        <Tooltip
                            describeChild
                            placement="top"
                            disableInteractive
                            title={
                                <>
                                    <div>{said}</div>
                                    <div style={{ opacity: 0.8 }}>
                                        {`Runs ${ordinal(i + 1)} of ${String(corrections.length)}. `}
                                        {reach.kind === 'nothing'
                                            ? 'It reaches no note the plot draws. '
                                            : ''}
                                        {selected
                                            ? 'Selected: what it changed is ringed. Click to let go.'
                                            : 'Click to select it, and ring what it changed.'}
                                    </div>
                                </>
                            }
                        >
                            <Box
                                component="button"
                                type="button"
                                aria-pressed={selected}
                                aria-label={said}
                                onClick={select(call.id)}
                                onDoubleClick={editable && edit ? () => onEdit(correction) : undefined}
                                onMouseEnter={() => setHovered(call.id)}
                                onMouseLeave={() => setHovered(undefined)}
                                sx={{
                                    position: 'absolute',
                                    inset: 0,
                                    boxSizing: 'border-box',
                                    m: 0,
                                    p: 0,
                                    border: `1px ${reach.kind === 'nothing' ? 'dashed' : 'solid'} ${colour.edge}`,
                                    borderRadius: '3px',
                                    bgcolor: colour.fill,
                                    cursor: 'pointer',
                                    '&:hover': { bgcolor: colour.hover },
                                }}
                            >
                                {reach.kind === 'stretch' &&
                                    reach.dates?.map((date) => (
                                        <Box
                                            component="span"
                                            key={date}
                                            sx={{
                                                position: 'absolute',
                                                top: 2,
                                                bottom: 2,
                                                left: (date - reach.from) * stretchX + DOT - 1.5,
                                                width: '1px',
                                                bgcolor: colour.edge,
                                            }}
                                        />
                                    ))}
                            </Box>
                        </Tooltip>

                        <Box
                            sx={{
                                position: 'absolute',
                                top: 0,
                                left: inside ? 0 : bar,
                                width: inside ? bar : undefined,
                                height: BAR,
                                pointerEvents: 'none',
                            }}
                        >
                            {/* Sticky, so the label of a mark wider than the window is in it. */}
                            <Box
                                sx={{
                                    position: 'sticky',
                                    left: 0,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                    height: BAR,
                                    pl: `${String(INSET)}px`,
                                    whiteSpace: 'nowrap',
                                    color: colour.text,
                                    fontWeight: selected ? 600 : 400,
                                }}
                            >
                                {expansion && <UnfoldMore aria-hidden sx={{ fontSize: FONT + 1 }} />}
                                <Box
                                    component="span"
                                    aria-hidden
                                    onClick={inside ? undefined : select(call.id)}
                                    onDoubleClick={!inside && editable && edit ? () => onEdit(correction) : undefined}
                                    sx={inside ? undefined : { pointerEvents: 'auto', cursor: 'pointer' }}
                                >
                                    {label}
                                </Box>
                                {handles && edit && (
                                    <Handle
                                        label={`Edit ${said}`}
                                        tooltip={
                                            edit === 'points'
                                                ? 'Retype the points of the expansion (or double-click the mark)'
                                                : 'Change the amount (or double-click the mark)'
                                        }
                                        onClick={() => onEdit(correction)}
                                    >
                                        <EditOutlined sx={{ fontSize: FONT + 1 }} />
                                    </Handle>
                                )}
                                {handles && (
                                    <Handle
                                        label={`Remove ${said}`}
                                        tooltip="Take this correction back (Delete; undo brings it back)"
                                        onClick={() => onRemove(call.id)}
                                    >
                                        <Close sx={{ fontSize: FONT + 1 }} />
                                    </Handle>
                                )}
                            </Box>
                        </Box>
                    </Box>
                );
            })}
        </Box>
    );
};

/** One of the two buttons a selected mark carries. */
const Handle = ({
    label,
    tooltip,
    onClick,
    children,
}: {
    label: string;
    tooltip: string;
    onClick: () => void;
    children: ReactNode;
}) => (
    <Tooltip describeChild title={tooltip} disableInteractive>
        <Box
            component="button"
            type="button"
            aria-label={label}
            onClick={onClick}
            sx={{
                pointerEvents: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: BAR + 2,
                height: BAR + 2,
                m: 0,
                p: 0,
                border: '1px solid #d1d5db',
                borderRadius: '3px',
                bgcolor: '#ffffff',
                color: '#374151',
                cursor: 'pointer',
                '&:hover': { bgcolor: '#f3f4f6' },
            }}
        >
            {children}
        </Box>
    </Tooltip>
);

/**
 * The columns a mark reaches, shaded over the chart above the lane while the pointer is on it: a
 * stretch, the dates of the notes it names, or everything.
 */
const Shade = ({
    reach,
    origin,
    end,
    stretchX,
    height,
}: {
    reach: Exclude<Reach, { kind: 'nothing' }>;
    origin: number;
    end: number;
    stretchX: number;
    height: number;
}) => {
    const columns: [number, number][] =
        reach.kind === 'everything'
            ? [[0, end * stretchX]]
            : reach.dates
              ? reach.dates.map((date) => [date * stretchX - DOT, 2 * DOT])
              : [[reach.from * stretchX - DOT, (reach.to - reach.from) * stretchX + 2 * DOT]];
    return (
        <>
            {columns.map(([left, width]) => (
                <Box
                    key={left}
                    data-shade
                    sx={{
                        position: 'absolute',
                        top: -height,
                        left: origin + left,
                        width,
                        height,
                        bgcolor: SHADE,
                        pointerEvents: 'none',
                    }}
                />
            ))}
        </>
    );
};
