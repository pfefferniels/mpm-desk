import { PlayArrow, Stop } from '@mui/icons-material';
import { alpha, Box, IconButton, InputBase, Typography } from '@mui/material';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type MouseEvent } from 'react';
import type { Call } from '../../../model/Work';
import { useCallSelection } from '../../../hooks/CallSelection';
import { useLatest } from '../../../hooks/useLatest';
import { useSymbolicZoom } from '../../../hooks/ZoomProvider';
import { useWorkDocument } from '../../../hooks/WorkDocument';
import { deskOfCall } from '../../transformerAliases';
import { byHand, migrated, pointed, released, type Remark } from '../document';
import type { DescribePlayback } from '../playback';
import { groundOf, type Reach } from '../place';
import { passes, sidesOf, TEXT_CALLS } from '../sides';
import { WORDS_FAMILY } from '../roll/tones';
import { BADGE_HEIGHT, BADGE_WIDTH, GUTTER, layOut, type BoardBox } from './layout';
import { heardAt, tickAt, type Timed } from './now';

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
 * calls in it wrote brought out and every other instruction held back to nothing. Resting on a
 * badge plays its call alone so.
 *
 * The remarks on the base text, which reading is taken and what the roll read wrong, can be left
 * out (`showText`), with the calls of that side no remark speaks of.
 *
 * A new remark is made of calls dropped on the place for it at the top of the gutter, or of those
 * selected when it is clicked: its words are written there, and Escape makes none. A remark said
 * of calls and nothing else goes when its last call is dragged out of it (`document.ts`).
 */

const RULER = 20;
/** The pointer rests this long on a badge before its call is played, and it plays on this long after it has left. */
const DWELL_MS = 450;
const LINGER_MS = 200;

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
/** Where calls dropped make a new remark. */
const NEW = ' new';

interface BoardProps {
    remarks: readonly Remark[];
    reaches: ReadonlyMap<string, Reach>;
    notes: readonly { date: number; duration: number }[];
    bars: readonly { n: number; from: number; to: number }[];
    editable: boolean;
    /** Call a remark up, on the roll. */
    onOpen: (id: string) => void;
    /** Hearing a remark alone: what it and the calls it points to wrote brought out. */
    playback: Pick<DescribePlayback, 'bring' | 'brought' | 'playing' | 'pending' | 'line' | 'moved'>;
    /** The roll's notes, to tell where in the score the line is while a remark plays. */
    clock: readonly Timed[];
    /** The remark chosen: what Play plays, in the spotlight. */
    chosen: string | null;
    onChoose: (id: string | null) => void;
    /** Say a remark anew; see `Remarks.reword`. */
    onReword: (id: string, text: string) => void;
    /** Make a remark said of these calls made by hand; see `Remarks.sayOf`. */
    onSay: (text: string, ids: readonly string[]) => void;
    /**
     * Whether the base text is shown: the remarks on which reading is taken and what the roll
     * read wrong, and the calls of that side no remark speaks of (`sides.ts`).
     */
    showText: boolean;
}

export const Board = ({
    remarks: all,
    reaches,
    notes,
    bars,
    editable,
    onOpen,
    playback,
    clock,
    chosen,
    onChoose,
    onReword,
    onSay,
    showText,
}: BoardProps) => {
    const { calls, replaceCalls } = useWorkDocument();
    const { activeCallIds, setActiveCallIds, toggleActiveCall, focusCall } = useCallSelection();
    const zoom = useSymbolicZoom();

    const ground = useMemo(() => groundOf(notes), [notes]);
    const byId = useMemo(() => new Map(calls.map((call) => [call.id, call])), [calls]);
    const madeByHand = useMemo(() => new Set(byHand(calls).map((call) => call.id)), [calls]);
    /** A remark on the base text alone is left out where it is not shown; one on both sides stays. */
    const remarks = useMemo(
        () =>
            showText
                ? all
                : all.filter((remark) =>
                      passes(
                          'interpretation',
                          sidesOf(remark, (id) => byId.get(id)?.name),
                      ),
                  ),
        [all, showText, byId],
    );
    const x = (tick: number) => GUTTER + tick * zoom;
    const layout = useMemo(
        () =>
            layOut({
                remarks,
                calls,
                reaches,
                ground,
                x: (tick) => GUTTER + tick * zoom,
                ...(!showText && { free: (call) => !TEXT_CALLS.has(call.name) }),
            }),
        [remarks, calls, reaches, ground, zoom, showText],
    );

    // While a remark plays, the calls of it heard where the line is: a store followed, so that
    // the board is drawn again only when they change.
    const sounding = playback.playing ? (remarks.find((remark) => remark.id === playback.brought) ?? null) : null;
    const instructions = useMemo(() => (sounding ? [...sounding.calls, ...sounding.pointsTo] : []), [sounding]);
    const heardNow = useSyncExternalStore(playback.line.subscribe, () =>
        sounding ? heardAt(tickAt(playback.line.read(), clock, playback.moved), instructions, reaches).join(' ') : '',
    );
    const now = useMemo(() => new Set(heardNow ? heardNow.split(' ') : []), [heardNow]);

    // Resting on a badge plays its call alone, as resting on a remark on the roll plays the
    // remark; leaving lets it go. Not while the roll itself plays: that is not interrupted so.
    const dwell = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** The call the pointer started playing, which leaving it stops. */
    const rested = useRef<string | null>(null);
    const heard = useLatest(playback);
    const rest = (id: string | null) => {
        clearTimeout(dwell.current);
        if (id !== null) {
            dwell.current = setTimeout(() => {
                const now = heard.current;
                if (now.playing && now.brought === null) return;
                rested.current = id;
                now.bring(id);
            }, DWELL_MS);
        } else {
            dwell.current = setTimeout(() => {
                const now = heard.current;
                if (rested.current !== null && now.brought === rested.current) now.bring(null);
                rested.current = null;
            }, LINGER_MS);
        }
    };
    useEffect(() => () => clearTimeout(dwell.current), []);

    /** What is being dragged, and where it would land: a remark, or loose. */
    const [dragged, setDragged] = useState<readonly string[] | null>(null);
    const [target, setTarget] = useState<string | null>(null);
    /** The remark whose words are being changed, and what they are so far. */
    const [writing, setWriting] = useState<{
        id: string;
        text: string;
        ids?: readonly string[];
    } | null>(null);
    /** Escape: the words are let go, and the blur that follows writes nothing. */
    const dropped = useRef(false);

    const write = () => {
        const held = writing;
        setWriting(null);
        const letGo = dropped.current;
        dropped.current = false;
        if (!held || letGo) return;
        const text = held.text.trim();
        if (text === '') return;
        if (held.id === NEW) onSay(text, held.ids ?? []);
        else if (text !== remarks.find((remark) => remark.id === held.id)?.text) onReword(held.id, text);
    };

    /** Where words are written, in place: Enter or a click elsewhere says them, Escape lets them go. */
    const pen = (label: string, placeholder?: string) => (
        <InputBase
            autoFocus
            value={writing?.text ?? ''}
            placeholder={placeholder}
            onChange={(event) => setWriting((held) => held && { ...held, text: event.target.value })}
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
            inputProps={{ 'aria-label': label, spellCheck: false }}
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
    );

    /** Words for a new remark said of these calls. */
    const begin = (ids: readonly string[]) => {
        if (ids.length === 0) return;
        setWriting({ id: NEW, text: '', ids });
    };

    const end = () => {
        setDragged(null);
        setTarget(null);
    };

    const into = (id: string, ids: readonly string[]) => {
        const remark = remarks.find((each) => each.id === id);
        const fresh = ids.filter((each) => !remark?.pointsTo.includes(each));
        if (!remark || fresh.length === 0) return;
        const edit = pointed(migrated(calls), id, fresh);
        replaceCalls(edit.remove, edit.add);
    };

    const loose = (ids: readonly string[]) => {
        const edit = released(migrated(calls), ids);
        replaceCalls(edit.remove, edit.add);
    };

    const start = (event: DragEvent, id: string) => {
        const ids = activeCallIds.has(id) ? [...activeCallIds].filter((each) => madeByHand.has(each)) : [id];
        if (!activeCallIds.has(id)) setActiveCallIds(new Set([id]));
        rest(null);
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
            else if (where === NEW) begin(dragged);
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
        const lit = now.has(id);
        const movable = editable && !owned && call !== undefined;
        return (
            <Box
                key={id}
                data-badge={id}
                data-owned={owned || undefined}
                data-heard={lit || undefined}
                draggable={movable}
                onDragStart={movable ? (event) => start(event, id) : undefined}
                onDragEnd={end}
                onClick={(event) => select(event, id)}
                onDoubleClick={() => focusCall(id)}
                onPointerEnter={() => {
                    if (!dragged) rest(id);
                }}
                onPointerLeave={() => rest(null)}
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
                    borderColor: selected || playback.brought === id ? 'primary.main' : 'text.disabled',
                    // Heard now: a ring of its own, which shows on a selected badge as well.
                    boxShadow: (theme) =>
                        lit
                            ? `0 0 0 2px ${theme.palette.warning.main}`
                            : playback.brought === id
                              ? `0 0 0 1px ${theme.palette.primary.main}`
                              : 'none',
                    borderRadius: '10px',
                    bgcolor: (theme) =>
                        selected
                            ? theme.palette.primary.main
                            : lit
                              ? alpha(theme.palette.warning.main, 0.25)
                              : theme.palette.background.paper,
                    transition: 'background-color 80ms, box-shadow 80ms',
                    color: selected ? 'primary.contrastText' : owned ? 'text.secondary' : 'text.primary',
                    fontSize: 11,
                    lineHeight: 1,
                    fontStyle: owned ? 'italic' : undefined,
                    cursor: movable ? 'grab' : 'default',
                    userSelect: 'none',
                    opacity: dragged?.includes(id) ? 0.4 : 1,
                }}
            >
                <Box
                    component="span"
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                    }}
                >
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
        const picked = chosen === placed.id;
        return (
            <Box
                key={placed.id}
                data-remark-box={placed.id}
                aria-current={picked || undefined}
                {...(editable && dropOn(placed.id))}
                // A click chooses the remark, for Play to play, and selects what it speaks of, to
                // drag all of it at once.
                onClick={(event) => {
                    event.stopPropagation();
                    onChoose(placed.id);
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
                    borderColor: on || heard || picked ? 'primary.main' : 'divider',
                    borderRadius: 1,
                    bgcolor: on ? 'action.hover' : 'background.paper',
                    boxShadow: (theme) => (on ? theme.shadows[2] : picked ? `0 0 0 1px ${theme.palette.primary.main}` : 'none'),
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
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '2px',
                        pl: '2px',
                        pr: '6px',
                        pt: '3px',
                    }}
                >
                    <IconButton
                        aria-label={sounding ? `Stop “${remark.text}”` : `Hear “${remark.text}” alone`}
                        title={sounding ? 'Stop' : 'Hear it alone: what it says brought out, everything else held back'}
                        onClick={(event) => {
                            event.stopPropagation();
                            playback.bring(sounding ? null : placed.id);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        sx={{
                            p: 0,
                            width: 16,
                            height: 16,
                            color: heard ? 'primary.main' : 'text.secondary',
                        }}
                    >
                        {sounding ? <Stop sx={{ fontSize: 14 }} /> : <PlayArrow sx={{ fontSize: 16 }} />}
                    </IconButton>
                    {writing?.id === placed.id ? (
                        pen('The remark')
                    ) : (
                        <Typography
                            component="div"
                            onDoubleClick={(event) => {
                                if (!editable) return;
                                event.stopPropagation();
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
            onClick={() => {
                setActiveCallIds(new Set());
                onChoose(null);
            }}
            sx={{
                position: 'relative',
                width: '100%',
                height: '100%',
                overflow: 'auto',
                bgcolor: 'background.default',
            }}
        >
            <Box
                sx={{
                    position: 'relative',
                    width: layout.width,
                    height: RULER + layout.height,
                    minHeight: '100%',
                }}
            >
                {/* The bars, each a line down the board and its number at the top. */}
                {bars.map((bar) => (
                    <Box
                        key={bar.n}
                        aria-hidden
                        sx={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: x(bar.from),
                            borderLeft: 1,
                            borderColor: 'divider',
                        }}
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
                            sx={{
                                position: 'absolute',
                                left: x(bar.from) + 3,
                                top: 2,
                                lineHeight: '16px',
                            }}
                        >
                            {bar.n}
                        </Typography>
                    ))}
                    <Typography
                        variant="caption"
                        color="text.disabled"
                        sx={{
                            position: 'sticky',
                            left: 0,
                            zIndex: 1,
                            display: 'block',
                            boxSizing: 'border-box',
                            width: GUTTER,
                            height: RULER - 1,
                            pt: '2px',
                            pl: '6px',
                            lineHeight: '16px',
                            bgcolor: 'background.default',
                            borderRight: 1,
                            borderColor: 'divider',
                        }}
                    >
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
                />
                {layout.loose.map(({ id, x: left, y: top }) => badge(byId.get(id), id, false, left, RULER + top))}
                {layout.boxes.filter((placed) => placed.span).map(box)}
                {/* Left of the bars, kept in view as the board scrolls: where a new remark is made, and the remarks on the whole piece. */}
                <Box
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        zIndex: 1,
                        pointerEvents: 'none',
                    }}
                >
                    <Box
                        data-gutter
                        sx={{
                            position: 'sticky',
                            left: 0,
                            width: GUTTER,
                            height: '100%',
                            pointerEvents: 'auto',
                            bgcolor: 'background.default',
                            borderRight: 1,
                            borderColor: 'divider',
                        }}
                    >
                        <Typography
                            variant="caption"
                            color="text.disabled"
                            sx={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                top: RULER,
                                height: layout.looseHeight,
                                boxSizing: 'border-box',
                                pt: '6px',
                                pl: '6px',
                                borderBottom: '1px dashed',
                                borderColor: 'divider',
                            }}
                        >
                            in no remark
                        </Typography>
                        {/* Where calls are dropped, or a selection clicked, to make a new remark of them. */}
                        {editable && (
                            <Box
                                data-new-remark
                                {...dropOn(NEW)}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    begin([...activeCallIds].filter((id) => madeByHand.has(id)));
                                }}
                                title="Drop calls here, or click with calls selected, to say something new of them"
                                sx={{
                                    position: 'absolute',
                                    left: layout.fresh.x,
                                    top: RULER + layout.fresh.y,
                                    width: layout.fresh.width,
                                    height: layout.fresh.height,
                                    boxSizing: 'border-box',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'center',
                                    px: '6px',
                                    border: '1px dashed',
                                    borderColor: target === NEW || writing?.id === NEW ? 'primary.main' : 'text.disabled',
                                    borderRadius: 1,
                                    bgcolor: target === NEW ? 'action.hover' : 'background.paper',
                                    color: 'text.secondary',
                                    cursor: 'pointer',
                                }}
                            >
                                {writing?.id === NEW ? (
                                    <>
                                        {pen('A new remark', 'what are they?')}
                                        <Typography variant="caption" color="text.disabled" sx={{ lineHeight: '14px', mt: '2px' }}>
                                            of {String(writing.ids?.length ?? 0)} {writing.ids?.length === 1 ? 'call' : 'calls'}
                                        </Typography>
                                    </>
                                ) : (
                                    <Typography variant="caption">+ new remark: drop calls here</Typography>
                                )}
                            </Box>
                        )}
                        {layout.boxes.filter((placed) => !placed.span).map(box)}
                    </Box>
                </Box>
            </Box>
        </Box>
    );
};
