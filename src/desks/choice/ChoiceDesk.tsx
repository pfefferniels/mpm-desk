import { ToggleButton, ToggleButtonGroup } from "@mui/material"
import { Clear } from "@mui/icons-material"
import { useMemo, useState, type MouseEvent } from "react"
import { ScopedTransformerViewProps } from "../TransformerViewProps"
import { MakeChoice } from "../../fitting/transformers/choice/MakeChoice"
import type { MakeChoiceOptions, NoteChoice, RangeChoice } from "../../fitting/transformers/choice/MakeChoice"
import { rowId, type AlignedNote, type AlignedPedal } from "../../fitting/alignment"
import { isCallOf } from "../../fitting/calls"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { ToolStatus } from "../../components/toolbar/ToolStatus"
import { PEDAL_LABEL_WIDTH } from "../pedalGeometry"
import { rangeCovering, reachedTo } from "../dateRange"
import { useEditable } from "../../hooks/Editing"
import { useCallSelection } from "../../hooks/CallSelection"
import { useScoreDocument } from "../../hooks/ScoreDocument"
import { useFollowBack } from "../../hooks/FollowBack"
import type { Call } from "../../model/Work"
import {
    pressDates,
    pressStates,
    readingName,
    readingsOnFittedAxis,
    takenNotes,
    takenVelocities,
} from "./readings"
import { ReadingsLegend } from "./ReadingsLegend"
import { TimingReadings } from "./TimingReadings"
import { VelocityReadings } from "./VelocityReadings"
import { ChoiceDialog, type Chosen } from "./ChoiceDialog"

const colors = [
    "#e6194B",
    "#3cb44b",
    "#ffe119",
    "#4363d8",
    "#f58231",
    "#911eb4"
]

/** Which plot is in front, and so which of the readings' aspects a choice made now takes. */
type Plot = 'velocity' | 'timing'

/** What the choice being made covers: some notes, or a stretch, and of a stretch maybe its pedals. */
type Scope = NoteChoice | RangeChoice

/** The plot a choice is drawn on: of the velocity on the velocity plot, of anything else on the roll. */
const plotOf = (call: Call): Plot | undefined => {
    if (!isCallOf('MakeChoice')(call)) return undefined
    const options: MakeChoiceOptions = call.options
    return 'prefer' in options && options.aspect === 'velocity' ? 'velocity' : 'timing'
}

const count = (n: number, what: string) => `${String(n)} ${what}${n === 1 ? '' : 's'}`

/** Where the scope is, in words: `3 notes`, `ticks 720–1440`, `the whole piece`. */
const scopeWhere = (scope: Scope | undefined): string =>
    !scope
        ? 'the whole piece'
        : 'noteIDs' in scope
          ? count(scope.noteIDs.length, 'note')
          : `ticks ${String(scope.from)}–${String(scope.to)}`

/** The scope as the toolbar says it, which names the pedals of a stretch of the pedalling too. */
const scopeLabel = (scope: Scope | undefined): string => {
    const where = scopeWhere(scope)
    if (!scope || !('pedals' in scope) || !scope.pedals) return where
    return `${scope.pedals.length === 1 ? scope.pedals[0] : 'pedals'}, ${where}`
}

/** The stretch covering these dates, of which there may be none. */
const stretchOf = ([first, ...more]: readonly number[]) =>
    first === undefined ? undefined : rangeCovering(first, ...more)

/**
 * The readings of the score side by side, aspect by aspect, and the choice of which to take.
 *
 * ## Two plots, as on the corrections desk
 *
 * A note's velocity and its timing can be taken from different readings over different stretches,
 * and each is seen best on a plot of its own. The velocity plot puts every reading of a note at the
 * note's date in the score, so the readings differ only in height; the timing roll puts them where
 * each reading strikes and releases the note, in the recording's own time, with each reading's
 * pedalling in the lanes beneath. What is clicked says what a choice covers, and the plot it was
 * clicked on what it takes — on the roll, the timing of the notes or, from a press, the pedalling.
 *
 * Every reading the document holds is drawn, whatever has been chosen: they come from the
 * alignment as loaded (`readingsOnFittedAxis`), since `msm` is the chain's output and keeps only
 * the rows a choice of timing took. `msm` says what was taken of each, so the plots can mark it and
 * the legend can count it. The editor draws the same, so a choice made over the whole piece leaves
 * the other reading there to narrow it against.
 *
 * In the viewer the readings are only shown: nothing is chosen, so the bar is empty but for the
 * switch between the plots, and a click on a note scopes nothing. It opens the symbol of the roll
 * the reading performs instead, where the transcription names one. A choice is selected from the
 * legend, which brings its plot to the front, and the notes it chose for are marked. A note clicked
 * on another desk of the viewer opens this one scrolled to it and marked.
 */
export const ChoiceDesk = ({ msm, addTransformer }: ScopedTransformerViewProps<MakeChoice>) => {
    const editable = useEditable()
    const { activeEvidence, activeCallIds, calls } = useCallSelection()
    const { pristine } = useScoreDocument()
    const { followed } = useFollowBack()
    const followedNotes = useMemo(() => new Set(followed?.notes), [followed])
    // `pristine` is in hand wherever a fit is, so the fallback is for a desk mounted on its own.
    const recorded = pristine ?? msm
    const readings = useMemo(() => readingsOnFittedAxis(recorded, msm), [recorded, msm])
    const takenTiming = useMemo(() => takenNotes(recorded, msm), [recorded, msm])
    const takenVelocity = useMemo(() => takenVelocities(recorded, msm), [recorded, msm])
    const presses = useMemo(() => pressStates(recorded, msm), [recorded, msm])

    // In front, the plot the selected choice is drawn on, so that a link to a choice of the
    // velocity opens on the velocity. Taken when the selection changes rather than held to it, so
    // the reader can still switch plots with a call selected, as on the corrections desk.
    const selectedPlot = calls.filter(call => activeCallIds.has(call.id)).map(plotOf).find(Boolean)
    const selectedCalls = [...activeCallIds].sort().join(' ')
    const [plot, setPlot] = useState<Plot>(selectedPlot ?? 'timing')
    const [lastSelectedCalls, setLastSelectedCalls] = useState(selectedCalls)
    if (lastSelectedCalls !== selectedCalls) {
        setLastSelectedCalls(selectedCalls)
        if (selectedPlot) setPlot(selectedPlot)
    }

    const [scope, setScope] = useState<Scope>()
    const [choosing, setChoosing] = useState(false)

    // Pedals count towards the colouring as well: a reading that only differs in its pedalling
    // still has a line to draw, and it has to be the colour its notes carry elsewhere. Off the
    // alignment as loaded, as `Alignment.sources` asks, or a reading the chain set aside would
    // lose its colour and the ones after it would move up into its place.
    const sources = Array.from(recorded.sources())
    const colorFor = (source: string) => {
        const index = sources.indexOf(source)
        // An event written outside any `<recording>` belongs to no reading, so it borrows no
        // reading's colour.
        return index < 0 ? '#9e9e9e' : colors[index % colors.length]
    }
    const nameFor = (source: string) => readingName(source, sources)
    const order = (note: AlignedNote) => {
        const index = sources.indexOf(note.source ?? '')
        return index < 0 ? sources.length : index
    }

    const dateOf = useMemo(() => new Map(readings.notes.map(note => [note['xml:id'], note.date])), [readings])
    const datesOf = (ids: readonly string[]) => ids.flatMap(id => {
        const date = dateOf.get(id)
        return date === undefined ? [] : [date]
    })

    /** The notes the scope covers, by `xml:id`, to mark on either plot. */
    const selectedNotes = useMemo(() => {
        if (!scope) return new Set<string>()
        if ('noteIDs' in scope) return new Set(scope.noteIDs)
        return new Set(readings.notes.filter(note => note.date >= scope.from && note.date <= scope.to).map(note => note['xml:id']))
    }, [scope, readings])

    /** The presses a scope of the pedalling covers: of its pedals, held over its stretch. */
    const selectedPresses = useMemo(() => {
        if (!scope || !('pedals' in scope) || !scope.pedals) return new Set<string>()
        const { from, to, pedals } = scope
        return new Set(readings.pedals.filter(pedal => {
            if (!pedals.includes(pedal.type)) return false
            const held = pressDates(pedal, readings.notes)
            return held !== undefined && held.from <= to && held.to >= from
        }).map(rowId))
    }, [scope, readings])

    const onNote = (e: MouseEvent<Element>, ids: readonly string[], date: number) => {
        if (e.metaKey && scope && 'noteIDs' in scope) {
            const all = ids.every(id => scope.noteIDs.includes(id))
            const noteIDs = all
                ? scope.noteIDs.filter(other => !ids.includes(other))
                : [...scope.noteIDs, ...ids.filter(id => !scope.noteIDs.includes(id))]
            setScope({ noteIDs })
        }
        else if (e.shiftKey && scope) {
            if ('noteIDs' in scope) {
                // A cmd-click can take the last id back out, leaving nothing to reach from — and
                // `Math.min` over no dates is `Infinity`. The click stands on its own there.
                const picked = datesOf(scope.noteIDs)
                setScope(picked.length ? rangeCovering(date, ...picked) : { noteIDs: [...ids] })
            }
            else {
                // A stretch of the pedalling stays one: the note says how far, not what is taken.
                setScope({ ...reachedTo(scope, date), ...(scope.pedals && { pedals: scope.pedals }) })
            }
        }
        else setScope({ noteIDs: [...ids] })
    }

    const onPress = (e: MouseEvent<Element>, pedal: AlignedPedal) => {
        const held = pressDates(pedal, readings.notes)
        if (!held) return
        if (e.shiftKey && scope) {
            const reached = 'noteIDs' in scope
                ? rangeCovering(held.from, held.to, ...datesOf(scope.noteIDs))
                : rangeCovering(held.from, held.to, scope.from, scope.to)
            const pedals = 'pedals' in scope && scope.pedals
                ? [...new Set([...scope.pedals, pedal.type])]
                : [pedal.type]
            setScope({ ...reached, pedals })
        }
        else setScope({ ...held, pedals: [pedal.type] })
    }

    const lanes = (['sustain', 'soft'] as const).filter(type => readings.pedals.some(pedal => pedal.type === type))

    const choose = ({ prefer, aspect, pedals }: Chosen) => {
        const named = pedals.length < lanes.length ? { pedals } : {}
        let where: Partial<MakeChoiceOptions> = {}
        if (aspect === 'pedalling') {
            // A press has no date in the score, so the pedalling is chosen over a stretch of it:
            // the notes picked are where.
            const stretch = !scope
                ? undefined
                : 'noteIDs' in scope
                  ? stretchOf(datesOf(scope.noteIDs))
                  : { from: scope.from, to: scope.to }
            where = stretch ? { scope: 'global', ...stretch, ...named } : named
        }
        else if (scope) {
            where = 'noteIDs' in scope
                ? { scope: 'global', noteIDs: scope.noteIDs }
                : { scope: 'global', from: scope.from, to: scope.to }
        }
        addTransformer(new MakeChoice({ ...where, prefer, aspect } as MakeChoiceOptions))
        setChoosing(false)
        setScope(undefined)
    }

    const label = scopeLabel(scope)
    const plotTaken = plot === 'velocity' ? takenVelocity : takenTiming

    // How much of the piece each reading supplies of what the plot in front shows, as the chain left it.
    const takenCounts = new Map<string, number>()
    for (const source of plotTaken.values()) {
        if (source) takenCounts.set(source, (takenCounts.get(source) ?? 0) + 1)
    }
    const pressCounts = new Map<string, { taken: number; of: number }>()
    for (const pedal of readings.pedals) {
        if (!pedal.source) continue
        const counted = pressCounts.get(pedal.source) ?? { taken: 0, of: 0 }
        pressCounts.set(pedal.source, {
            taken: counted.taken + (presses.get(rowId(pedal)) === 'taken' ? 1 : 0),
            of: counted.of + 1,
        })
    }

    const shared = {
        sources,
        colorFor,
        nameFor,
        order,
        evidence: activeEvidence,
        followed: followedNotes,
        selected: selectedNotes,
        onNote: editable ? onNote : undefined,
    }

    return (
        <>
            <DeskToolbar>
                <ToolGroup label="Plot">
                    <ToggleButtonGroup
                        value={plot}
                        exclusive
                        // An exclusive group answers a click on the pressed button with `null`, and
                        // this desk has no "no plot": the switch stays where it was. The scope
                        // carries over, since the same notes are on both plots.
                        onChange={(_, next: Plot | null) => {
                            if (next !== null) setPlot(next)
                        }}
                        size="small"
                    >
                        <ToggleButton value="velocity">Velocity</ToggleButton>
                        <ToggleButton value="timing">Timing</ToggleButton>
                    </ToggleButtonGroup>
                </ToolGroup>

                {/*
                    `Make Choice` is the primary and is deliberately *not* disabled when nothing is
                    selected: a choice with no scope is the documented way to take a reading for the
                    whole piece, so no selection is a legitimate scope rather than a missing
                    precondition. The readout beside it says which scope is in force, so the label
                    does not reflow under the cursor on its way over from the plot.
                */}
                {editable && (
                    <ToolGroup>
                        <ToolbarButton
                            primary
                            label='Make Choice'
                            tooltip={`Take the ${plot === 'velocity' ? 'velocity' : 'timing or the pedalling'} of ${scopeWhere(scope)} from a reading${scope ? '' : ' — click notes or presses to narrow it'}`}
                            onClick={() => setChoosing(true)}
                        >
                            Make Choice
                        </ToolbarButton>
                        {/* Wide enough for `sustain, ticks 12345–67890`; anything longer is cut off
                            rather than moving the button after it. */}
                        <ToolStatus width={176}>{label}</ToolStatus>
                        <ToolbarButton
                            icon={<Clear fontSize='small' />}
                            label='Clear Choice'
                            tooltip={scope
                                ? 'Forget what is selected and go back to the whole piece'
                                : 'Nothing selected to clear'}
                            disabled={!scope}
                            onClick={() => setScope(undefined)}
                        >
                            Clear Choice
                        </ToolbarButton>
                    </ToolGroup>
                )}
            </DeskToolbar>

            {plot === 'velocity' ? (
                <VelocityReadings {...shared} notes={readings.notes} taken={takenVelocity} />
            ) : (
                <TimingReadings
                    {...shared}
                    readings={readings}
                    taken={takenTiming}
                    pressStates={presses}
                    selectedPresses={selectedPresses}
                    onPress={editable ? onPress : undefined}
                />
            )}

            <ReadingsLegend
                plot={plot}
                readings={sources}
                colorFor={colorFor}
                taken={takenCounts}
                presses={plot === 'timing' ? pressCounts : undefined}
                notes={dateOf.size}
                indent={PEDAL_LABEL_WIDTH}
            />

            {choosing && (
                <ChoiceDialog
                    plot={plot}
                    about={scopeWhere(scope)}
                    whole={!scope}
                    take={scope && 'pedals' in scope && scope.pedals ? 'pedalling' : 'timing'}
                    pedals={scope && 'pedals' in scope && scope.pedals ? scope.pedals : []}
                    lanes={lanes}
                    sources={sources}
                    colorFor={colorFor}
                    nameFor={nameFor}
                    onClose={() => setChoosing(false)}
                    onChoose={choose}
                />
            )}
        </>
    )
}
