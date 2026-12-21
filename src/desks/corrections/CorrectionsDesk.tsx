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
import { useHearOptions } from '../compare/useHearOptions';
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

/** The plot a correction is drawn on, or none for a call this desk did not make. */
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

/** The three ways a passage is heard here: as the roll read it, as corrected, and with the draft. */
const AS_READ = 'as read';
const CORRECTED = 'corrected';
const DRAFT = 'draft';

/** The dates of the notes struck while a press is down, or else of the notes either side of it. */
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
        ? `Choose a base text first: ${String(unchosen)} notes have several readings`
        : undefined;
};

/**
 * Corrections to the recording: shifts and expansions of note and pedal values (`Modify`) and
 * pedal lines (`CorrectPedal`), on a velocity plot and a timing roll.
 *
 * A drag is a draft until Apply. The passage can be heard as read, as corrected, and with the
 * draft. The viewer selects and hears but makes no correction.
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
    // From the document, not the selection, whose `calls` re-renders nothing: the list must drop
    // a correction as soon as it is taken back.
    const { calls: held, editCall } = useWorkDocument();
    const corrections = useMemo(() => correctionsOf(held, part), [held, part]);

    // Which plot is in front, and so which of the recording's properties is being corrected.
    const [plot, setPlot] = usePlotInFront(plotOf, 'velocity');
    const [draft, setDraft] = useState<Draft>();
    const [pending, setPending] = useState<Pending>();
    const [expanding, setExpanding] = useState(false);
    const [editing, setEditing] = useState<Correction>();

    const { selection, select, clear, selected } = useEventSelection(msm, part);

    // The next fit answers the optimistic preview.
    // [knowledge] Reset during render, not in an effect, which would draw the stale preview over
    // the new fit for one frame.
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

    /** The button says the whole sentence: what will be added, and to what. */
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

    // Bound on the document: the plots have no focusable element to hang it on.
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

    // An expansion reaches the selection, or every event of the part: on the roll, pedals too
    // where the desk is on the whole piece, as `Modify` has it.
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
        setPending({ call: 'expansion', id: call.id });
        setExpanding(false);
        setDraft(undefined);
        clear();
    };

    /** Says a correction again from the list, where it stands. */
    const reword = (call: Call, options: Call['options']) => {
        editCall(call.id, options);
        // Until the fit answers, the ghosts are read off what the call said before.
        setPending({ call: 'edit', was: call });
        setEditing(undefined);
    };

    /** A plain click selects one correction, or lets go of the one selected; ⌘ adds or drops it. */
    const selectCorrection = (id: string, additive: boolean) => {
        if (additive) toggleActiveCall(id);
        else setActiveCallIds(activeCallIds.size === 1 && activeCallIds.has(id) ? new Set() : new Set([id]));
    };

    // What is heard: as read, with what was sent but not yet fitted, and that with the draft.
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
            title: 'Before any correction',
            notes: heardAsRead?.notes ?? [],
            pedals: heardAsRead?.pedals ?? [],
            unavailable: !chosen ? 'Nothing fitted yet' : unheard(chosen),
        },
        {
            key: CORRECTED,
            label: 'corrected',
            title: 'With the corrections applied',
            ...heardCorrected,
            unavailable: several,
        },
        {
            key: DRAFT,
            label: 'draft',
            title: 'With the drag not yet applied',
            notes: heardDraft?.notes ?? [],
            pedals: heardDraft?.pedals ?? [],
            unavailable: several ?? (heardDraft ? undefined : 'Nothing drafted'),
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

    useHearOptions(playback, versions, passage);

    const shown = corrections.filter((correction) => correction.plot === plot);
    const editedModify = editing && isCallOf('Modify')(editing.call) ? editing.call : undefined;

    const applyTooltip = line
        ? applyLabel
        : !scopeLabel
          ? 'Select an event first'
          : !shift || !correction
            ? 'Drag a selected event first'
            : `Add ${correction} to the ${shift.aspect}`;

    return (
        <div>
            <DeskToolbar>
                <PlotSwitch
                    plot={plot}
                    onChange={(next) => {
                        // The selection carries over, but a draft cannot: its unit differs
                        // between the plots.
                        setDraft(undefined);
                        setPlot(next);
                    }}
                />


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
                            tooltip={selection ? 'Clear selection (Esc)' : 'Nothing selected'}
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
                                plot === 'velocity' && pedalsOnly ? 'A pedal has no velocity' : `Remap the values of ${expandAbout}`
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
                />
            )}
            </Box>

            {plot === 'timing' && (
                <Box sx={{ pt: 1.5, px: 1 }}>
                    <CorrectionsList
                        corrections={shown}
                        active={activeCallIds}
                        editable={editable}
                        onSelect={selectCorrection}
                        onEdit={setEditing}
                        onRemove={removeCall}
                    />
                </Box>
            )}
        </div>
    );
};
