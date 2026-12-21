import { ToggleButton, ToggleButtonGroup } from "@mui/material"
import { computeMillisecondsAt } from "../../fitting/transformers/tempo/tempoCalculations"
import type { TempoWithEndDate } from "../../fitting/transformers/tempo/tempoCalculations"
import { InsertTempo } from "../../fitting/transformers/tempo/InsertTempo"
import { createMpm, getInstructions, insertInstruction, performedInstructions } from "../../fitting/instructions/index"
import type { Mpm } from "../../fitting/instructions/index"
import { useCallback, useMemo, useState } from "react"
import { Skyline } from "./Skyline"
import type { SkylineMode } from "./Skyline"
import { TempoCluster, extractTempoSegments, extractOnsets, resolveOverlaps } from "./Tempo"
import type { DrawnLine, TempoSegment } from "./Tempo"
import { combineByMeter } from "./metricGrouping"
import { scopeData, withScopeData } from "./secondary"
import type { TempoScopeData } from "./secondary"
import { VerticalScale } from "./VerticalScale"
import { VERTICAL_SLIDER_WIDTH, ZoomControls } from "../../components/ZoomControls"
import { ScopedTransformerViewProps } from "../TransformerViewProps"
import type { Scope } from "../TransformerViewProps"
import { Add, Merge } from "@mui/icons-material"
import { ToolCheckbox } from "../../components/toolbar/ToolCheckbox"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { DeskToolbar } from "../../components/DeskToolbar"
import { usePhysicalZoom } from "../../hooks/ZoomProvider"
import { useCallSelection } from "../../hooks/CallSelection"
import { useEditable } from "../../hooks/Editing"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { useTimeMapping } from "../../hooks/useTimeMapping"
import { usePiano } from "../../performance/piano"
import { useNotes } from "../../hooks/NotesProvider"
import { asMIDI } from "../../utils/utils"
import { MidiFile } from "midifile-ts"

/** The empty drawn-line list, one instance so that its identity is stable across renders. */
const noDrawnLines: DrawnLine[] = []

/**
 * The tempo desk: the recording's inter-onset intervals as a skyline of boxes, with the
 * document's tempo curves over them and, when editable, strokes that become new curves.
 *
 * With a call selected, the onsets it was fitted to and the boxes between them are marked.
 */
export const TempoDesk = ({ msm, mpm, addTransformer, part, secondary, setSecondary }: ScopedTransformerViewProps<InsertTempo>) => {
    const { activeElements, setActiveElement, activeEvidence } = useCallSelection()
    const editable = useEditable()
    const tempoData = useMemo(() => scopeData(secondary.tempo, part), [secondary.tempo, part])

    /** The dates of this part's chords with a note that a selected call was fitted to. */
    const evidenceDates = useMemo(
        () => new Set(
            msm.in(part).notes()
                .filter(note => activeEvidence.has(note['xml:id']))
                .map(note => note.date)
        ),
        [msm, part, activeEvidence]
    )

    /**
     * The boxes, split onsets and drawn curves the work file stores under this scope.
     *
     * With nothing stored, the segments the recording implies stand in. They are not written
     * back, so opening a file leaves it clean.
     */
    const tempoCluster = useMemo(() => {
        const stored = tempoData.tempoCluster
        if (stored && stored.length > 0) return new TempoCluster(stored)
        return new TempoCluster(extractTempoSegments(msm, part))
    }, [tempoData.tempoCluster, msm, part])

    const [groupByMetre, setGroupByMetre] = useState(true)

    /**
     * The boxes the metre implies over the measured ones: the beat, the bar, and each level
     * between that the boxes under it fill exactly. Derived, so never stored.
     */
    const metricSegments = useMemo<TempoSegment[]>(() => {
        if (!groupByMetre) return []
        // [knowledge] Group under the whole signature map, not its first entry: a 1/4 anacrusis
        // before 4/4 would otherwise form no level above the quarter.
        return combineByMeter(tempoCluster.segments.map(s => s.date), msm.timeSignatures)
            .map(date => ({ date, selected: false, silent: false, derived: true }))
    }, [groupByMetre, tempoCluster, msm.timeSignatures])

    /** What the skyline draws: what was measured, and what the metre makes of it. */
    const shownCluster = useMemo(
        () => new TempoCluster([...tempoCluster.segments, ...metricSegments]),
        [tempoCluster, metricSegments]
    )

    const silentOnsets = useMemo<Map<number, number>>(
        () => new Map((tempoData.silentOnsets ?? []).map(o => [o.date, o.onset])),
        [tempoData.silentOnsets]
    )

    const silentOnsetPairs = useMemo<[number, number][]>(
        () => [...silentOnsets],
        [silentOnsets]
    )
    // [knowledge] Anchor on this part's own onsets: the table keeps the first pair per tick, so
    // a chord spread across two parts would be timed by the part that comes first.
    const { tickToSeconds, secondsToTick } = useTimeMapping(msm, silentOnsetPairs, part)
    const drawnLines = tempoData.drawnLines ?? noDrawnLines
    const [mode, setMode] = useState<SkylineMode>(undefined)

    const stretchX = usePhysicalZoom()
    const [stretchY, setStretchY] = useState(1)

    const scrollContainerRef = useScrollRegistration('tempo-desk', 'physical')

    const updateScope = (update: TempoScopeData) => {
        setSecondary(prev => ({ ...prev, tempo: withScopeData(prev.tempo, part, update) }))
    }

    const setTempoCluster = (newCluster: TempoCluster) => {
        updateScope({ tempoCluster: newCluster.segments.filter(s => !s.derived) })
    }

    const setSilentOnset = (date: number, onset: number) => {
        setSecondary(prev => {
            const stored = scopeData(prev.tempo, part).silentOnsets ?? []
            const next = new Map(stored.map(o => [o.date, o.onset]))
            next.set(date, onset)
            return {
                ...prev,
                tempo: withScopeData(prev.tempo, part, {
                    silentOnsets: [...next].map(([date, onset]) => ({ date, onset }))
                })
            }
        })
    }

    const updateDrawnLines = (newLines: DrawnLine[]) => {
        updateScope({ drawnLines: newLines })
    }

    /**
     * The curves Insert has handed to the chain, and the document they were handed against.
     * They stay on the skyline until the fit carrying them arrives as a new `mpm`.
     */
    const [inFlight, setInFlight] = useState<{ against: Mpm, scope: Scope, lines: DrawnLine[] }>()
    if (inFlight && (inFlight.against !== mpm || inFlight.scope !== part)) setInFlight(undefined)

    /** What the skyline draws: what is still to be inserted, and what is on its way in. */
    const shownLines = useMemo(
        () => (inFlight ? [...inFlight.lines, ...drawnLines] : drawnLines),
        [inFlight, drawnLines]
    )

    // A <tempo> is in force until the next one, and the last one until the piece ends.
    const committedTempos = useMemo<TempoWithEndDate[]>(() => {
        const tempos = performedInstructions(mpm, 'tempo', part)
            .slice()
            .sort((a, b) => a.date - b.date)
        return tempos
            .map((tempo, i) => {
                const endDate = tempos[i + 1]?.date ?? msm.end
                if (!endDate || endDate <= tempo.date) return null
                return { ...tempo, endDate }
            })
            .filter((t): t is NonNullable<typeof t> => t !== null)
    }, [mpm, msm, part])

    const onsets = useMemo(() => {
        const base = extractOnsets(msm, part)
        const existing = new Set(base.map(o => o.date))
        for (const [date] of silentOnsets) {
            if (!existing.has(date)) {
                base.push({ date })
            }
        }
        return base.sort((a, b) => a.date - b.date)
    }, [msm, part, silentOnsets])
    const chartHeight = tickToSeconds ? -stretchY * shownCluster.highestBPM(tickToSeconds) : 0

    const { play, stop } = usePiano()
    const { slice } = useNotes()

    // Local preview: run InsertTempo transformers for drawn lines to produce preview tempos
    const previewTempos = useMemo<TempoWithEndDate[]>(() => {
        if (shownLines.length === 0) return []

        const scratchMPM = createMpm()

        // Committed tempos first. One without an `@xml:id` gets a stand-in id, removed again
        // below, so the preview traces it to no call.
        const standIns = new Set<string>()
        for (const ct of committedTempos) {
            let id = ct.id
            if (id === undefined) {
                id = `preview-stand-in_${ct.date}`
                standIns.add(id)
            }
            insertInstruction(scratchMPM, 'tempo', part, {
                id,
                date: ct.date,
                bpm: ct.bpm,
                beatLength: ct.beatLength,
                ...(ct.transitionTo !== undefined ? {
                    transitionTo: ct.transitionTo,
                    meanTempoAt: ct.meanTempoAt
                } : {})
            })
        }

        for (const line of shownLines) {
            if (line.startTick === undefined || line.endTick === undefined) continue
            const isTransition = Math.abs(line.from.bpm - line.to.bpm) > 0.01
            const transformer = new InsertTempo({
                from: line.startTick,
                to: line.endTick,
                bpm: line.from.bpm,
                beatLength: line.beatLength,
                scope: part,
                ...(isTransition ? {
                    transitionTo: line.to.bpm,
                    meanTempoAt: line.meanTempoAt
                } : {})
            })
            transformer.run(msm, scratchMPM)
        }

        const tempos = getInstructions(scratchMPM, 'tempo', part)
            .map(tempo => tempo.id !== undefined && standIns.has(tempo.id) ? { ...tempo, id: undefined } : tempo)
            .sort((a, b) => a.date - b.date)

        return tempos
            .map((tempo, i) => {
                const endDate = tempos[i + 1]?.date ?? msm.end
                if (!endDate || endDate <= tempo.date) return null
                return { ...tempo, endDate }
            })
            .filter((t): t is NonNullable<typeof t> => t !== null)
    }, [shownLines, committedTempos, msm, part])

    /** The curves the skyline draws; under Draw the stroke itself stands for its preview. */
    const displayTempos = shownLines.length > 0 && mode !== 'draw' ? previewTempos : committedTempos

    const buildTempoMidi = useCallback((tempo: TempoWithEndDate): MidiFile | undefined => {
        const notes = structuredClone(slice(tempo.date, tempo.endDate))

        // Re-time each note from the start of its <tempo>'s span. Both attributes are absolute
        // milliseconds, as `computeMillisecondsAt` answers.
        for (const note of notes) {
            if (note.date >= tempo.date && note.date < tempo.endDate) {
                note['milliseconds.date'] = computeMillisecondsAt(note.date, tempo)
                const noteEnd = Math.min(note.date + note.duration, tempo.endDate)
                note['milliseconds.date.end'] = computeMillisecondsAt(noteEnd, tempo)
            }
        }

        const CLICK_MS = 10

        for (let i = tempo.date; i <= tempo.endDate; i += (tempo.beatLength * 4 * 720) / 2) {
            const onset = computeMillisecondsAt(i, tempo)
            notes.push({
                date: i,
                duration: 5,
                'midi.pitch': i === tempo.endDate ? 120 : 127,
                'xml:id': `metronome-${i}`,
                part: 0,
                // The click is not part of the score.
                staff: '',
                layer: '',
                pitchname: 'C',
                accidentals: 0,
                octave: 4,
                'milliseconds.date': onset,
                'milliseconds.date.end': onset + CLICK_MS,
                velocity: 80
            })
        }

        notes.sort((a, b) => a['milliseconds.date'] - b['milliseconds.date'])
        return asMIDI(notes)
    }, [slice])

    const committedTempoMidis = useMemo(
        () => displayTempos.map(buildTempoMidi),
        [displayTempos, buildTempoMidi]
    )

    const handleTempoPlay = useCallback((midi: MidiFile | undefined) => {
        stop()
        if (midi) play(midi)
    }, [play, stop])

    const handleSegmentPlay = useCallback((from: number, to: number) => {
        const notes = slice(from, to)
        const midi = asMIDI(notes)
        if (midi) {
            stop()
            play(midi)
        }
    }, [slice, play, stop])

    const insertTempoValues = () => {
        if (!tempoCluster || drawnLines.length === 0) return

        for (const line of drawnLines) {
            if (line.startTick === undefined || line.endTick === undefined) continue
            const isTransition = Math.abs(line.from.bpm - line.to.bpm) > 0.01
            addTransformer(new InsertTempo({
                from: line.startTick,
                to: line.endTick,
                bpm: line.from.bpm,
                beatLength: line.beatLength,
                scope: part,
                ...(isTransition ? {
                    transitionTo: line.to.bpm,
                    meanTempoAt: line.meanTempoAt
                } : {})
            }))
        }
        setInFlight({ against: mpm, scope: part, lines: drawnLines })
        updateDrawnLines([])
    }

    const selectedSegments = tempoCluster.segments.filter(s => s.selected)

    /** Replaces the selected boxes (two or more) with one box spanning them all. */
    const combineSegments = () => {
        // [knowledge] Keep the guard: the button is not the only possible caller.
        if (selectedSegments.length < 2) return

        const fromDate = Math.min(...selectedSegments.map(s => s.date.start))
        const toDate = Math.max(...selectedSegments.map(s => s.date.end))
        const combined = {
            date: { start: fromDate, end: toDate },
            selected: false,
            silent: false
        }
        tempoCluster.unselectAll()
        setTempoCluster(new TempoCluster([...tempoCluster.segments, combined]))
    }

    return (
        <div>
            <DeskToolbar>
                {editable && (
                    <>
                        {/* [knowledge] `?? undefined`: the group answers a click on the pressed
                            button with `null`, which `SkylineMode` spells `undefined`. */}
                        <ToolGroup label='Mode'>
                            <ToggleButtonGroup
                                size='small'
                                exclusive
                                value={mode ?? null}
                                onChange={(_, next: SkylineMode | null) => setMode(next ?? undefined)}
                            >
                                <ToggleButton value='draw'>Draw</ToggleButton>
                                <ToggleButton value='split'>Split</ToggleButton>
                            </ToggleButtonGroup>
                        </ToolGroup>

                        <ToolGroup>
                            <ToolbarButton
                                primary
                                icon={<Add />}
                                label='Insert'
                                tooltip={drawnLines.length === 0 ? 'Draw a curve first' : ''}
                                disabled={drawnLines.length === 0}
                                onClick={insertTempoValues}
                            >
                                Insert
                            </ToolbarButton>
                            <ToolbarButton
                                icon={<Merge />}
                                label='Combine'
                                tooltip={selectedSegments.length < 2 ? 'Select two or more segments' : ''}
                                disabled={selectedSegments.length < 2}
                                onClick={combineSegments}
                            >
                                Combine
                            </ToolbarButton>
                        </ToolGroup>
                    </>
                )}

                <ToolGroup>
                    <ToolCheckbox
                        checked={groupByMetre}
                        onChange={setGroupByMetre}
                        label='Metre'
                        tooltip='Boxes by beat and bar'
                    />
                </ToolGroup>
            </DeskToolbar>

            <div style={{ position: 'relative' }}>
                <ZoomControls
                    stretchY={stretchY}
                    setStretchY={setStretchY}
                    rangeY={[1, 2]}
                />

                {tickToSeconds && (
                    <svg style={{
                        position: 'absolute',
                        left: VERTICAL_SLIDER_WIDTH,
                        top: '3rem',
                        width: 40,
                        height: -chartHeight + 100,
                        pointerEvents: 'none',
                        zIndex: 1,
                    }}
                        viewBox={`-30 ${chartHeight - 50} 30 ${-chartHeight + 100}`}
                    >
                        <VerticalScale stretchY={stretchY} maxTempo={shownCluster.highestBPM(tickToSeconds)} />
                    </svg>
                )}

                <div ref={scrollContainerRef} style={{ width: '100vw', overflow: 'scroll' }}>
                    {tickToSeconds && secondsToTick && (
                        <Skyline
                            part={part}
                            tempos={shownCluster}
                            setTempos={setTempoCluster}
                            onsets={onsets}
                            tickToSeconds={tickToSeconds}
                            stretchX={stretchX}
                            stretchY={stretchY}
                            mode={editable ? mode : undefined}
                            committedTempos={displayTempos}
                            silentOnsets={silentOnsets}
                            msm={msm}
                            drawnLines={shownLines}
                            onDrawLine={(line) => updateDrawnLines([...resolveOverlaps(drawnLines, line), line])}
                            onToggleSplitMode={() => setMode(prev => prev === 'split' ? undefined : 'split')}
                            evidenceDates={evidenceDates}
                            onSplit={(first, second, onset) => {
                                setSilentOnset(second.date.start, onset)
                                setTempoCluster(new TempoCluster([...tempoCluster.segments, first, second]))
                            }}
                            onPlaySegment={handleSegmentPlay}
                            onStopSegment={stop}
                            activeElements={activeElements}
                            onActivateElement={setActiveElement}
                            onPlayTempo={handleTempoPlay}
                            onStopTempo={stop}
                            committedTempoMidis={committedTempoMidis}
                        />
                    )}
                </div>
            </div>
        </div>
    )
}
