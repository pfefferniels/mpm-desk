import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { Frame } from './geometry';
import { BADGE, badgeOf, BRACE, bracePath, ONWARD, shown, type Seated } from './shapes';
import { isFlat, type Drag } from './strokes';
import { DESCRIBED, WORDS_FAMILY, WORDS_SIZE, type Tones } from './tones';
import type { RollRemark } from './types';

/** The remarks' marks and words on the roll, the stroke being drawn, and held desk items. */

interface WordsProps {
    remark: RollRemark;
    /** Where the words begin, and their middle. */
    x: number;
    y: number;
    /** How wide they are, badge included. */
    width: number;
    /** Whether they stand on a ground of their own, as they must over the notes. */
    ground: boolean;
    lit: boolean;
    tones: Tones;
}

/** A remark's words, styled by its state; whole-piece words end in an arrow. */
const Words = ({ remark, x, y, width, ground, lit, tones }: WordsProps) => {
    const badge = badgeOf(remark);
    const muted = remark.state === 'muted';
    const colour = muted ? tones.faint : tones.ink;
    const onward = remark.about.kind === 'piece';
    const words = width - (badge ? BADGE : 0);
    const line = muted ? y + 1 : y + 9.5;
    return (
        <g style={{ cursor: 'pointer' }}>
            {/* The ground is also what the pointer finds, between the letters as on them. */}
            <rect x={x - 4} y={y - 10} width={width + 8} height={20} rx={3} fill={tones.paper} fillOpacity={ground ? 0.76 : 0} />
            <text
                className={remark.state === 'pending' ? 'describe-roll-pending' : undefined}
                x={x}
                y={y + 0.5}
                dominantBaseline="central"
                fontFamily={WORDS_FAMILY}
                fontSize={WORDS_SIZE}
                fill={colour}
            >
                {shown(remark.text)}
                {onward && (
                    <tspan data-onward fill={muted ? tones.faint : tones.pencil}>
                        {ONWARD}
                    </tspan>
                )}
            </text>
            {(muted || lit) && <line x1={x} y1={line} x2={x + words} y2={line} stroke={colour} />}
            {badge && (
                <>
                    <circle cx={x + words + 11} cy={y} r={7} fill={badge === '?' ? DESCRIBED : tones.trouble} />
                    <text
                        x={x + words + 11}
                        y={y + 0.5}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontFamily={tones.type}
                        fontSize={10.5}
                        fontWeight={600}
                        fill="#fff"
                    >
                        {badge}
                    </text>
                </>
            )}
        </g>
    );
};

interface PencilProps {
    seat: Seated<unknown>;
    alpha: number;
    tones: Tones;
}

/** A mark as the reader's pencil left it: a brace, a hull with a breath of fill, or an arrow. */
export const Pencil = ({ seat, alpha, tones }: PencilProps) => (
    <path
        data-mark={seat.mark.kind}
        d={seat.path}
        fill={seat.mark.kind === 'hull' ? tones.pencil : 'none'}
        fillOpacity={alpha * 0.05}
        stroke={tones.pencil}
        strokeWidth={1.25}
        strokeOpacity={alpha}
        strokeLinejoin="round"
        pointerEvents="none"
    />
);

interface RemarksProps {
    seated: readonly Seated<RollRemark>[];
    lit: string | null;
    tones: Tones;
}

/** The marks of the seated remarks; whole-piece remarks have none. */
export const Remarks = ({ seated, lit, tones }: RemarksProps) => (
    <g data-layer="remarks">
        {seated.map((seat) => {
            const { item: remark, mark, spot } = seat;
            const active = lit === remark.id;
            return (
                <g key={remark.id} data-remark={remark.id} data-kind={remark.about.kind} data-state={remark.state} data-lit={active || undefined}>
                    {mark.kind !== 'pin' && <Pencil seat={seat} alpha={remark.state === 'muted' ? 0.35 : active ? 1 : 0.7} tones={tones} />}
                    {/* Only a brace is hit along its length: a hull or arrow would cover notes. */}
                    {mark.kind === 'brace' && (
                        <rect x={spot.xa} y={spot.point - 1} width={spot.xb - spot.xa} height={spot.y - spot.point + 3} fill="transparent" style={{ cursor: 'pointer' }} />
                    )}
                </g>
            );
        })}
    </g>
);

interface SaidProps {
    seat: Seated<RollRemark>;
    width: number;
    lit: boolean;
    tones: Tones;
    onHover: (id: string | null) => void;
    onRemark: (id: string) => void;
}

/** A remark's words over its mark, sticky within its stretch; whole-piece words stay put. */
export const Said = ({ seat, width, lit, tones, onHover, onRemark }: SaidProps) => {
    const { item: remark, spot } = seat;
    if (!spot.words) return null;
    const from = Math.min(spot.xa, spot.words.x - 4);
    const to = Math.max(spot.xb, spot.words.x + width + 4);
    return (
        <div
            data-said={remark.id}
            style={{ position: 'absolute', left: from, width: to - from, top: spot.words.y - 10, height: 20, display: 'flex', pointerEvents: 'none', zIndex: 1 }}
        >
            <div style={{ flex: `0 0 ${String(spot.words.x - 4 - from)}px` }} />
            <svg
                data-words={remark.id}
                data-state={remark.state}
                width={width + 8}
                height={20}
                viewBox={[-4, -10, width + 8, 20].join(' ')}
                style={{ position: 'sticky', left: 2, right: 4, flex: '0 0 auto', display: 'block', pointerEvents: 'auto' }}
                onPointerEnter={() => onHover(remark.id)}
                onPointerLeave={() => onHover(null)}
                onClick={() => onRemark(remark.id)}
            >
                <Words remark={remark} x={0} y={0} width={width} ground lit={lit} tones={tones} />
            </svg>
        </div>
    );
};

interface PreviewProps {
    drag: Drag;
    arrow: string | null;
    frame: Frame;
    tones: Tones;
}

/** The stroke being drawn: the span it would bracket, the box it would draw, or the arrow. */
export const Preview = ({ drag, arrow, frame, tones }: PreviewProps) => {
    const x = Math.min(drag.x0, drag.x1);
    const width = Math.abs(drag.x1 - drag.x0);
    if (arrow) {
        return <path data-preview="arrow" d={arrow} fill="none" stroke={tones.pencil} strokeWidth={1.25} strokeOpacity={0.6} pointerEvents="none" />;
    }
    if (!isFlat(drag)) {
        return (
            <rect
                data-preview="box"
                x={x + 0.5}
                y={Math.min(drag.y0, drag.y1) + 0.5}
                width={width}
                height={Math.abs(drag.y1 - drag.y0)}
                fill="none"
                stroke={tones.pencil}
                strokeDasharray="4 3"
                pointerEvents="none"
            />
        );
    }
    return (
        <g data-preview="span" pointerEvents="none">
            <rect x={x} y={frame.top} width={width} height={frame.bottom - frame.top} fill={tones.pencil} fillOpacity={0.06} />
            {width > 14 && (
                <path
                    d={bracePath(x, x + width, Math.max(drag.y0 - 10, frame.top + 12 + BRACE))}
                    fill="none"
                    stroke={tones.pencil}
                    strokeWidth={1.25}
                    strokeOpacity={0.6}
                />
            )}
        </g>
    );
};

interface HeldProps {
    name: 'pen' | 'popover';
    /** The stretch it may move within, and its place there when the whole stretch is in view. */
    from: number;
    to: number;
    at: number;
    /** The room it has, from the top of the roll down: it hangs from `top`, or stands on `bottom`. */
    top: number;
    bottom: number;
    grows: 'up' | 'down';
    /** Whether a click goes through it to the roll beneath, as one adding a note does. */
    through?: boolean;
    children: ReactNode;
}

/** A desk item held at a place on the roll, sticky to both scroller edges within its stretch. */
export const Held = ({ name, from, to, at, top, bottom, grows, through = false, children }: HeldProps) => (
    <Box
        data-held={name}
        sx={{
            position: 'absolute',
            left: from,
            width: to - from,
            top,
            height: Math.max(0, bottom - top),
            display: 'flex',
            alignItems: grows === 'up' ? 'flex-end' : 'flex-start',
            '@supports (align-items: safe flex-end)': { alignItems: grows === 'up' ? 'safe flex-end' : 'flex-start' },
            pointerEvents: 'none',
            zIndex: 2,
        }}
    >
        {/* [knowledge] A spacer, not a margin, which would stop the sticky box moving left. */}
        <Box sx={{ flex: `0 0 ${String(Math.max(0, at - from))}px` }} />
        <Box
            data-through={through || undefined}
            sx={{
                position: 'sticky',
                left: 8,
                right: 8,
                flex: '0 0 auto',
                maxHeight: grows === 'down' ? '100%' : undefined,
                overflowY: grows === 'down' ? 'auto' : undefined,
                pointerEvents: through ? 'none' : 'auto',
                ...(through && { '& *': { pointerEvents: 'none' } }),
                userSelect: 'text',
            }}
        >
            {children}
        </Box>
    </Box>
);
