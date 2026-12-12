import { Clear } from "@mui/icons-material"
import { Box } from "@mui/material"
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
import { rangeCovering } from "../dateRange"
import { PlotSwitch, type Plot } from "../PlotSwitch"
import { selectNotes, selectorWords } from "../selection"
import { usePlotInFront } from "../usePlotInFront"
import { SpelledToggle } from "../pitch/SpelledToggle"
import { useEditable } from "../../hooks/Editing"
import { useCallSelection } from "../../hooks/CallSelection"
import { useScoreDocument } from "../../hooks/ScoreDocument"
import { useFollowBack } from "../../hooks/FollowBack"
import type { Call } from "../../model/Work"
import {
    preferencesOf,
    pressDates,
    pressStates,
    readingName,
    readingsOnFittedAxis,
    takenNotes,
    takenVelocities,
} from "./readings"
import { ReadingsLegend } from "./ReadingsLegend"
import { useRestOfWindow } from "./measure"
import { TimingReadings } from "./TimingReadings"
import { VelocityReadings } from "./VelocityReadings"
import { ChoiceDialog, type Chosen } from "./ChoiceDialog"
import { HearTools } from "../compare/HearTools"
import { useHearOptions } from "../compare/useHearOptions"
import { light, PLAYING_STYLE, quoted } from "../compare/light"
import { useComparePlayback } from "../compare/useComparePlayback"
import { heardOf, passageAround, passageWords, type Version } from "../compare/versions"
import { useStopPlayback } from "../../hooks/PlaybackProvider"

const colors = [
    "#e6194B",
    "#3cb44b",
    "#ffe119",
    "#4363d8",
    "#f58231",
    "#911eb4"
]

/** What the choice being made covers: some notes, or a stretch, and of a stretch maybe its pedals. */
type Scope = NoteChoice | RangeChoice

/** The plot a choice is drawn on: of the velocity on the velocity plot, of anything else on the roll. */
const plotOf = (call: Call): Plot | undefined => {
    if (!isCallOf('MakeChoice')(call)) return undefined
    const options: MakeChoiceOptions = call.options
    return 'prefer' in options && options.aspect === 'velocity' ? 'velocity' : 'timing'
}

/** Where the scope is, in words: `3 notes`, `ticks 720–1440`, `the whole piece`. */
const scopeWhere = (scope: Scope | undefined): string =>
    (scope && selectorWords(scope)) ?? 'the whole piece'

/** The scope as the toolbar says it, which names the pedals of a stretch of the pedalling too. */
const scopeLabel = (scope: Scope | undefined): string => {
    const where = scopeWhere(scope)
    if (!scope || !('pedals' in scope) || !scope.pedals) return where
    return `${scope.pedals.length === 1 ? scope.pedals[0] : 'pedals'}, ${where}`
}

/** The stretch covering these dates, of which there may be none. */
const stretchOf = ([first, ...more]: readonly number[]) =>
    first === undefined ? undefined : rangeCovering(first, ...more)

/** The version of the base text as chosen, among the readings' own, which are their `@source`s. */
const BASE_TEXT = 'base text'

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
 * the rows a choice of timing took. `msm` says what was taken of each, so the plots can mark it. The editor draws the same, so a choice made over the whole piece leaves
 * the other reading there to narrow it against.
 *
 * ## The whole window, and the choices over it
 *
 * The plot in front fills what the window leaves under the bars. Over it are the choices made, a
 * mark each as wide as what it covers, in the colour of the reading it prefers (`ChoiceLane`): a
 * `MakeChoice` writes nothing a plot can draw, so its mark is the handle that selects it, in the
 * editor and the viewer alike. Under them, the legend, which says which colour is which reading
 * and no more; the desk's help keys the marks.
 *
 * ## Heard against each other
 *
 * What the plots show can be listened to: the bars of what is clicked, or the whole piece, in one
 * reading, and in another from the same place on at a click, without the passage starting again
 * (`../compare`). Each reading is played from its line in the legend. Once every note has its
 * reading, the base text as the choices take it is a version of its own, which the bar plays, so
 * that what has been put together can be heard against what it was put together from. What
 * sounds is lit in the reading heard.
 *
 * In the viewer the readings are only shown: nothing is chosen, so the bar is empty but for the
 * switch between the plots and the transport, and a click on a note scopes nothing. It opens the
 * symbol of the roll the reading performs instead, where the transcription names one. A choice is
 * selected from its mark, and selected elsewhere it brings its plot to the front; the notes it
 * chose for are marked. A note clicked on another desk of the viewer opens this one scrolled to it and marked.
 */
export const ChoiceDesk = ({ msm, chosen, addTransformer }: ScopedTransformerViewProps<MakeChoice>) => {
    const editable = useEditable()
    const { calls, activeEvidence } = useCallSelection()
    const { pristine } = useScoreDocument()
    const { followed } = useFollowBack()
    const followedNotes = useMemo(() => new Set(followed?.notes), [followed])
    // `pristine` is in hand wherever a fit is, so the fallback is for a desk mounted on its own.
    const recorded = pristine ?? msm
    const readings = useMemo(() => readingsOnFittedAxis(recorded, msm), [recorded, msm])
    const takenTiming = useMemo(() => takenNotes(recorded, msm), [recorded, msm])
    const takenVelocity = useMemo(() => takenVelocities(recorded, msm), [recorded, msm])
    const presses = useMemo(() => pressStates(recorded, msm), [recorded, msm])

    // Which plot is in front, and so which of the readings' aspects a choice made now takes.
    const [plot, setPlot] = usePlotInFront(plotOf, 'timing')
    // How the timing roll draws its notes: kept here, so that it outlasts a turn on the velocity plot.
    const [spelled, setSpelled] = useState(true)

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
        const next = selectNotes(scope, { ids, date }, e, id => dateOf.get(id))
        // A stretch of the pedalling stays one as it reaches: the note says how far, not what is
        // taken. Only a stretch can carry pedals, and a click leaves one a stretch only by reaching.
        const pedals = 'from' in next && scope && 'pedals' in scope ? scope.pedals : undefined
        setScope(pedals ? { ...next, pedals } : next)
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

    // Each reading as it was recorded, and the base text as the choices so far have taken it.
    const heardReadings = useMemo(
        () => new Map(Array.from(recorded.sources(), source => [
            source,
            heardOf(
                [...recorded.allNotes, ...recorded.graces].filter(note => note.source === source),
                recorded.pedals.filter(pedal => pedal.source === source),
            ),
        ])),
        [recorded],
    )
    const heardBase = useMemo(() => chosen ? heardOf([...chosen.allNotes, ...chosen.graces], chosen.pedals) : undefined, [chosen])
    const unchosen = chosen?.unchosenNotes() ?? 0
    const versions: Version[] = [
        ...sources.flatMap((source): Version[] => {
            const heard = heardReadings.get(source)
            return heard ? [{
                key: source,
                label: nameFor(source),
                title: `The reading ${nameFor(source)}, as it was recorded`,
                colour: colorFor(source),
                ...heard,
            }] : []
        }),
        {
            key: BASE_TEXT,
            label: 'base text',
            title: 'The base text as the choices take it: each note from the reading chosen for it',
            notes: heardBase?.notes ?? [],
            pedals: heardBase?.pedals ?? [],
            unavailable: !heardBase
                ? 'Nothing has been fitted yet to hear the base text of'
                : unchosen > 0
                  ? `There is no base text to hear until every note has its reading: ${String(unchosen)} still have several`
                  : undefined,
        },
    ]

    // Where the scope is, as bars to play: a press's stretch, or the dates of the notes clicked.
    const passage = passageAround(
        !scope ? [] : 'noteIDs' in scope ? datesOf(scope.noteIDs) : [scope.from, scope.to],
        recorded.timeSignatures,
    )

    // The plots fill what the window leaves under the bars, and are what is lit as it sounds.
    const [plots, plotsHeight] = useRestOfWindow<HTMLDivElement>()
    const silence = useStopPlayback()
    const playback = useComparePlayback({
        versions,
        passage,
        // The bar plays the base text, and the legend each reading.
        initial: BASE_TEXT,
        silence,
        // A reading lights its own bar or dot of the note; the base text the one taken.
        onNote: (id, version) => light(
            plots.current,
            `[data-id="${quoted(id)}"]${version === BASE_TEXT ? '[data-taken]' : `[data-source="${quoted(version)}"]`}`,
        ),
    })

    useHearOptions(playback, versions, passage)

    const label = scopeLabel(scope)

    // A reading's button in the legend: plays the passage in it, turns to it from what sounds, or
    // stops it where it is the one sounding.
    const sounding = playback.playing || playback.pending
    const hearReading = (source: string) => {
        if (sounding && playback.heard === source) {
            playback.stop()
            return
        }
        playback.hear(source)
        if (!sounding) playback.toggle()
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
        choices: preferencesOf(calls),
        legend: (
            <ReadingsLegend
                readings={sources}
                colorFor={colorFor}
                sounding={sounding && playback.heard !== BASE_TEXT ? playback.heard : null}
                playing={sounding}
                onPlay={hearReading}
                where={passageWords(playback.playingPassage ?? passage)}
            />
        ),
    }

    return (
        <>
            <DeskToolbar>
                {/* The scope carries over, since the same notes are on both plots. */}
                <PlotSwitch plot={plot} onChange={setPlot} />

                {/* What plays is the app bar's, the base text and each reading; each reading is
                    heard from its line in the legend as well. */}
                <HearTools playback={playback} />

                {plot === 'timing' && (
                    <ToolGroup label='Roll'>
                        <SpelledToggle spelled={spelled} onChange={setSpelled} />
                    </ToolGroup>
                )}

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

            <Box ref={plots} sx={{ ...PLAYING_STYLE, height: plotsHeight }}>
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
                        spelled={spelled}
                    />
                )}
            </Box>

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
