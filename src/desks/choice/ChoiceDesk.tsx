import { Clear } from "@mui/icons-material"
import { Box } from "@mui/material"
import { useMemo, useState, type MouseEvent } from "react"
import { useHotkeys } from "react-hotkeys-hook"
import { DeskProps } from "../DeskProps"
import { call } from "../../fitting/calls"
import type { MakeChoiceOptions, NoteChoice, RangeChoice } from "../../fitting/transformers/choice/MakeChoice"
import { rowId, type AlignedNote, type AlignedPedal } from "../../fitting/alignment"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { rangeCovering } from "../dateRange"
import { selectNotes, selectorWords } from "../selection"
import { useEditable } from "../../hooks/Editing"
import { useCallSelection } from "../../hooks/CallSelection"
import { useScoreDocument } from "../../hooks/ScoreDocument"
import { useFollowBack } from "../../hooks/FollowBack"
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
import { ReadingsRoll } from "./ReadingsRoll"
import { ChoiceDialog, type Chosen } from "./ChoiceDialog"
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

/** What the choice being made covers: some notes, or a stretch and maybe its pedals. */
type Scope = NoteChoice | RangeChoice

/** Where the scope is, in words: `3 notes`, `ticks 720–1440`, `the whole piece`. */
const scopeWhere = (scope: Scope | undefined): string =>
    (scope && selectorWords(scope)) ?? 'the whole piece'

/** The stretch covering these dates, of which there may be none. */
const stretchOf = ([first, ...more]: readonly number[]) =>
    first === undefined ? undefined : rangeCovering(first, ...more)

/** The version of the base text as chosen, among the readings' own, which are their `@source`s. */
const BASE_TEXT = 'base text'

/**
 * The readings of the score side by side on one roll (`ReadingsRoll`), and the choice of which
 * reading to take for each aspect.
 *
 * Every reading the document holds is drawn, whatever has been chosen, with what was taken
 * marked. Each reading, and the base text once every note has one, can be heard. In the viewer
 * nothing is chosen, and a click on a note opens the symbol of the roll that sounds it.
 */
export const ChoiceDesk = ({ msm, chosen, addCall }: DeskProps) => {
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


    const [scope, setScope] = useState<Scope>()
    const [choosing, setChoosing] = useState(false)
    useHotkeys('escape', () => setScope(undefined), { enabled: scope !== undefined && !choosing })

    // Pedals count towards the colouring as well. Off the alignment as loaded (see
    // `Alignment.sources`), so a reading the chain set aside keeps its colour.
    const sources = Array.from(recorded.sources())
    const colorFor = (source: string) => {
        const index = sources.indexOf(source)
        // An event outside any `<recording>` belongs to no reading, so it is grey.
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

    /** The notes the scope covers, by `xml:id`. */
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
        // A stretch of the pedalling stays one as it reaches: the note says how far, not what.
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

    /** The options of a choice of `chosen` over the scope, or the whole piece. */
    const optionsOf = ({ prefer, aspect, pedals }: Chosen): MakeChoiceOptions => {
        const preference = { prefer, aspect }
        if (aspect === 'pedalling') {
            const named = pedals.length < lanes.length ? { pedals } : {}
            // A press has no score date, so the pedalling is chosen over the notes' stretch.
            const stretch = !scope
                ? undefined
                : 'noteIDs' in scope
                  ? stretchOf(datesOf(scope.noteIDs))
                  : { from: scope.from, to: scope.to }
            return stretch
                ? { scope: 'global', ...stretch, ...named, ...preference }
                : { ...named, ...preference }
        }
        if (!scope) return preference
        return 'noteIDs' in scope
            ? { scope: 'global', noteIDs: scope.noteIDs, ...preference }
            : { scope: 'global', from: scope.from, to: scope.to, ...preference }
    }

    const choose = (chosen: Chosen) => {
        addCall(call('MakeChoice', optionsOf(chosen)))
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
                title: 'As recorded',
                colour: colorFor(source),
                ...heard,
            }] : []
        }),
        {
            key: BASE_TEXT,
            label: 'base text',
            title: 'As chosen',
            notes: heardBase?.notes ?? [],
            pedals: heardBase?.pedals ?? [],
            unavailable: !heardBase
                ? 'Nothing fitted yet'
                : unchosen > 0
                  ? `${String(unchosen)} notes still have several readings`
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

    // A reading's button in the legend: plays the passage in it, turns to it, or stops it.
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
                {/* [knowledge] Make Choice is never disabled: with no scope it takes a reading
                    for the whole piece. */}
                {editable && (
                    <ToolGroup>
                        <ToolbarButton
                            primary
                            label='Make Choice'
                            tooltip=''
                            onClick={() => setChoosing(true)}
                        >
                            Make Choice
                        </ToolbarButton>
                        <ToolbarButton
                            icon={<Clear fontSize='small' />}
                            label='Clear Choice'
                            tooltip={scope ? 'Back to the whole piece' : 'Nothing selected'}
                            disabled={!scope}
                            onClick={() => setScope(undefined)}
                        >
                            Clear Choice
                        </ToolbarButton>
                    </ToolGroup>
                )}
            </DeskToolbar>

            <Box ref={plots} sx={{ ...PLAYING_STYLE, height: plotsHeight }}>
                <ReadingsRoll
                    {...shared}
                    readings={readings}
                    taken={takenTiming}
                    velocityTaken={takenVelocity}
                    pressStates={presses}
                    selectedPresses={selectedPresses}
                    onPress={editable ? onPress : undefined}
                />
            </Box>

            {choosing && (
                <ChoiceDialog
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
