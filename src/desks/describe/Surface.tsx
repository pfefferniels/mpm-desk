import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { Box, LinearProgress, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { DeskSettings, DeskToolbar } from '../../components/DeskToolbar';
import { APP_BAR_HEIGHT } from '../../components/toolbar/EditorAppBar';
import { ToolCheckbox } from '../../components/toolbar/ToolCheckbox';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import type { DescriptionRun } from '../../fitting/description/client';
import { useCallSelection } from '../../hooks/CallSelection';
import { useEditable } from '../../hooks/Editing';
import { usePhysicalZoom } from '../../hooks/ZoomProvider';
import { useLatest } from '../../hooks/useLatest';
import { useTransportOptions } from '../../hooks/Transport';
import { groundOf, notesOf, spellingOf } from './adapter';
import type { Asked } from './asking';
import { Board } from './board/Board';
import { byHand, type Remark } from './document';
import { ExpertKey, KeyField } from './ExpertKey';
import { Match } from './Match';
import { Pen } from './Pen';
import type { DescribePlayback } from './playback';
import { RemarkCard } from './RemarkCard';
import { DescribeRoll, type DescribeRollProps } from './roll/DescribeRoll';
import { xOf } from './roll/geometry';
import { aboutOf, endOf, notesOf as notesAbout, wholePiece } from './roll/strokes';
import type { About, RemarkState, RollRemark, RollView, WrittenAt } from './roll/types';
import type { DescribeServices } from './services';
import { passes, sidesOf } from './sides';
import type { Remarks } from './useRemarks';
import { askedFor } from './words';

/** The pointer rests this long on a remark before it is played, and it plays on this long after the pointer has left. */
const DWELL_MS = 450;
const LINGER_MS = 200;

/** What takes Space for its own, wherever the focus is: as the editor's own binding has it. */
const TAKES_SPACE = 'button, summary, [role="button"], [role="combobox"], [role="listbox"], [role="slider"], [contenteditable="true"]';
/** What takes what is typed, so that typing there does not start a remark. */
const TAKES_TYPING = `input, textarea, select, ${TAKES_SPACE}`;

/** The two hearings of the roll, as the app bar's transport offers them. */
const HEARINGS = [
    { hearing: 'played', label: 'The roll, as played' },
    { hearing: 'rendered', label: 'The roll, as the MPM' },
] as const;

/** The roll is drawn by spelling, with the shadows of the notes behind them, at its own loudness. */
const VIEW: RollView = { loudnessGain: 1 };

/** How a remark stands, for the roll to show. */
const stateOf = (remark: Remark, run: DescriptionRun | null, asked: Asked | undefined): RemarkState => {
    // Waiting for the reader's word on what it would take the place of is a question too.
    if (asked?.turn || (asked?.answer && !asked.displacing)) return 'pending';
    if (asked?.question || asked?.displacing) return 'question';
    if (asked?.failure) return 'trouble';
    const report = run?.remarks.find((told) => told.id === remark.id);
    if (report?.steps.some((step) => step.error !== undefined || step.withheld !== undefined)) return 'trouble';
    // Words that nothing has come of yet: kept, and not what the roll shows. Words said of what was
    // made by hand have come to those calls.
    if (remark.steps.length === 0 && remark.model === null && remark.pointsTo.length === 0) return 'trouble';
    // Every step behind what was made by hand: it says nothing at the moment, and nothing is wrong.
    return report && report.steps.length > 0 && report.steps.every((step) => step.behind !== undefined) ? 'muted' : 'done';
};

interface LiveRollProps extends Omit<DescribeRollProps, 'playheadMs'> {
    line: DescribePlayback['line'];
    playing: boolean;
}

/**
 * The roll with the line where the playing is.
 *
 * Apart from the desk so that the desk is not drawn again thirty times a second: the line is a
 * store, and only this follows it. The roll's layers hold still under a prop that is the line's
 * alone.
 *
 * While it plays, the roll is turned a page on when the line reaches its edge.
 */
const LiveRoll = ({ line, playing, ...roll }: LiveRollProps) => {
    const ms = useSyncExternalStore(line.subscribe, line.read);
    const pxPerSecond = usePhysicalZoom();
    const holder = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const scroller = holder.current?.querySelector('[data-layer="roll"]')?.parentElement;
        if (!playing || !scroller) return;
        const x = xOf(ms, pxPerSecond) - scroller.scrollLeft;
        if (x > scroller.clientWidth - 36 && x < scroller.clientWidth + 260) scroller.scrollLeft += x - 48;
    }, [ms, playing, pxPerSecond]);

    return (
        <div ref={holder} style={{ width: '100%', height: '100%' }}>
            <DescribeRoll {...roll} playheadMs={playing || ms > 0 ? ms : null} />
        </div>
    );
};

interface DescribeSurfaceProps {
    /** The remarks, the run they come to, and what can be done with one; see `useRemarks`. */
    told: Remarks;
    /** Hearing the roll. */
    playback: DescribePlayback;
    /** The reader's own key, and how it is kept or forgotten. */
    expertKey: string | null;
    onExpertKey: (key: string | null) => void;
    services: Pick<DescribeServices, 'leftIn' | 'expertModel'>;
    /** Which view the desk opens on: the board, unless said otherwise. */
    startOn?: 'roll' | 'board';
}

/**
 * The describe desk as the reader has it: the roll, the pen, a remark called up, and the hearing.
 *
 * A reader describes a recorded performance in their own words, on its piano roll, and never has
 * to know MPM. The roll shows the notes as the MPM so far renders them, each over its shadow, the
 * same note as it was played. A stroke or a click says what a remark is about, the pen says it,
 * and an expert turns it into steps of the fitting chain; the document is run again, and the
 * notes go to where it now has them. A click on the paper where nothing is begins a remark about
 * the whole piece, which is written there and stays there.
 *
 * ## What is whose
 *
 * - **The document** holds the remarks: one `Describe` call each, with the calls it became after
 *   it. Every change to it is one edit (`document.ts`, `useRemarks`).
 * - **The session** (`asking.ts`) holds what is going on between a remark and the expert, which is
 *   not true of the document and has to outlast this component; and an answer that waits for the
 *   reader's word, because written as it is it would take the place of calls made by hand.
 * - **This component** holds what belongs to the reader's hand: what is being pointed at, what is
 *   being written, which remark is called up.
 *
 * What reaches outside the page is handed in as what it answered: the piano as `playback`, the
 * expert behind `told`. So this draws the same with all of it scripted.
 *
 * ## Which remarks
 *
 * All of them, or those on one side of the work (`sides.ts`): the base text, which reading is
 * taken and what the roll read wrong, or the interpretation. A remark nothing has come of yet is
 * on neither, and stays in view whichever is shown.
 *
 * ## The board
 *
 * What the desk opens on: in place of the roll, the remarks as boxes on the bars, each holding the
 * calls it speaks of, and the calls no remark speaks of loose above them; a call is dragged from
 * one to another (`Board`), or dropped where a new remark is made of them. The remarks on the base
 * text can be left out of it.
 *
 * A remark is chosen with a click on its box, or by calling it up on the roll; Play then plays its
 * passage alone, its own instructions brought out and every other held back to nothing, and the
 * board lights the calls heard where the line is.
 *
 * ## In the viewer
 *
 * The roll, the remarks and the hearing: a remark can be called up to read what it became, and
 * rested on to hear it brought out. Nothing is written or asked.
 */
export const DescribeSurface = ({ told, playback, expertKey, onExpertKey, services, startOn = 'board' }: DescribeSurfaceProps) => {
    const editable = useEditable();
    const { focusCall, activeCallIds } = useCallSelection();
    const { alignment, run, remarks, places, asked } = told;

    // -----------------------------------------------------------------------------------------
    // The roll
    // -----------------------------------------------------------------------------------------

    /**
     * What is in hand, and what has been written of it so far; for a remark about the whole piece,
     * where on the roll it is written, once the roll has said.
     */
    const [draft, setDraft] = useState<{ about: About; at?: WrittenAt; text: string } | null>(null);
    /** The remark called up. */
    const [open, setOpen] = useState<string | null>(null);
    /** The roll, or the board: the remarks as boxes holding the calls they speak of (`Board`). */
    const [view, setView] = useState<'roll' | 'board'>(startOn);
    /** Whether the board shows the remarks on the base text: corrections, and the readings taken. */
    const [showText, setShowText] = useState(true);
    const [hovered, setHovered] = useState<string | null>(null);

    const spelling = useMemo(() => spellingOf(alignment ?? { allNotes: [] }), [alignment]);
    const ground = useMemo(() => (run && alignment ? groundOf(run.roll, alignment) : null), [run, alignment]);
    const notes = useMemo(() => (run ? notesOf(run.roll, spelling, playback.moved) : []), [run, spelling, playback.moved]);
    const madeByHand = useMemo(() => new Map(byHand(told.ran).map((call) => [call.id, call])), [told.ran]);
    const end = run?.roll.end ?? endOf(notes, ground?.bars ?? []);
    const bars = ground?.bars;

    const onRoll = useMemo(
        () =>
            new Set(
                remarks
                    .filter((remark) => passes('interpretation', sidesOf(remark, (id) => madeByHand.get(id)?.name)))
                    .map((remark) => remark.id),
            ),
        [remarks, madeByHand],
    );
    const present = (id: string | null) => (id !== null && places.has(id) && onRoll.has(id) ? id : null);
    const called = present(open);
    const lit = called ?? present(hovered) ?? present(playback.brought);
    const evidence = useMemo(
        () => new Set(run?.remarks.find((report) => report.id === lit)?.steps.flatMap((step) => step.evidence) ?? []),
        [run, lit],
    );
    const rollRemarks = useMemo(
        () =>
            remarks
                .filter((remark) => onRoll.has(remark.id))
                .map((remark): RollRemark => ({
                    id: remark.id,
                    text: remark.text,
                    about: places.get(remark.id) ?? wholePiece(end),
                    state: stateOf(remark, run, asked.get(remark.id)),
                    at: remark.at,
                })),
        [remarks, onRoll, places, end, run, asked],
    );

    const latest = useLatest({ open, playback, draft });

    // -----------------------------------------------------------------------------------------
    // The reader's hand
    // -----------------------------------------------------------------------------------------

    const rest = (id: string | null) => {
        if (id !== null && playback.brought === id) playback.bring(null);
    };
    const close = () => {
        if (hovered !== open) rest(open);
        setOpen(null);
    };

    /** Notes taken in hand: alone, or with those already held. */
    const take = (ids: readonly string[], kind: Exclude<About['kind'], 'piece'>, additive: boolean, drop?: string) => {
        close();
        const held = draft && draft.about.kind !== 'piece' ? draft.about : null;
        const before = additive && held ? notesAbout(held, notes) : [];
        const wanted = new Set([...before, ...ids]);
        if (drop !== undefined) wanted.delete(drop);
        const picked = notes.filter((note) => wanted.has(note.id));
        // Two kinds of selection put together are a set of notes.
        const together = additive && held && held.kind !== kind ? 'notes' : kind;
        const text = draft?.text ?? '';
        if (picked.length === 0) setDraft(text.trim() === '' ? null : { about: wholePiece(end), text });
        else setDraft({ about: aboutOf(together, picked, notes, end), text });
    };

    const pick = (id: string, additive: boolean) => {
        const held = draft && draft.about.kind !== 'piece' ? notesAbout(draft.about, notes) : [];
        if (additive && held.includes(id)) take([], draft?.about.kind === 'piece' || !draft ? 'notes' : draft.about.kind, true, id);
        else take([id], 'notes', additive);
    };

    const stroke = (about: About, additive: boolean) => {
        if (additive && about.kind !== 'piece') take(about.notes, about.kind, true);
        else {
            close();
            setDraft({ about, text: draft?.text ?? '' });
        }
    };

    /**
     * A click on the paper where nothing is. What is called up is put away; else what is in hand
     * let go, though what has been written of it is kept and is now about the whole piece, written
     * there. With nothing in hand, a remark about the whole piece is begun there. The line stays
     * where it is: it is the ruler's to set.
     */
    const blank = (at: WrittenAt) => {
        if (called !== null) {
            close();
            return;
        }
        if (!editable) return;
        if (draft) {
            setDraft(draft.text.trim() === '' ? null : { about: wholePiece(end), at, text: draft.text });
            return;
        }
        setDraft({ about: wholePiece(end), at, text: '' });
    };

    /** A remark about the whole piece begun at no place, as by typing, is written where the roll puts it. */
    const place = (at: WrittenAt) =>
        setDraft((held) => (held && held.about.kind === 'piece' && !held.at ? { ...held, at } : held));


    const describe = () => {
        const text = draft?.text.trim() ?? '';
        if (!draft || text === '') return;
        told.make(text, draft.about, draft.at);
        setDraft(null);
    };

    const remove = (id: string) => {
        rest(id);
        setOpen(null);
        told.remove(id);
    };

    // Resting on a remark plays it brought out; leaving puts everything back, unless the remark
    // is the one called up.
    const dwell = useRef<ReturnType<typeof setTimeout>>(undefined);
    const hover = (id: string | null) => {
        setHovered(id);
        clearTimeout(dwell.current);
        if (id !== null) {
            if (draft || playback.brought === id) return;
            dwell.current = setTimeout(() => {
                const { playback: now, draft: writing } = latest.current;
                // Not while the roll itself plays: resting on a remark is not a way to interrupt it.
                if (!writing && !(now.playing && now.brought === null)) now.bring(id);
            }, DWELL_MS);
        } else {
            dwell.current = setTimeout(() => {
                const { playback: now, open: kept } = latest.current;
                if (now.brought !== null && now.brought !== kept) now.bring(null);
            }, LINGER_MS);
        }
    };
    useEffect(() => () => clearTimeout(dwell.current), []);

    const callUp = (id: string) => {
        setDraft(null);
        if (open === id) close();
        else {
            if (hovered !== open) rest(open);
            setOpen(id);
        }
    };

    // The roll, as played and as the MPM renders it, on the app bar's transport: Play and Space
    // play it from the line while this desk is open, and the menu turns from one hearing to the
    // other where it plays. With a remark chosen, Play plays that remark's passage instead. While
    // a remark is brought out, it is that passage that sounds, and playing the roll lets the
    // remark go first.
    const sounding = playback.playing || playback.pending;
    useTransportOptions(
        HEARINGS.map(({ hearing, label }) => ({
            key: hearing,
            label,
            ...(!run && { unavailable: 'Laying out the roll…' }),
            sounding: sounding && playback.hearing === hearing,
            pending: playback.pending && playback.hearing === hearing,
            preferred: playback.hearing === hearing,
            play: () => {
                playback.setHearing(hearing);
                // A remark chosen is what plays: its passage, what it says in the spotlight and
                // everything else held back to nothing.
                if (open !== null && places.has(open)) {
                    playback.bring(open);
                    return;
                }
                if (sounding && playback.brought === null) return;
                playback.stop();
                playback.toggle();
            },
            stop: () => {
                playback.bring(null);
                playback.stop();
            },
        })),
    );
    useHotkeys(
        'escape',
        () => {
            if (called !== null) close();
            else setDraft(null);
        },
        [called, open, hovered, playback],
    );
    // Backspace deletes the remark called up, as it deletes selected calls elsewhere; with calls
    // selected it is theirs (`EditorHotkeys`), so that one press never takes both.
    useHotkeys(
        ['backspace', 'delete'],
        () => {
            if (called !== null) remove(called);
        },
        { enabled: editable && called !== null && activeCallIds.size === 0, preventDefault: true },
        [called, open, hovered, playback],
    );

    // With nothing in hand, what is typed is about the whole piece: on the roll, where the pen is.
    const begin = useLatest((typed: string) => {
        close();
        setDraft({ about: wholePiece(end), text: typed });
    });
    const typing = editable && view === 'roll';
    useEffect(() => {
        if (!typing) return;
        const typed = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key.length !== 1 || event.key === ' ') return;
            if (event.target instanceof Element && event.target.closest(TAKES_TYPING)) return;
            const field = document.querySelector<HTMLTextAreaElement>('[data-pen] textarea');
            // A pen that is open takes the letter itself, once it has the focus.
            if (field) field.focus();
            else {
                event.preventDefault();
                begin.current(event.key);
            }
        };
        document.addEventListener('keydown', typed);
        return () => document.removeEventListener('keydown', typed);
    }, [typing, begin]);

    // -----------------------------------------------------------------------------------------
    // What is said under the roll
    // -----------------------------------------------------------------------------------------

    // Only what goes wrong is put in words. What the desk is busy with shows where it happens: a
    // remark being read pulses on the roll, one brought out is lit, one waiting for a word wears
    // its question, and the piano loading turns the app bar's Play into a ring.
    const status = !alignment ? 'No score is open.' : (told.problem ?? (run ? run.problems.join(' ') : ''));
    const laying = Boolean(alignment) && told.problem === null && !run;

    const now = useMemo(() => (run ? services.leftIn(run.roll.notes) : null), [run, services]);
    const was = useMemo(() => (told.bare ? services.leftIn(told.bare.roll.notes) : null), [told.bare, services]);

    const openRemark = called === null ? undefined : remarks.find((remark) => remark.id === called);
    /** Where each call acted: one made by hand as the run read it, one of a remark's steps where that step did. */
    const reaches = useMemo(
        () =>
            new Map([
                ...(run?.remarks ?? []).flatMap((report) =>
                    report.steps.flatMap((step) => step.calls.map((id) => [id, step.range] as const)),
                ),
                ...Object.entries(run?.reaches ?? {}),
            ]),
        [run],
    );
    const keyField = <KeyField held={expertKey} onChange={onExpertKey} model={services.expertModel} />;

    return (
        <Box data-describe-desk sx={{ display: 'flex', flexDirection: 'column', height: `calc(100dvh - ${String(APP_BAR_HEIGHT)}px)` }}>
            <DeskToolbar>
                {/* An exclusive group answers a click on the pressed button with `null`: that
                    click leaves the switch where it was. */}
                <ToolGroup label="View">
                    <ToggleButtonGroup
                        value={view}
                        exclusive
                        size="small"
                        onChange={(_, next: 'roll' | 'board' | null) => {
                            if (next !== null) setView(next);
                        }}
                    >
                        <ToggleButton value="roll">Roll</ToggleButton>
                        <ToggleButton value="board">Board</ToggleButton>
                    </ToggleButtonGroup>
                </ToolGroup>
                {view === 'board' && (
                    <ToolGroup>
                        <ToolCheckbox
                            checked={showText}
                            onChange={setShowText}
                            label="Base text"
                            tooltip="The remarks on corrections and on the readings taken"
                        />
                    </ToolGroup>
                )}
                {/* What is heard, and Play, are the app bar's: see the options offered above. How
                    strongly a remark is brought out is on its card. */}
                <ToolGroup label="Match">
                    <Match now={now} was={was} stale={told.stale} />
                </ToolGroup>
            </DeskToolbar>
            {editable && (
                <DeskSettings>
                    <ExpertKey held={expertKey} onChange={onExpertKey} model={services.expertModel} />
                </DeskSettings>
            )}

            <Box sx={{ flex: '1 1 auto', minHeight: 0 }}>
                {laying && <LinearProgress aria-label="Laying out the roll" sx={{ height: 2 }} />}
                {run && ground && alignment && view === 'board' && (
                    <Board
                        remarks={remarks}
                        reaches={reaches}
                        notes={alignment.allNotes}
                        bars={ground.bars}
                        editable={editable}
                        onOpen={(id) => {
                            setDraft(null);
                            setOpen(id);
                            setView('roll');
                        }}
                        playback={playback}
                        clock={run.roll.notes}
                        chosen={open}
                        onChoose={setOpen}
                        onReword={(id, text) => told.reword(id, text)}
                        onSay={(text, ids) => told.sayOf(text, ids)}
                        showText={showText}
                    />
                )}
                {run && ground && view === 'roll' && (
                    <LiveRoll
                        line={playback.line}
                        playing={playback.playing}
                        notes={notes}
                        {...ground}
                        remarks={rollRemarks}
                        draft={editable ? (draft?.about ?? null) : null}
                        draftAt={editable ? (draft?.at ?? null) : null}
                        lit={lit}
                        evidence={evidence}
                        view={VIEW}
                        editable={editable}
                        onPick={pick}
                        onStroke={stroke}
                        onRemark={callUp}
                        onHover={hover}
                        // The ruler sets the line, and nothing else; what is called up or in hand stays.
                        onSeek={playback.seek}
                        onBlank={blank}
                        onPlace={place}
                        pen={
                            editable && draft ? (
                                <Pen
                                    value={draft.text}
                                    onChange={(text) => setDraft((held) => held && { ...held, text })}
                                    placeholder={askedFor(draft.about, bars ?? [])}
                                    onSend={describe}
                                    onDrop={() => setDraft(null)}
                                />
                            ) : undefined
                        }
                        popover={
                            openRemark ? (
                                <RemarkCard
                                    key={openRemark.id}
                                    remark={openRemark}
                                    place={places.get(openRemark.id) ?? wholePiece(end)}
                                    report={run.remarks.find((report) => report.id === openRemark.id) ?? null}
                                    asked={asked.get(openRemark.id) ?? null}
                                    bars={bars ?? []}
                                    madeByHand={madeByHand}
                                    editable={editable}
                                    hasKey={told.canAsk}
                                    keyField={keyField}
                                    onReword={(text) => told.reword(openRemark.id, text)}
                                    onAsk={() => told.ask(openRemark.id)}
                                    onStop={() => told.stop(openRemark.id)}
                                    onDelete={() => remove(openRemark.id)}
                                    onReply={(answer) => told.reply(openRemark.id, answer)}
                                    onReplace={() => told.replace(openRemark.id)}
                                    onKeep={() => told.keep(openRemark.id)}
                                    onOpenCall={focusCall}
                                    strength={playback.strength}
                                    onStrength={playback.setStrength}
                                    // Let go, the remark is played again, to hear what was set.
                                    onStrengthSet={() => playback.bring(openRemark.id)}
                                />
                            ) : undefined
                        }
                    />
                )}
            </Box>

            {status !== '' && (
                <Typography
                    data-status
                    variant="caption"
                    color={told.problem !== null ? 'error' : 'text.secondary'}
                    sx={{
                        flex: '0 0 auto',
                        px: 1.5,
                        py: 0.5,
                        borderTop: 1,
                        borderColor: 'divider',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                    }}
                >
                    {status}
                </Typography>
            )}
        </Box>
    );
};
