import { useCallback, useEffect, useMemo, useState } from "react"
import { Box } from "./Box"
import { TempoCluster } from "./Tempo"
import type { TempoSegment, Onset, DrawnLine } from "./Tempo"
import { inferBeatLength, beatLengthLabel, findOnsetTick } from "./Tempo"
import { fitMeanTempoAt, optimizeForElapsedTime } from "../../fitting/transformers/tempo/tempoCalculations"
import { TempoLine, TempoLineKeyframes } from "./TempoLine"
import HorizontalScale from "./HorizontalScale"
import type { TempoWithEndDate } from "../../fitting/transformers/tempo/tempoCalculations"
import type { Alignment } from "../../fitting/alignment"
import { onsetSeconds } from "../noteTiming"
import { svgPoint } from "../../utils/svgPoint"
import type { MidiFile } from "midifile-ts"
import type { Scope } from "../TransformerViewProps"
import { useEditable } from "../../hooks/Editing"
import { useFollowBack } from "../../hooks/FollowBack"
import { EVIDENCE_COLOUR } from "../evidence"
import { useCallMenu } from "../../components/CallMenu"

export type SkylineMode = 'split' | 'draw' | undefined

interface SkylineProps {
  mode: SkylineMode

  part: Scope
  tempos: TempoCluster
  setTempos: (newTempos: TempoCluster) => void

  onsets: Onset[]

  tickToSeconds: (tick: number) => number
  stretchX: number
  stretchY: number

  committedTempos: TempoWithEndDate[]
  silentOnsets: Map<number, number>
  msm: Alignment

  drawnLines: DrawnLine[]
  onDrawLine: (line: DrawnLine) => void

  onSplit: (first: TempoSegment, second: TempoSegment, onset: number) => void
  onToggleSplitMode: () => void

  onPlaySegment?: (from: number, to: number) => void
  onStopSegment?: () => void

  activeElements?: string[]
  onActivateElement?: (elementId: string) => void

  onPlayTempo?: (midi: MidiFile | undefined) => void
  onStopTempo?: () => void
  committedTempoMidis: (MidiFile | undefined)[]

  /**
   * The dates of the chords the selected calls were fitted to. Their onsets are marked, and so
   * is each measured box with both ends among them.
   */
  evidenceDates?: ReadonlySet<number>
}

/** Nothing is evidence: what a skyline with no call selected marks. */
const noEvidence: ReadonlySet<number> = new Set()

/**
 * The boxes, the curves over them, and the strokes that become new curves.
 *
 * When not editable, gestures that change the boxes are withheld, and a click on a box follows
 * it back to Base Text.
 */
export function Skyline({ part, tempos, setTempos, onsets, drawnLines, onDrawLine, tickToSeconds, stretchX, stretchY, mode, onSplit, onToggleSplitMode, onPlaySegment, onStopSegment, activeElements, onActivateElement, committedTempos, silentOnsets, msm, onPlayTempo, onStopTempo, committedTempoMidis, evidenceDates = noEvidence }: SkylineProps) {
  const editable = useEditable()
  const { forElement } = useCallMenu()
  const { follow } = useFollowBack()
  const [, setHoveredKey] = useState<string>()
  const [drawStart, setDrawStart] = useState<{ x: number, y: number }>()
  const [drawEnd, setDrawEnd] = useState<{ x: number, y: number }>()
  const [drawTrail, setDrawTrail] = useState<{ seconds: number, bpm: number }[]>([])
  const [hoveredEndpoint, setHoveredEndpoint] = useState<number>()
  const [connectingFrom, setConnectingFrom] = useState<number>()

  const isDrawMode = mode === 'draw'

  const onsetXPositions = useMemo(
    () => onsets.map(o => tickToSeconds(o.date) * stretchX),
    [onsets, tickToSeconds, stretchX]
  )

  const snapX = (svgX: number): number => {
    let best = svgX
    let bestDist = Infinity
    for (const ox of onsetXPositions) {
      const dist = Math.abs(svgX - ox)
      if (dist < bestDist) {
        bestDist = dist
        best = ox
      }
    }
    return best
  }

  const cancelDraw = () => {
    setDrawStart(undefined)
    setDrawEnd(undefined)
    setDrawTrail([])
    setConnectingFrom(undefined)
  }

  const combineSelected = () => {
    const selected = tempos.segments.filter(s => s.selected)
    if (selected.length < 2) return
    const combined: TempoSegment = {
      date: {
        start: Math.min(...selected.map(s => s.date.start)),
        end: Math.max(...selected.map(s => s.date.end))
      },
      selected: false,
      silent: false
    }
    tempos.unselectAll()
    setTempos(new TempoCluster([...tempos.segments, combined]))
  }

  /** Removes the selected boxes and returns whether there were any. */
  const removeSelected = () => {
    const selected = tempos.segments.filter(s => s.selected)
    if (selected.length === 0) return false
    for (const s of selected) tempos.removeTempo(s)
    setTempos(new TempoCluster(tempos.segments))
    return true
  }

  // Escape is heard document-wide; the editing keys are handled on the focused SVG below.
  const unselectOnEscape = useCallback((event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    cancelDraw()
    if (!editable) return
    tempos.unselectAll()
    setTempos(new TempoCluster(tempos.segments))
  }, [tempos, setTempos, editable])

  useEffect(() => {
    document.addEventListener('keydown', unselectOnEscape)
    return () => document.removeEventListener('keydown', unselectOnEscape)
  }, [unselectOnEscape])

  const startX = stretchX * tempos.startOnset(tickToSeconds)
  const endX = stretchX * tempos.endOnset(tickToSeconds)
  const width = endX - startX
  const height = -stretchY * tempos.highestBPM(tickToSeconds)
  const margin = 50

  return (
    <svg
      className='skyline'
      tabIndex={-1}
      style={{ margin: '3rem', outline: 'none', cursor: isDrawMode ? 'crosshair' : undefined }}
      onMouseDown={(e) => {
        e.currentTarget.focus()
        if (!isDrawMode || e.button !== 0) return
        // [knowledge] Without a screen CTM the skyline is not laid out: ignore the event rather
        // than fall back to the origin, which would start a stroke at 0 s, 0 bpm.
        const pt = svgPoint(e.currentTarget, e.clientX, e.clientY)
        if (!pt) return
        const snapped = { x: snapX(pt.x), y: pt.y }
        setDrawStart(snapped)
        setDrawEnd(snapped)
        setDrawTrail([])
      }}
      onMouseMove={(e) => {
        if (!drawStart) return
        // A move that cannot be placed adds no point, as on mouse down.
        const pt = svgPoint(e.currentTarget, e.clientX, e.clientY)
        if (!pt) return
        setDrawEnd({ x: snapX(pt.x), y: pt.y })
        setDrawTrail(prev => [...prev, { seconds: pt.x / stretchX, bpm: -pt.y / stretchY }])
      }}
      onMouseUp={() => {
        if (drawStart && drawEnd && drawStart.x !== drawEnd.x) {
          const from = { seconds: drawStart.x / stretchX, bpm: -drawStart.y / stretchY }
          const to = { seconds: drawEnd.x / stretchX, bpm: -drawEnd.y / stretchY }
          const meanTempoAt = fitMeanTempoAt(from, to, drawTrail)
          const beatLen = connectingFrom !== undefined
            ? drawnLines[connectingFrom].beatLength
            : inferBeatLength(from.seconds, from.bpm, onsets, tickToSeconds)

          const startTick = findOnsetTick(from.seconds, onsets, tickToSeconds)
          const endTick = findOnsetTick(to.seconds, onsets, tickToSeconds)

          if (startTick !== undefined && endTick !== undefined && startTick !== endTick) {
            const targetMs = Math.abs(to.seconds - from.seconds) * 1000
            const opt = optimizeForElapsedTime(
              from.bpm, to.bpm, meanTempoAt, beatLen,
              startTick, endTick, targetMs
            )
            onDrawLine({
              from: { seconds: from.seconds, bpm: opt.startBpm },
              to: { seconds: to.seconds, bpm: opt.endBpm },
              meanTempoAt: opt.meanTempoAt,
              beatLength: beatLen,
              bpmScaled: opt.bpmScaled,
              startTick,
              endTick
            })
          } else {
            onDrawLine({ from, to, meanTempoAt, beatLength: beatLen, startTick, endTick })
          }
        }
        cancelDraw()
      }}
      onMouseLeave={() => cancelDraw()}
      onKeyDown={(e) => {
        // Editor shortcuts such as ⌘S pass through, and only the editor edits boxes.
        if (!editable || e.metaKey || e.ctrlKey || e.altKey) return
        // [knowledge] A Backspace that removed boxes must stop here: the editor also removes
        // the selected call on Backspace.
        if (e.key === 'Backspace') {
          if (removeSelected()) e.stopPropagation()
        }
        else if (e.key === 'c') combineSelected()
        else if (e.key === 's') onToggleSplitMode()
      }}
      width={width + margin * 2}
      height={-height + margin * 2}
      viewBox={[
        startX - margin, // x
        height - margin, // y
        width + margin, // width
        -height + margin * 2 // height
      ].join(' ')}
    >
      <HorizontalScale
        stretchX={stretchX}
        offset={Math.max(...(tempos.segments.map(t => tickToSeconds(t.date.end)))) || 0}
      />

      {onsets.map((onset) => {
        const evidence = evidenceDates.has(onset.date)
        return (
          <line
            key={`tick_${onset.date}`}
            className='onset'
            data-date={onset.date}
            data-evidence={evidence ? '' : undefined}
            x1={tickToSeconds(onset.date) * stretchX}
            x2={tickToSeconds(onset.date) * stretchX}
            y1={0}
            y2={evidence ? 14 : 10}
            stroke={evidence ? EVIDENCE_COLOUR : "gray"}
            strokeWidth={evidence ? 1.5 : 0.5}
          />
        )
      })}

      {tempos?.sort(tickToSeconds).map((tempo: TempoSegment, index: number) => {
        const boxKey = `${tempo.date.start}_${tempo.date.end}`
        return (
          <g
            key={`box${index}`}
            onMouseEnter={() => setHoveredKey(boxKey)}
            onMouseLeave={() => setHoveredKey(k => k === boxKey ? undefined : k)}
          >
            <Box
              segment={tempo}
              tickToSeconds={tickToSeconds}
              stretchX={stretchX || 0}
              stretchY={stretchY || 0}
              onPlay={onPlaySegment}
              onStop={onStopSegment}
              evidence={!tempo.derived && evidenceDates.has(tempo.date.start) && evidenceDates.has(tempo.date.end)}
              onSelect={() => {
                if (!editable || isDrawMode || tempo.derived) return
                tempos.unselectAll()
                tempo.selected = true
                setTempos(new TempoCluster(tempos.segments))
              }}
              onToggleSelect={() => {
                if (!editable || isDrawMode || tempo.derived) return
                tempo.selected = !tempo.selected
                setTempos(new TempoCluster(tempos.segments))
              }}
              onRemove={() => {
                if (!editable || tempo.derived) return
                tempos.removeTempo(tempo)
                setTempos(new TempoCluster(tempos.segments))
              }}
              // The editor's click selects, whatever the app hands down.
              onFollow={follow && !editable && !isDrawMode
                ? () => follow({
                  notes: msm.in(part).notesAtDate(tempo.date.start).map(note => note['xml:id']),
                  date: tempo.date.start,
                })
                : undefined}
              splitMode={mode === 'split' && !tempo.derived}
              onSplit={onSplit}
              drawMode={isDrawMode}
            />
          </g>
        )
      })}

      {/* Under Draw the curves take no pointer: a stroke crossing one would select it. */}
      <g pointerEvents={isDrawMode ? 'none' : undefined}>
        <TempoLineKeyframes />
        {committedTempos.map((t, i) => {
          // The skyline is in seconds; the recording's milliseconds go through `noteTiming`.
          const recorded = msm.in(part).notesAtDate(t.date)[0]
          let startTime: number | undefined = recorded === undefined ? undefined : onsetSeconds(recorded)
          if (startTime === undefined) {
            startTime = silentOnsets.get(t.date)
          }
          // A global tempo may begin where this part is silent: place it by this part's onsets
          // rather than at zero.
          if (startTime === undefined) {
            startTime = tickToSeconds(t.date)
          }

          // A curve without an `@xml:id` cannot be traced to its call, so it neither lights up
          // nor selects.
          const id = t.id

          return (
            <g key={`tempo_${i}`} onContextMenu={forElement(id)}>
              <TempoLine
                tempo={t}
                startTime={startTime || 0}
                stretchX={stretchX}
                stretchY={stretchY}
                active={id !== undefined && activeElements?.includes(id)}
                onClick={onActivateElement && id !== undefined ? () => onActivateElement(id) : undefined}
                onMouseEnter={onPlayTempo ? () => onPlayTempo(committedTempoMidis[i]) : undefined}
                onMouseLeave={onStopTempo}
              />
            </g>
          )
        })}
      </g>

      {drawnLines.map((dl, i) => {
        const p = Math.log(0.5) / Math.log(dl.meanTempoAt)
        const numSamples = 50
        const points: string[] = []
        for (let j = 0; j <= numSamples; j++) {
          const x = j / numSamples
          const seconds = dl.from.seconds + x * (dl.to.seconds - dl.from.seconds)
          const bpm = dl.from.bpm + Math.pow(x, p) * (dl.to.bpm - dl.from.bpm)
          points.push(`${seconds * stretchX},${bpm * -stretchY}`)
        }
        const startX2 = dl.from.seconds * stretchX
        const startY = dl.from.bpm * -stretchY
        const endX2 = dl.to.seconds * stretchX
        const endY = dl.to.bpm * -stretchY
        const isEndHovered = hoveredEndpoint === i
        const midSeconds = (dl.from.seconds + dl.to.seconds) / 2
        const midBpm = dl.from.bpm + Math.pow(0.5, p) * (dl.to.bpm - dl.from.bpm)
        const prev = drawnLines[i - 1]
        const isConnected = prev && prev.to.seconds === dl.from.seconds && prev.to.bpm === dl.from.bpm
        return (
          <g key={`drawn_${i}`} className='drawnLine'>
            <polyline
              points={points.join(' ')}
              fill='none'
              stroke='hsl(220, 60%, 40%)' strokeWidth={2}
              pointerEvents='none'
            />
            <text
              x={midSeconds * stretchX}
              y={midBpm * -stretchY - 8}
              fontSize={8}
              textAnchor='middle'
              fill='hsl(220, 60%, 40%)'
              pointerEvents='none'
            >
              {beatLengthLabel(dl.beatLength)}
            </text>
            {/* BPM labels at start and end (skip start if connected to previous curve) */}
            {!isConnected && <text
              x={startX2}
              y={startY - 8}
              fontSize={7}
              textAnchor='start'
              fill={dl.bpmScaled ? 'hsl(30, 80%, 45%)' : 'hsl(220, 60%, 40%)'}
              opacity={0.7}
              pointerEvents='none'
            >
              {dl.bpmScaled ? '~' : ''}{dl.from.bpm.toFixed(1)}
            </text>}
            <text
              x={endX2}
              y={endY - 8}
              fontSize={7}
              textAnchor='end'
              fill={dl.bpmScaled ? 'hsl(30, 80%, 45%)' : 'hsl(220, 60%, 40%)'}
              opacity={0.7}
              pointerEvents='none'
            >
              {dl.bpmScaled ? '~' : ''}{dl.to.bpm.toFixed(1)}
            </text>
            {isDrawMode && !drawStart && (
              <circle
                cx={endX2} cy={endY} r={4}
                fill={isEndHovered ? 'gold' : 'transparent'}
                stroke={isEndHovered ? 'gold' : 'hsl(220, 60%, 40%)'}
                strokeWidth={1.5}
                opacity={isEndHovered ? 1 : 0.6}
                style={{ cursor: 'grab' }}
                pointerEvents="all"
                onMouseEnter={() => setHoveredEndpoint(i)}
                onMouseLeave={() => setHoveredEndpoint(undefined)}
                onMouseDown={(e) => {
                  if (e.button !== 0) return
                  e.stopPropagation()
                  const start = { x: endX2, y: endY }
                  setDrawStart(start)
                  setDrawEnd(start)
                  setDrawTrail([])
                  setConnectingFrom(i)
                }}
              />
            )}
          </g>
        )
      })}

      {/* Draw preview curve (with live optimizer) */}
      {drawStart && drawEnd && drawStart.x !== drawEnd.x && (() => {
        const rawFrom = { seconds: drawStart.x / stretchX, bpm: -drawStart.y / stretchY }
        const rawTo = { seconds: drawEnd.x / stretchX, bpm: -drawEnd.y / stretchY }
        const im = fitMeanTempoAt(rawFrom, rawTo, drawTrail)
        const beatLen = connectingFrom !== undefined
          ? drawnLines[connectingFrom].beatLength
          : inferBeatLength(rawFrom.seconds, rawFrom.bpm, onsets, tickToSeconds)
        const sTick = findOnsetTick(rawFrom.seconds, onsets, tickToSeconds)
        const eTick = findOnsetTick(rawTo.seconds, onsets, tickToSeconds)

        let from = rawFrom, to = rawTo, finalIm = im, scaled = false
        if (sTick !== undefined && eTick !== undefined && sTick !== eTick) {
          const targetMs = Math.abs(rawTo.seconds - rawFrom.seconds) * 1000
          const opt = optimizeForElapsedTime(rawFrom.bpm, rawTo.bpm, im, beatLen, sTick, eTick, targetMs)
          from = { seconds: rawFrom.seconds, bpm: opt.startBpm }
          to = { seconds: rawTo.seconds, bpm: opt.endBpm }
          finalIm = opt.meanTempoAt
          scaled = opt.bpmScaled
        }

        const p = Math.log(0.5) / Math.log(finalIm)
        const numSamples = 50
        const points: string[] = []
        for (let j = 0; j <= numSamples; j++) {
          const x = j / numSamples
          const seconds = from.seconds + x * (to.seconds - from.seconds)
          const bpm = from.bpm + Math.pow(x, p) * (to.bpm - from.bpm)
          points.push(`${seconds * stretchX},${bpm * -stretchY}`)
        }
        return (
          <g>
            <polyline
              points={points.join(' ')}
              fill='none'
              stroke='gold' strokeWidth={2}
              strokeDasharray='6 4'
              pointerEvents='none'
            />
            <text
              x={from.seconds * stretchX}
              y={from.bpm * -stretchY - 8}
              fontSize={7} textAnchor='start'
              fill={scaled ? 'hsl(30, 80%, 45%)' : 'gold'}
              pointerEvents='none'
            >
              {scaled ? '~' : ''}{from.bpm.toFixed(1)}
            </text>
            <text
              x={to.seconds * stretchX}
              y={to.bpm * -stretchY - 8}
              fontSize={7} textAnchor='end'
              fill={scaled ? 'hsl(30, 80%, 45%)' : 'gold'}
              pointerEvents='none'
            >
              {scaled ? '~' : ''}{to.bpm.toFixed(1)}
            </text>
            <text
              x={(from.seconds + to.seconds) / 2 * stretchX}
              y={(from.bpm + Math.pow(0.5, p) * (to.bpm - from.bpm)) * -stretchY - 8}
              fontSize={8} textAnchor='middle'
              fill='gold'
              pointerEvents='none'
            >
              {beatLengthLabel(beatLen)}
            </text>
          </g>
        )
      })()}
    </svg>
  )
}
