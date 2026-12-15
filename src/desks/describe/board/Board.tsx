import { PlayArrow, Stop } from '@mui/icons-material';
import { Box, IconButton, InputBase, Typography } from '@mui/material';
import { useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import type { Call } from '../../../model/Work';
import { useCallSelection } from '../../../hooks/CallSelection';
import { useSymbolicZoom } from '../../../hooks/ZoomProvider';
import { useWorkDocument } from '../../../hooks/WorkDocument';
import { deskOfCall } from '../../transformerAliases';
import { byHand, migrated, pointed, released, type Remark } from '../document';
import type { DescribePlayback } from '../playback';
import { groundOf, type Reach } from '../place';
import { WORDS_FAMILY } from '../roll/tones';
import { BADGE_HEIGHT, BADGE_WIDTH, GUTTER, layOut, type BoardBox } from './layout';

/**
 * The board: the remarks as boxes on the bars, each holding the calls it speaks of as badges, and
 * the calls no remark speaks of loose above them, each at where it acts.
 *
 * A badge is dragged into a box to be said of that remark, taken from any other that spoke of it;
 * and out of every box, onto the board, to be loose again. A badge selected drags the selection
 * with it. A click selects a badge, Shift or Cmd adds it; a double click opens the call on its
 * desk. A click on a box selects the calls it speaks of; a double click calls it up on the roll,
 * and one on its words changes them there: Enter, or a click elsewhere, says them anew
 * (`Remarks.reword`, so the calls the expert made of the old words go), and Escape leaves them.
 *
 * The calls the expert made of a remark's words are in its box too, dashed: they are the remark's
 * own, made again on every run, and are not moved.
 *
 * Each box plays its remark alone (`DescribePlayback.bring`): its passage, with what it and the
 * calls in it wrote brought out and every other dimension held back.
 */

const RULER = 20;

/** What a badge calls a call: a word short enough to leave room for its bar. */
const WORDS: Readonly<Record<string, string>> = {
    InsertTempo: 'tempo',
    InsertRubato: 'rubato',
    InsertDynamics: 'dynamics',
    InsertDynamicsGradient: 'gradient',
    InsertTemporalSpread: 'spread',
    InsertMetricalAccentuation: 'accent',
    MergeMetricalAccentuations: 'accent',
    InsertArticulation: 'articulation',
    InsertPedal: 'pedal',
    CorrectPedal: 'pedal fix',
    Modify: 'correction',
    MakeChoice: 'reading',
    StylizeOrnamentation: 'ornament',
};
const wordOf = (name: string) => WORDS[name] ?? (deskOfCall(name, true) ?? name).toLowerCase();
/** Where a badge dropped outside every box lands: in no remark. */
const LOOSE = '';

interface BoardProps {
    remarks: readonly Remark[];
    reaches: ReadonlyMap<string, Reach>;
    notes: readonly { date: number; duration: number }[];
    bars: readonly { n: number; from: number; to: number }[];
    editable: boolean;
    /** Call a remark up, on the roll. */
    onOpen: (id: string) => void;
    /** Hearing a remark alone: what it and the calls it points to wrote brought out. */
    playback: Pick<DescribePlayback, 'bring' | 'brought' | 'playing' | 'pending'>;
    /** Say a remark anew; see `Remarks.reword`. */
    onReword: (id: string, text: string) => void;
}

export const Board = ({ remarks, reaches, notes, bars, editable, onOpen, playback, onReword }: BoardProps) => {
    const { calls, replaceCalls } = useWorkDocument();
    const { activeCallIds, setActiveCallIds, toggleActiveCall, focusCall } = useCallSelection();
    const zoom = useSymbolicZoom();

    const ground = useMemo(() => groundOf(notes), [notes]);
    const byId = useMemo(() => new Map(calls.map((call) => [call.id, call])), [calls]);
    const madeByHand = useMemo(() => new Set(byHand(calls).map((call) => call.id)), [calls]);
    const x = (tick: number) => GUTTER + tick * zoom;
    const layout = useMemo(
        () => layOut({ remarks, calls, reaches, ground, x: (tick) => GUTTER + tick * zoom }),
        [remarks, calls, reaches, ground, zoom],
    );

    /** What is being dragged, and where it would land: a remark, or loose. */
    const [dragged, setDragged] = useState<readonly string[] | null>(null);
    const [target, setTarget] = useState<string | null>(null);
    /** The remark whose words are being changed, and what they are so far. */
    const [writing, setWriting] = useState<{ id: string; text: string } | null>(null);
    /** Escape: the words are let go, and the blur that follows writes nothing. */
    const dropped = useRef(false);

    const write = () => {
        const held = writing;
        setWriting(null);
        if (!held || dropped.current) return;
        const text = held.text.trim();
        if (text !== '' && text !== remarks.find((remark) => remark.id === held.id)?.text) onReword(held.id, text);
    };

    const end = () => {
        setDragged(null);
        setTarget(null);
    };

    const into = (id: string, ids: readonly string[]) => {
        const remark = remarks.find((each) => each.id === id);
        const fresh = ids.filter((each) => !remark?.pointsTo.includes(each));
        if (!remark || fresh.length === 0) return;
        const edit = pointed(migrated(calls), id, { add: fresh });
        replaceCalls(edit.remove, edit.add);
    };

    const loose = (ids: readonly string[]) => {
        const edit = released(migrated(calls), ids);
        replaceCalls(edit.remove, edit.add);
    };

    const start = (event: DragEvent, id: string) => {
        const ids = activeCallIds.has(id) ? [...activeCallIds].filter((each) => madeByHand.has(each)) : [id];
        if (!activeCallIds.has(id)) setActiveCallIds(new Set([id]));
        event.dataTransfer.setData('text/plain', ids.join(' '));
        event.dataTransfer.effectAllowed = 'move';
        setDragged(ids);
    };

    /** A box or the board, as somewhere to drop. */
    const dropOn = (where: string) => ({
        onDragOver: (event: DragEvent) => {
            if (!dragged) return;
            event.preventDefault();
            event.stopPropagation();
            setTarget(where);
        },
        onDrop: (event: DragEvent) => {
            if (!dragged) return;
            event.preventDefault();
            event.stopPropagation();
            if (where === LOOSE) loose(dragged);
            else into(where, dragged);
            end();
        },
    });

    const select = (event: MouseEvent, id: string) => {
        event.stopPropagation();
        if (event.shiftKey || event.metaKey || event.ctrlKey) toggleActiveCall(id);
        else setActiveCallIds(new Set([id]));
    };

    /** The bar a call begins in, where it names a place. */
    const barOf = (id: string) => {
        const tick = reaches.get(id)?.from;
        return tick === undefined ? undefined : bars.findLast((bar) => tick >= bar.from - 1e-6)?.n;
    };

    const badge = (call: Call | undefined, id: string, owned: boolean, left: number, top: number) => {
        const word = call ? wordOf(call.name) : '?';
        const bar = barOf(id);
        const selected = activeCallIds.has(id);
        const movable = editable && !owned && call !== undefined;
        return (
            <Box
                key={id}
                data-badge={id}
                data-owned={owned || undefined}
                draggable={movable}
                onDragStart={movable ? (event) => start(event, id) : undefined}
                onDragEnd={end}
                onClick={(event) => select(event, id)}
                onDoubleClick={() => focusCall(id)}
                title={[
                    `${call ? (deskOfCall(call.name, true) ?? call.name) : 'a call no longer in the document'}${bar === undefined ? '' : `, bar ${String(bar)}`}`,
                    owned ? 'made by the expert from the remark' : '',
                ]
                    .filter(Boolean)
                    .join('\n')}
                sx={{
                    position: 'absolute',
                    left,
                    top,
                    width: BADGE_WIDTH,
                    height: BADGE_HEIGHT,
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    px: 0.75,
                    border: 1,
                    borderStyle: owned ? 'dashed' : 'solid',
                    borderColor: selected ? 'primary.main' : 'text.disabled',
                    borderRadius: '10px',
                    bgcolor: selected ? 'primary.main' : 'background.paper',
                    color: selected ? 'primary.contrastText' : owned ? 'text.secondary' : 'text.primary',
                    fontSize: 11,
                    lineHeight: 1,
                    fontStyle: owned ? 'italic' : undefined,
                    cursor: movable ? 'grab' : 'default',
                    userSelect: 'none',
                    opacity: dragged?.includes(id) ? 0.4 : 1,
                }}
            >
                <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {word}
                </Box>
                <Box component="span" sx={{ flex: 'none', opacity: 0.7 }}>
                    {bar}
                </Box>
            </Box>
        );
    };

    const box = (placed: BoardBox) => {
        const remark = remarks.find((each) => each.id === placed.id);
        if (!remark) return null;
        const on = target === placed.id;
        const sounding = playback.brought === placed.id && (playback.playing || playback.pending);
        const heard = playback.brought === placed.id;
        return (
            <Box
                key={placed.id}
                data-remark-box={placed.id}
                {...(editable && dropOn(placed.id))}
                // A click selects what it speaks of, to drag all of it at once.
                onClick={(event) => {
                    event.stopPropagation();
                    setActiveCallIds(new Set(remark.pointsTo.filter((id) => madeByHand.has(id))));
                }}
                onDoubleClick={() => onOpen(placed.id)}
                title={editable ? `${remark.text}\nDouble-click the words to change them` : remark.text}
                sx={{
                    position: 'absolute',
                    left: placed.x,
                    top: RULER + placed.y,
                    width: placed.width,
                    height: placed.height,
                    boxSizing: 'border-box',
                    border: 1,
                    borderColor: on || heard ? 'primary.main' : 'divider',
                    borderRadius: 1,
                    bgcolor: on ? 'action.hover' : 'background.paper',
                    boxShadow: on ? 2 : 0,
                }}
            >
                {/* The stretch it is about, where the box is wider than that. */}
                {placed.span && (
                    <Box
                        aria-hidden
                        sx={{
                            position: 'absolute',
                            top: -1,
                            left: placed.span.x0,
                            width: placed.span.x1 - placed.span.x0,
                            borderTop: '2px solid',
                            borderColor: 'text.secondary',
                        }}
                    />
                )}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px', pl: '2px', pr: '6px', pt: '3px' }}>
                    <IconButton
                        aria-label={sounding ? `Stop “${remark.text}”` : `Hear “${remark.text}” alone`}
                        title={sounding ? 'Stop' : 'Hear it alone: what it says brought out, everything else held back'}
                        onClick={(event) => {
                            event.stopPropagation();
                            playback.bring(sounding ? null : placed.id);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        sx={{ p: 0, width: 16, height: 16, color: heard ? 'primary.main' : 'text.secondary' }}
                    >
                        {sounding ? <Stop sx={{ fontSize: 14 }} /> : <PlayArrow sx={{ fontSize: 16 }} />}
                    </IconButton>
                    {writing?.id === placed.id ? (
                        <InputBase
                            autoFocus
                            value={writing.text}
                            onChange={(event) => setWriting({ id: placed.id, text: event.target.value })}
                            onFocus={(event) => event.target.select()}
                            onBlur={write}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    (event.target as HTMLElement).blur();
                                } else if (event.key === 'Escape') {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    dropped.current = true;
                                    (event.target as HTMLElement).blur();
                                }
                            }}
                            onClick={(event) => event.stopPropagation()}
                            onDoubleClick={(event) => event.stopPropagation()}
                            inputProps={{ 'aria-label': 'The remark', spellCheck: false }}
                            sx={{
                                flex: 1,
                                minWidth: 0,
                                fontFamily: WORDS_FAMILY,
                                fontSize: 14,
                                lineHeight: '16px',
                                '& input': { p: 0, height: 16 },
                                boxShadow: (theme) => `0 1px 0 ${theme.palette.primary.main}`,
                            }}
                        />
                    ) : (
                        <Typography
                            component="div"
                            onDoubleClick={(event) => {
                                if (!editable) return;
                                event.stopPropagation();
                                dropped.current = false;
                                setWriting({ id: placed.id, text: remark.text });
                            }}
                            sx={{
                                flex: 1,
                                minWidth: 0,
                                fontFamily: WORDS_FAMILY,
                                fontSize: 14,
                                lineHeight: '16px',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                fontStyle: remark.steps.length > 0 ? 'italic' : undefined,
                                cursor: editable ? 'text' : undefined,
                            }}
                        >
                            {remark.text}
                        </Typography>
                    )}
                </Box>
                {placed.badges.map(({ id, owned, x: left, y: top }) => badge(byId.get(id), id, owned, left, top))}
            </Box>
        );
    };

    return (
        <Box
            data-board
            {...(editable && dropOn(LOOSE))}
            onClick={() => setActiveCallIds(new Set())}
            sx={{ position: 'relative', width: '100%', height: '100%', overflow: 'auto', bgcolor: 'background.default' }}
        >
            <Box sx={{ position: 'relative', width: layout.width, height: RULER + layout.height, minHeight: '100%' }}>
                {/* The bars, each a line down the board and its number at the top. */}
                {bars.map((bar) => (
                    <Box
                        key={bar.n}
                        aria-hidden
                        sx={{ position: 'absolute', top: 0, bottom: 0, left: x(bar.from), borderLeft: 1, borderColor: 'divider' }}
                    />
                ))}
                <Box
                    sx={{
                        position: 'sticky',
                        top: 0,
                        height: RULER,
                        zIndex: 2,
                        bgcolor: 'background.default',
                        borderBottom: 1,
                        borderColor: 'divider',
                    }}
                >
                    {bars.map((bar) => (
                        <Typography
                            key={bar.n}
                            variant="caption"
                            color="text.secondary"
                            sx={{ position: 'absolute', left: x(bar.from) + 3, top: 2, lineHeight: '16px' }}
                        >
                            {bar.n}
                        </Typography>
                    ))}
                    <Typography variant="caption" color="text.disabled" sx={{ position: 'absolute', left: 6, top: 2, lineHeight: '16px' }}>
                        whole piece
                    </Typography>
                </Box>

                {/* Where loose calls are, and what a badge dropped outside every box goes back to. */}
                <Box
                    data-loose
                    aria-hidden
                    sx={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: RULER,
                        height: layout.looseHeight,
                        borderBottom: '1px dashed',
                        borderColor: 'divider',
                        bgcolor: target === LOOSE ? 'action.hover' : undefined,
                    }}
                >
                    <Typography variant="caption" color="text.disabled" sx={{ position: 'sticky', left: 6, top: 4, display: 'inline-block', mt: 0.5, ml: 0.75 }}>
                        in no remark
                    </Typography>
                </Box>
                {layout.loose.map(({ id, x: left, y: top }) => badge(byId.get(id), id, false, left, RULER + top))}
                {layout.boxes.map(box)}
            </Box>
        </Box>
    );
};
