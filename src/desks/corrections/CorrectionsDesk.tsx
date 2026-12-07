import { useCallback, useMemo, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { Box } from '@mui/material';
import { Check, Clear, UnfoldMore } from '@mui/icons-material';
import type { ScopedTransformerViewProps } from '../TransformerViewProps';
import {
    Modify,
    type ExpansionOptions,
    type ModifyOptions,
    type ModifySelector,
    type ShiftOptions,
} from '../../fitting/transformers/modification/Modify';
import { CorrectPedal } from '../../fitting/transformers/modification/CorrectPedal';
import { sameTravel } from '../../performance/pedalTravel';
import { DeskToolbar } from '../../components/DeskToolbar';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import { ToolbarButton } from '../../components/toolbar/ToolbarButton';
import { PlotSwitch, type Plot } from '../PlotSwitch';
import { usePlotInFront } from '../usePlotInFront';
import { SpelledToggle } from '../pitch/SpelledToggle';
import { selectorWords } from '../selection';
import { coveredBy, useEventSelection } from './useEventSelection';
import { useCorrectionDeltas } from './useCorrectionDeltas';
import { useLineGhosts } from './useLineGhosts';
import type { LineDraft } from './lineDraft';
import { VelocityPlot } from './VelocityPlot';
import { TimingRoll, type TimingAspect, type TimingPreview } from './TimingRoll';
import { ExpandDialog } from './ExpandDialog';
import { ChangeDialog } from './ChangeDialog';
import { CorrectionsList } from './CorrectionsList';
import { correctionsOf, type Correction } from './describeCorrection';
import { useEditable } from '../../hooks/Editing';
import { useCallSelection } from '../../hooks/CallSelection';
import { useWorkDocument } from '../../hooks/WorkDocument';
import { isCallOf } from '../../fitting/calls';
import type { Call } from '../../model/Work';
import type { AlignedNote, AlignedPedal, Alignment } from '../../fitting/alignment';
import { withDraft } from './lineDraft';
import { drafted, type Unfitted } from './drafted';
import { HearTools } from '../compare/HearTools';
import { light, PLAYING_STYLE, quoted } from '../compare/light';
import { useComparePlayback } from '../compare/useComparePlayback';
import { heardOf, passageAround, type Version } from '../compare/versions';
import { useStopPlayback } from '../../hooks/PlaybackProvider';

/** A shift of the selected events in one aspect, or one press's line as drafted. */
type Draft = { aspect: ModifyOptions['aspect']; change: number } | LineDraft;

/** A shift as this desk makes one: of what was selected, since a drag needs something to hold. */
type SelectedShift = ShiftOptions & ModifySelector;

/** The call sent and not yet answered by a fit. */
type Pending =
    | { call: 'shift'; options: SelectedShift }
    | { call: 'line'; draft: LineDraft }
    | { call: 'expansion'; id: string }
    /** A correction said again from the list: `was` is the call as the fit still has it. */
    | { call: 'edit'; was: Call };

/**
 * The plot a correction is drawn on: a press's line and a shift in time on the roll, a velocity on
 * the velocity plot. None for a call this desk did not make.
 */
const plotOf = ({ name, options }: Call): Plot | undefined => {
    if (name === 'CorrectPedal') return 'timing';
    if (name !== 'Modify') return undefined;
    return options.aspect === 'velocity' ? 'velocity' : 'timing';
};

const signed = (change: number) => `${change > 0 ? '+' : ''}${String(change)}`;

/** Whether the drafted line says anything the recording does not. */
const lineChanged = ({ change, before }: LineDraft): boolean =>
    before === null || 'remove' in change || !sameTravel(before, change.travel);

const lineLabel = ({ change, before }: LineDraft): string =>
    'remove' in change
        ? 'Remove 1 pedal'
        : before === null && 'type' in change
          ? `Add 1 ${change.type} pedal`
          : 'Apply line to 1 pedal';

const lineTooltip = ({ change, before }: LineDraft): string =>
    'remove' in change
        ? 'Drop the press from the recording'
        : before === null && 'type' in change
          ? `Add a ${change.type} press the roll lacks`
          : 'Redraw the line of the press';

/** The three ways a passage is heard here: as the roll read it, as corrected, and with the draft. */
const AS_READ = 'as read';
const CORRECTED = 'corrected';
const DRAFT = 'draft';

/**
 * The dates of the notes struck while a press is down, which are where it is in the score; with
 * none, those of the notes either side of it.
 */
const heldOver = (pedal: AlignedPedal, notes: readonly AlignedNote[]): number[] => {
    const from = pedal['milliseconds.date'];
    const to = pedal['milliseconds.date.end'];
    const under = notes.filter((note) => note['milliseconds.date'] >= from && note['milliseconds.date'] <= to);
    if (under.length > 0) return under.map((note) => note.date);
    const before = notes.filter((note) => note['milliseconds.date'] < from);
    const after = notes.filter((note) => note['milliseconds.date'] > to);
    const latest = before.reduce<AlignedNote | undefined>(
        (last, note) => (!last || note['milliseconds.date'] > last['milliseconds.date'] ? note : last),
        undefined,
    );
    const earliest = after.reduce<AlignedNote | undefined>(
        (first, note) => (!first || note['milliseconds.date'] < first['milliseconds.date'] ? note : first),
        undefined,
    );
    return [latest, earliest].flatMap((note) => (note ? [note.date] : []));
};

/** Why a recording cannot be heard as one: its readings still stand side by side. */
const unheard = (alignment: Alignment): string | undefined => {
    const unchosen = alignment.unchosenNotes();
    return unchosen > 0
        ? `Choose a base text first: ${String(unchosen)} notes still have several readings, which would sound together`
        : undefined;
};

/**
 * Corrections to the recording.
 *
 * ## What this desk is not
 *
 * It writes no performance instruction. `Modify` and `CorrectPedal` are among the calls that edit
 * the *ground* a performance is fitted to rather than the performance itself: `MakeChoice` picks
 * between the readings of a passage, these correct the reading that was picked, and
 * `InsertMetadata` says who did the picking. None of them puts anything in the MPM, which is why
 * they are grouped together in the aspect menu. A correction states that the roll scan read
 * something wrong rather than claiming anything about the performance.
 *
 * ## The selector says what, the grab says which property
 *
 * One click model over two plots. What was clicked becomes the call's selector — a list of note
 * ids, a stretch of the tick grid, a list of pedal ids — and where it was grabbed becomes the
 * aspect: a dot on the velocity plot can only be dragged up and down, and on the roll the body of
 * an event is its attack while its right edge is its release. So the two questions a shift
 * asks are answered by two different parts of the same gesture, and neither needs a control.
 *
 * A pedal's line is the third kind of grab: a handle on it, a flat run of it, or the lane it is
 * missing from. Those make a `CorrectPedal`, which is about one press and states its whole line.
 *
 * A drag is a *draft*: nothing is sent until Apply, and until then the displaced events and the
 * blue ghost behind them are the whole of the preview.
 *
 * ## An expansion, typed rather than dragged
 *
 * The one call here that is not a gesture. A `Modify` moves its events by a constant, which is
 * the drag, or along a scale: an expansion maps a range of recorded values onto another — the
 * roll's softest velocity to a softer one, its loudest to somewhat less — so it is stated as
 * points in a dialog. It takes the selection as its selector, as a shift does, and with nothing
 * selected it is about every event of the part: the case it is made for, a claim about the scale
 * the whole roll was recorded on.
 *
 * ## The corrections already made
 *
 * Every correction the document holds that the plot in front draws, in the order the chain runs
 * them. A correction writes no instruction, so nothing else on the plot stands for one: this is
 * where one is selected — which rings what it changed — said again (Edit…) or taken back (✕). An
 * edit keeps the call where it stands, under its id; see `edit-call` in `workReducer.ts`.
 *
 * On the velocity plot they are drawn on the plot itself, each as a mark under the stretch of the
 * score it reaches, in a lane that scrolls and zooms with the dots (`CorrectionLane`). On the roll
 * they are still a list under it: a correction there is a shift in time or a press's line, and a
 * mark under a stretch of the score would not say which.
 *
 * ## What it draws
 *
 * The recording as the corrections left it (`plotsCorrected` in the desk registry), not as the
 * whole chain did: the fitters after them write back into the recording what they have explained,
 * and a chord the dynamics gradient has read shows one velocity where the roll has several.
 *
 * ## Heard before and after
 *
 * A correction is a claim about what the roll sounded like, and the ear checks it best. The bars
 * of what is selected, or the whole piece, can be played as the roll read it (`chosen`), as the
 * corrections left it, and with the correction being drafted, which is heard before it is
 * applied, and changes as the drag does. A change of version while it plays goes on from the same
 * place in the score (`../compare`), and the loop plays it over for as long as it takes to hear the
 * difference. A line being drawn is played over the bars of its press.
 *
 * ## In the viewer
 *
 * The two plots and the switch between them, the transport, and nothing that makes a correction: no selection,
 * no drag, no line, no Apply or Expand, no Edit… or ✕. What the chain corrected is still drawn as
 * it always is, as the grey ghost each event or press carries back to where the roll had it, and
 * the events a selected call corrected are marked in the evidence colour. The marks under the
 * dots, and the list under the roll, still select.
 */
export const CorrectionsDesk = ({
    part,
    msm,
    chosen,
    addTransformer,
}: ScopedTransformerViewProps<Modify | CorrectPedal>) => {
    const editable = useEditable();
    const { activeEvidence, activeCallIds, setActiveCallIds, toggleActiveCall, removeCall } =
        useCallSelection();
    // From the document rather than the selection, whose `calls` deliberately re-renders nothing:
    // the list has to lose a correction the moment it is taken back, not when the fit answers.
    const { calls: held, editCall } = useWorkDocument();
    const corrections = useMemo(() => correctionsOf(held, part), [held, part]);

    // Which plot is in front, and so which of the recording's properties is being corrected.
    const [plot, setPlot] = usePlotInFront(plotOf, 'velocity');
    // How the timing roll draws its notes: kept here, so that it outlasts a turn on the velocity plot.
    const [spelled, setSpelled] = useState(true);
    const [draft, setDraft] = useState<Draft>();
    const [pending, setPending] = useState<Pending>();
    const [expanding, setExpanding] = useState(false);
    const [editing, setEditing] = useState<Correction>();

    const { selection, select, clear, selected } = useEventSelection(msm, part);

    // The optimistic preview is answered by the next fit: once the corrected value is in `msm`
    // there is nothing left to preview, and the call's own grey ghost takes over. Adjusted during
    // render — React's way of reacting to a changed prop — rather than in an effect, which would
    // commit the stale preview over the new fit for one frame.
    const [lastFit, setLastFit] = useState({ msm, part });
    if (lastFit.msm !== msm || lastFit.part !== part) {
        setPending(undefined);
        if (lastFit.part !== part) {
            setDraft(undefined);
            setExpanding(false);
            setEditing(undefined);
            clear();
        }
        setLastFit({ msm, part });
    }

    const pendingModify = pending?.call === 'shift' ? pending.options : undefined;
    const unfitted = pending?.call === 'expansion' ? pending.id : undefined;
    const stale = pending?.call === 'edit' ? pending.was : undefined;
    const velocityGhosts = useCorrectionDeltas(msm, part, 'velocity', pendingModify, unfitted, stale);
    const onsetGhosts = useCorrectionDeltas(msm, part, 'onset', pendingModify, unfitted, stale);
    const durationGhosts = useCorrectionDeltas(msm, part, 'duration', pendingModify, unfitted, stale);
    const lineGhosts = useLineGhosts(msm, onsetGhosts);

    const preview: Draft | undefined = pending
        ? pending.call === 'shift'
            ? pending.options
            : pending.call === 'line'
              ? pending.draft
              : undefined
        : draft;
    const previewIds = pendingModify ? coveredBy(pendingModify, msm, part) : selected;
    const timingPreview: TimingPreview | undefined =
        preview && preview.aspect !== 'velocity'
            ? preview.aspect === 'line'
                ? preview
                : { aspect: preview.aspect, change: preview.change }
            : undefined;

    /** What the selection covers, or nothing at all while there is no selection to describe. */
    const scopeLabel = selection && selectorWords(selection);

    const shift = draft && draft.aspect !== 'line' ? draft : undefined;
    const unit = shift?.aspect === 'velocity' ? '' : ' ms';
    const correction = shift && shift.change !== 0 ? `${signed(shift.change)}${unit}` : undefined;
    const line = draft?.aspect === 'line' && lineChanged(draft) ? draft : undefined;

    /**
     * The button says the whole sentence: what will be added, and to what.
     *
     * It grows and shrinks as the drag proceeds, which a bar of fixed-width readouts exists to
     * avoid — but the cursor is on the plot for the whole of that drag, and by the time it comes
     * looking for the button the wording has settled.
     */
    const applyLabel = line
        ? lineLabel(line)
        : !scopeLabel
          ? 'Apply'
          : correction
            ? `Apply ${correction} to ${scopeLabel}`
            : `Apply to ${scopeLabel}`;

    const clearAll = useCallback(() => {
        setDraft(undefined);
        clear();
    }, [clear]);

    // The plots have no focusable element to hang this on, so it is bound on the document — as on
    // the voices desk, where Escape likewise drops what is picked wherever the pointer is.
    useHotkeys('escape', clearAll, { enabled: editable }, [clearAll]);

    const commit = () => {
        if (line) {
            addTransformer(new CorrectPedal(line.change));
            setPending({ call: 'line', draft: line });
            setDraft(undefined);
            clear();
            return;
        }
        if (!selection || !shift || shift.change === 0) return;

        const options: SelectedShift = {
            ...selection,
            scope: part,
            aspect: shift.aspect,
            change: shift.change,
        };

        addTransformer(new Modify(options));
        setPending({ call: 'shift', options });
        setDraft(undefined);
        clear();
    };

    // An expansion reaches the selection, or every event of the part. On the velocity plot that
    // is the notes alone; on the roll the pedals too, where the desk is on the whole piece rather
    // than on one part — as `Modify` itself has it.
    const expandAspects: readonly ModifyOptions['aspect'][] =
        plot === 'velocity' ? ['velocity'] : ['onset', 'duration'];
    const pedalsOnly = selection !== undefined && 'pedalIDs' in selection;
    const expandAbout =
        scopeLabel ?? (plot === 'timing' && part === 'global' ? 'every note and pedal' : 'every note');

    /** The lowest and highest value the expansion would reach, to open the dialog on. */
    const recorded = (aspect: ModifyOptions['aspect']): [number, number] => {
        const ids = selection ? coveredBy(selection, msm, part) : undefined;
        const reached = (id: string) => !ids || ids.has(id);
        const notes = msm.in(part).notes().filter((n) => reached(n['xml:id']));
        const pedals =
            aspect === 'velocity' || (!ids && part !== 'global')
                ? []
                : msm.pedals.filter((p) => reached(p['xml:id']));
        const values = [...notes, ...pedals]
            .map((event) =>
                aspect === 'onset'
                    ? event['milliseconds.date']
                    : aspect === 'duration'
                      ? event['milliseconds.date.end'] - event['milliseconds.date']
                      : 'velocity' in event
                        ? event.velocity
                        : NaN,
            )
            .filter(Number.isFinite);
        if (values.length === 0) return [0, 1];
        const low = Math.floor(Math.min(...values));
        const high = Math.ceil(Math.max(...values));
        return [low, high > low ? high : low + 1];
    };

    const expand = (aspect: ModifyOptions['aspect'], points: ExpansionOptions['points']) => {
        const call = new Modify({ ...(selection ?? {}), scope: part, aspect, points });
        addTransformer(call);
        // Not drawn ahead of the fit, unlike a shift: where each event lands depends on the map.
        // So the call is only held out of the ghosts until the fit shows what it did.
        setPending({ call: 'expansion', id: call.id });
        setExpanding(false);
        setDraft(undefined);
        clear();
    };

    /** Say a correction again from the list, where it stands. */
    const reword = (call: Call, options: Call['options']) => {
        editCall(call.id, options);
        // Until the fit answers, the alignment shows what the call said before, and its ghosts are
        // read off that.
        setPending({ call: 'edit', was: call });
        setEditing(undefined);
    };

    /** A plain click selects one correction, or lets go of the one selected; ⌘ adds or drops it. */
    const selectCorrection = (id: string, additive: boolean) => {
        if (additive) toggleActiveCall(id);
        else setActiveCallIds(activeCallIds.size === 1 && activeCallIds.has(id) ? new Set() : new Set([id]));
    };

    // What is heard: the roll as read, the recording with what has been sent and not yet fitted,
    // and that with the draft.
    const sent = useMemo((): Unfitted[] => {
        if (pending?.call === 'shift') {
            const { aspect, change } = pending.options;
            return [{ shift: { aspect, change }, ids: coveredBy(pending.options, msm, part) }];
        }
        return pending?.call === 'line' ? [{ line: pending.draft }] : [];
    }, [pending, msm, part]);
    const unsent = useMemo(
        (): Unfitted[] => (line ? [{ line }] : shift && correction ? [{ shift, ids: selected }] : []),
        [line, shift, correction, selected],
    );
    const heardAsRead = useMemo(() => (chosen ? heardOf([...chosen.allNotes, ...chosen.graces], chosen.pedals) : undefined), [chosen]);
    const heardCorrected = useMemo(() => {
        const { notes, pedals } = drafted({ notes: msm.allNotes, pedals: msm.pedals }, sent);
        return heardOf([...notes, ...msm.graces], pedals);
    }, [msm, sent]);
    const heardDraft = useMemo(() => {
        if (unsent.length === 0) return undefined;
        const { notes, pedals } = drafted({ notes: msm.allNotes, pedals: msm.pedals }, [...sent, ...unsent]);
        return heardOf([...notes, ...msm.graces], pedals);
    }, [msm, sent, unsent]);
    const several = unheard(msm);
    const versions: Version[] = [
        {
            key: AS_READ,
            label: 'as read',
            title: 'The recording as the roll scan read it, before any correction',
            notes: heardAsRead?.notes ?? [],
            pedals: heardAsRead?.pedals ?? [],
            unavailable: !chosen ? 'Nothing has been fitted yet to hear as read' : unheard(chosen),
        },
        {
            key: CORRECTED,
            label: 'corrected',
            title: 'The recording as the corrections applied so far leave it',
            ...heardCorrected,
            unavailable: several,
        },
        {
            key: DRAFT,
            label: 'draft',
            title: 'The recording with the correction drafted on the plot, before it is applied',
            notes: heardDraft?.notes ?? [],
            pedals: heardDraft?.pedals ?? [],
            unavailable:
                several ??
                (heardDraft
                    ? undefined
                    : 'Nothing is drafted: drag a selected event, or a pedal’s line, to hear the correction before applying it'),
        },
    ];

    // The bars of the press whose line is drawn, or of what is selected.
    const drawn = line ?? (pending?.call === 'line' ? pending.draft : undefined);
    const press = drawn
        ? (withDraft(msm.pedals, drawn).find((pedal) => pedal['xml:id'] === drawn.change.pedal) ??
          msm.pedals.find((pedal) => pedal['xml:id'] === drawn.change.pedal))
        : undefined;
    const passageDates = press
        ? heldOver(press, msm.allNotes)
        : !selection
          ? []
          : 'noteIDs' in selection
            ? selection.noteIDs.flatMap((id) => msm.getByID(id)?.date ?? [])
            : 'pedalIDs' in selection
              ? msm.pedals
                    .filter((pedal) => selection.pedalIDs.includes(pedal['xml:id']))
                    .flatMap((pedal) => heldOver(pedal, msm.allNotes))
              : [selection.from, selection.to];
    const passage = passageAround(passageDates, msm.timeSignatures);

    const plots = useRef<HTMLDivElement>(null);
    const silence = useStopPlayback();
    const playback = useComparePlayback({
        versions,
        passage,
        initial: CORRECTED,
        silence,
        // A bar on the roll is one note; a dot on the velocity plot is every note at its date.
        onNote: (id) => {
            const date = msm.getByID(id)?.date;
            light(
                plots.current,
                `[data-id="${quoted(id)}"]${date === undefined ? '' : `, circle[data-date="${String(date)}"]`}`,
            );
        },
    });

    const shown = corrections.filter((correction) => correction.plot === plot);
    const editedModify = editing && isCallOf('Modify')(editing.call) ? editing.call : undefined;

    const applyTooltip = line
        ? lineTooltip(line)
        : !scopeLabel
          ? 'Click an event on the plot to say what the correction is about'
          : !shift || !correction
            ? 'Drag a selected event first — there is no correction to apply'
            : `Add ${correction} to the ${shift.aspect} of ${scopeLabel}`;

    return (
        <div>
            <DeskToolbar>
                <PlotSwitch
                    plot={plot}
                    onChange={(next) => {
                        // The selection carries over — the same events are on both plots — but a
                        // draft cannot: its `change` is velocity steps on one plot and
                        // milliseconds or a line on the other.
                        setDraft(undefined);
                        setPlot(next);
                    }}
                />

                <HearTools playback={playback} versions={versions} passage={passage} />

                {plot === 'timing' && (
                    <ToolGroup label="Roll">
                        <SpelledToggle spelled={spelled} onChange={setSpelled} />
                    </ToolGroup>
                )}

                {editable && (
                    <ToolGroup>
                        <ToolbarButton
                            primary
                            icon={<Check />}
                            label={applyLabel}
                            tooltip={applyTooltip}
                            disabled={!line && (!scopeLabel || !correction)}
                            onClick={commit}
                        >
                            {applyLabel}
                        </ToolbarButton>
                        <ToolbarButton
                            icon={<Clear fontSize="small" />}
                            label="Clear selection"
                            tooltip={
                                selection
                                    ? 'Forget the selected events and the correction drawn on them (Esc)'
                                    : 'Nothing selected to clear'
                            }
                            disabled={!selection}
                            onClick={clearAll}
                        >
                            Clear
                        </ToolbarButton>
                    </ToolGroup>
                )}

                {editable && (
                    <ToolGroup>
                        <ToolbarButton
                            icon={<UnfoldMore fontSize="small" />}
                            label="Expand…"
                            tooltip={
                                plot === 'velocity' && pedalsOnly
                                    ? 'A pedal has no velocity to expand'
                                    : `Map a range of recorded values onto another, for ${expandAbout}`
                            }
                            disabled={plot === 'velocity' && pedalsOnly}
                            onClick={() => setExpanding(true)}
                        >
                            Expand…
                        </ToolbarButton>
                    </ToolGroup>
                )}
            </DeskToolbar>

            {expanding && (
                <ExpandDialog
                    about={expandAbout}
                    aspects={expandAspects}
                    recorded={recorded}
                    onClose={() => setExpanding(false)}
                    onApply={expand}
                />
            )}

            {editing && editedModify && editedModify.options.points !== undefined && (
                <ExpandDialog
                    about={editing.about}
                    aspects={[editedModify.options.aspect]}
                    recorded={recorded}
                    initial={{ aspect: editedModify.options.aspect, points: editedModify.options.points }}
                    onClose={() => setEditing(undefined)}
                    onApply={(_, points) => reword(editedModify, { ...editedModify.options, points })}
                />
            )}

            {editing && editedModify && editedModify.options.change !== undefined && (
                <ChangeDialog
                    about={editing.about}
                    aspect={editedModify.options.aspect}
                    change={editedModify.options.change}
                    onClose={() => setEditing(undefined)}
                    onApply={(change) => reword(editedModify, { ...editedModify.options, change })}
                />
            )}

            <Box ref={plots} sx={PLAYING_STYLE}>
            {plot === 'velocity' ? (
                <VelocityPlot
                    msm={msm}
                    part={part}
                    lane={{
                        corrections: shown,
                        active: activeCallIds,
                        editable,
                        onSelect: selectCorrection,
                        onEdit: setEditing,
                        onRemove: removeCall,
                    }}
                    selected={selected}
                    onSelect={select}
                    onDrag={(change) => setDraft({ aspect: 'velocity', change })}
                    preview={preview?.aspect === 'velocity' ? preview.change : 0}
                    previewIds={previewIds}
                    ghosts={velocityGhosts}
                    editable={editable}
                    evidence={activeEvidence}
                    range={
                        selection && !('noteIDs' in selection) && !('pedalIDs' in selection)
                            ? { from: selection.from, to: selection.to }
                            : undefined
                    }
                />
            ) : (
                <TimingRoll
                    msm={msm}
                    part={part}
                    selected={selected}
                    onSelect={select}
                    onDrag={(aspect: TimingAspect, change) => setDraft({ aspect, change })}
                    onDraw={setDraft}
                    preview={timingPreview}
                    previewIds={previewIds}
                    onsetGhosts={onsetGhosts}
                    durationGhosts={durationGhosts}
                    lineGhosts={lineGhosts}
                    editable={editable}
                    evidence={activeEvidence}
                    spelled={spelled}
                />
            )}
            </Box>

            {plot === 'timing' ? (
                <Box sx={{ pt: 1.5, px: 1 }}>
                    <CorrectionsList
                        corrections={shown}
                        elsewhere={corrections.length - shown.length}
                        active={activeCallIds}
                        editable={editable}
                        onSelect={selectCorrection}
                        onEdit={setEditing}
                        onRemove={removeCall}
                    />
                </Box>
            ) : (
                corrections.length > shown.length && (
                    <Box
                        data-corrections-elsewhere
                        sx={{ pt: 0.75, px: 1, color: 'text.secondary', fontSize: '0.75rem' }}
                    >
                        {`${String(corrections.length - shown.length)} more on the Timing plot.`}
                    </Box>
                )
            )}
        </div>
    );
};
