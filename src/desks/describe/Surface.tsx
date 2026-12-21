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

/** Delay before a hovered remark plays, and how long it plays on after the pointer leaves. */
const DWELL_MS = 450;
const LINGER_MS = 200;

/** Focus targets that handle Space themselves, as in the editor's own binding. */
const TAKES_SPACE = 'button, summary, [role="button"], [role="combobox"], [role="listbox"], [role="slider"], [contenteditable="true"]';
/** Focus targets that take typing, so typing there does not begin a remark. */
const TAKES_TYPING = `input, textarea, select, ${TAKES_SPACE}`;

/** The roll's two hearings, offered on the app bar's transport. */
const HEARINGS = [
    { hearing: 'played', label: 'The roll, as played' },
    { hearing: 'rendered', label: 'The roll, as the MPM' },
] as const;

const VIEW: RollView = { loudnessGain: 1 };

/** The state the roll shows for a remark. */
const stateOf = (remark: Remark, run: DescriptionRun | null, asked: Asked | undefined): RemarkState => {
    // An answer waiting for approval to displace hand-made calls counts as a question.
    if (asked?.turn || (asked?.answer && !asked.displacing)) return 'pending';
    if (asked?.question || asked?.displacing) return 'question';
    if (asked?.failure) return 'trouble';
    const report = run?.remarks.find((told) => told.id === remark.id);
    if (report?.steps.some((step) => step.error !== undefined || step.withheld !== undefined)) return 'trouble';
    // Nothing has come of the remark yet; one that points to hand-made calls has come to those.
    if (remark.steps.length === 0 && remark.model === null && remark.pointsTo.length === 0) return 'trouble';
    // Every step is behind hand-made calls: the remark has no effect now, which is not an error.
    return report && report.steps.length > 0 && report.steps.every((step) => step.behind !== undefined) ? 'muted' : 'done';
};

interface LiveRollProps extends Omit<DescribeRollProps, 'playheadMs'> {
    line: DescribePlayback['line'];
    playing: boolean;
}

/** The roll with the playhead, turned a page on when the playing reaches its edge. */
const LiveRoll = ({ line, playing, ...roll }: LiveRollProps) => {
    // [knowledge] Only this subscribes to the line, so the desk does not redraw every frame.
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
    /** The remarks, their run, and the operations on them (`useRemarks`). */
    told: Remarks;
    playback: DescribePlayback;
    /** The reader's expert key, and its setter (`null` forgets it). */
    expertKey: string | null;
    onExpertKey: (key: string | null) => void;
    services: Pick<DescribeServices, 'leftIn' | 'expertModel'>;
    startOn?: 'roll' | 'board';
}

/** The describe desk; when not editable, remarks can be opened and heard but nothing is written. */
export const DescribeSurface = ({ told, playback, expertKey, onExpertKey, services, startOn = 'board' }: DescribeSurfaceProps) => {
    const editable = useEditable();
    const { focusCall, activeCallIds } = useCallSelection();
    const { alignment, run, remarks, places, asked } = told;

    /** The remark being written: its subject, its text, and where a whole-piece remark sits. */
    const [draft, setDraft] = useState<{ about: About; at?: WrittenAt; text: string } | null>(null);
    const [open, setOpen] = useState<string | null>(null);
    const [view, setView] = useState<'roll' | 'board'>(startOn);
    /** Whether the board shows the base-text remarks (corrections and readings taken). */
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

    const rest = (id: string | null) => {
        if (id !== null && playback.brought === id) playback.bring(null);
    };
    const close = () => {
        if (hovered !== open) rest(open);
        setOpen(null);
    };

    /** Sets the draft's notes to `ids`, or adds them to those held when `additive`, less `drop`. */
    const take = (ids: readonly string[], kind: Exclude<About['kind'], 'piece'>, additive: boolean, drop?: string) => {
        close();
        const held = draft && draft.about.kind !== 'piece' ? draft.about : null;
        const before = additive && held ? notesAbout(held, notes) : [];
        const wanted = new Set([...before, ...ids]);
        if (drop !== undefined) wanted.delete(drop);
        const picked = notes.filter((note) => wanted.has(note.id));
        // Two kinds of selection combined are a plain set of notes.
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
     * Handles a click on empty paper: closes the open remark; else turns the draft's text into a
     * whole-piece remark written at `at`; else begins one there. The playhead does not move.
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

    /** Gives a whole-piece draft begun without a place (as by typing) the place the roll chose. */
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

    // Hovering a remark plays it brought out; leaving stops that unless the remark is open.
    const dwell = useRef<ReturnType<typeof setTimeout>>(undefined);
    const hover = (id: string | null) => {
        setHovered(id);
        clearTimeout(dwell.current);
        if (id !== null) {
            if (draft || playback.brought === id) return;
            dwell.current = setTimeout(() => {
                const { playback: now, draft: writing } = latest.current;
                // Hovering does not interrupt the roll playing.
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

    // With a remark open, the app bar's Play plays that remark's passage brought out instead.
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
    // [knowledge] Disabled while calls are selected: `EditorHotkeys` deletes those on the same key.
    useHotkeys(
        ['backspace', 'delete'],
        () => {
            if (called !== null) remove(called);
        },
        { enabled: editable && called !== null && activeCallIds.size === 0, preventDefault: true },
        [called, open, hovered, playback],
    );

    // Typing with no draft begins a whole-piece remark.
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
            // An open pen takes the keystroke itself once focused.
            if (field) field.focus();
            else {
                event.preventDefault();
                begin.current(event.key);
            }
        };
        document.addEventListener('keydown', typed);
        return () => document.removeEventListener('keydown', typed);
    }, [typing, begin]);

    // The status line: only problems are put in words; activity shows where it happens.
    const status = !alignment ? 'No score is open.' : (told.problem ?? (run ? run.problems.join(' ') : ''));
    const laying = Boolean(alignment) && told.problem === null && !run;

    const now = useMemo(() => (run ? services.leftIn(run.roll.notes) : null), [run, services]);
    const was = useMemo(() => (told.bare ? services.leftIn(told.bare.roll.notes) : null), [told.bare, services]);

    const openRemark = called === null ? undefined : remarks.find((remark) => remark.id === called);
    /** The range each call acted on, for hand-made calls and remark steps' calls alike. */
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
                {/* An exclusive group reports `null` for a click on the pressed button. */}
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
                        // Seeking leaves the open remark and the draft as they are.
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
                                    // On release, the remark plays again at the new strength.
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
