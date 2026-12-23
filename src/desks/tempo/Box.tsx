import { MouseEventHandler, useState } from "react"
import { asBPM } from "./Tempo"
import type { TempoSegment } from "./Tempo"
import { EVIDENCE_COLOUR } from "../evidence"

type BoxProps = {
  segment: TempoSegment

  tickToSeconds: (tick: number) => number
  stretchX: number
  stretchY: number

  onPlay?: (start: number, end: number) => void
  onStop?: () => void

  onToggleSelect: () => void
  onSelect: () => void
  onRemove: () => void
  /** Opens Base Text at the notes struck where the box begins; absent in the editor. */
  onFollow?: () => void

  splitMode: boolean
  onSplit: (first: TempoSegment, second: TempoSegment, onset: number) => void
  drawMode?: boolean
  /** Whether a selected call was fitted to this interval. */
  evidence?: boolean
}

/**
 * Renders one tempo segment as a box of the skyline.
 *
 * A click selects, shift-click toggles the selection, and alt-shift-click removes; where
 * `onFollow` is given, a click calls it instead.
 */
export const Box = (props: BoxProps) => {
  const [hovered, setHovered] = useState(false)
  const [splitSeconds, setSplitSeconds] = useState<number>()

  const { segment, tickToSeconds, stretchX, stretchY, onPlay, onStop, onToggleSelect, onSelect, onRemove, onFollow, splitMode, onSplit, drawMode, evidence } = props
  const { selected } = segment

  const start = tickToSeconds(segment.date.start)
  const end = tickToSeconds(segment.date.end)
  const bpm = asBPM(segment.date, tickToSeconds)
  const upperY = bpm * -stretchY

  const handleMouseMove: MouseEventHandler<SVGPolygonElement> = e => {
    if (!splitMode) return

    const margin = 75
    const x = e.clientX - (e.target as Element).closest('svg')!.getBoundingClientRect().left - margin
    setSplitSeconds(x / stretchX)
  }

  return (
    <g>
      {splitSeconds && (() => {
        const firstBpm = 60 / (splitSeconds - start)
        const secondBpm = 60 / (end - splitSeconds)
        const firstUpperY = firstBpm * -stretchY
        const secondUpperY = secondBpm * -stretchY
        return (
          <>
            <polygon
              className='box'
              points={[
                [start * stretchX, 0].join(','),
                [start * stretchX, firstUpperY].join(','),
                [splitSeconds * stretchX, firstUpperY].join(','),
                [splitSeconds * stretchX, 0].join(',')
              ].join(' ')}
              fill='white'
              fillOpacity={0.4}
              stroke='black'
              strokeDasharray='1 1'
              strokeWidth={1}
            />
            <polygon
              className='box'
              points={[
                [splitSeconds * stretchX, 0].join(','),
                [splitSeconds * stretchX, secondUpperY].join(','),
                [end * stretchX, secondUpperY].join(','),
                [end * stretchX, 0].join(',')
              ].join(' ')}
              fill='white'
              fillOpacity={0.4}
              stroke='black'
              strokeDasharray='1 1'
              strokeWidth={1}
            />
          </>
        )
      })()}

      {hovered && (
        <>
          <text
            x={start * stretchX}
            y={upperY - 5}
            dominantBaseline='hanging'
            fontSize={8}
            transform={`rotate(-90, ${start * stretchX}, ${upperY - 5})`}
          >
            {segment.date.start}
          </text>
          <text
            x={end * stretchX}
            y={upperY - 5}
            fontSize={8}
            transform={`rotate(-90, ${end * stretchX}, ${upperY - 5})`}
          >
            {segment.date.end}
          </text>
            <text
            x={-10}
            y={upperY - 5}
            fontSize={10}
            textAnchor="end"
            fontWeight="bold"
            >
            {bpm.toFixed(0)}
          </text>
        </>
      )}

      <polygon
        className='box'
        data-start={segment.date.start}
        data-length={segment.date.end - segment.date.start}
        data-derived={segment.derived ? '' : undefined}
        data-evidence={evidence ? '' : undefined}
        points={[
          [start * stretchX, 0].join(','),
          [start * stretchX, upperY].join(','),
          [end * stretchX, upperY].join(','),
          [end * stretchX, 0].join(',')
        ].join(' ')}
        fill={hovered ? 'lightgray' : 'white'}
        fillOpacity={0.4}
        stroke={evidence ? EVIDENCE_COLOUR : segment.derived ? '#9ca3af' : 'black'}
        strokeDasharray={segment.silent ? '1 1' : undefined}
        strokeWidth={selected ? 2 : evidence ? 1.5 : 1}
        pointerEvents={drawMode ? 'none' : undefined}
        style={onFollow ? { cursor: 'pointer' } : undefined}
        onMouseMove={handleMouseMove}
        onMouseOver={() => {
          onPlay?.(segment.date.start, segment.date.end)
          setHovered(true)
        }}
        onMouseOut={() => {
          onStop?.()
          setHovered(false)
          setSplitSeconds(undefined)
        }}
        onClick={(e) => {
          if (splitMode && splitSeconds) {
            const mid = (segment.date.start + segment.date.end) / 2
            const first: TempoSegment = {
              date: { start: segment.date.start, end: mid },
              selected: false,
              silent: true
            }
            const second: TempoSegment = {
              date: { start: mid, end: segment.date.end },
              selected: false,
              silent: true
            }
            onSplit(first, second, splitSeconds)
          }
          else if (onFollow) onFollow()
          else {
            if (e.shiftKey && e.altKey) onRemove()
            else if (e.shiftKey) onToggleSelect()
            else onSelect()
          }
        }}
      >
        {onFollow && <title>Open in Base Text</title>}
      </polygon>
    </g>
  )
}
