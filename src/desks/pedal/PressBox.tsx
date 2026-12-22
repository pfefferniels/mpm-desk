import { useState } from 'react'
import type { AlignedPedal } from '../../fitting/alignment'
import type { TickVertex } from '../../fitting/transformers/tempo/tickTimes'
import { laneY, stepLine } from '../pedalGeometry'
import { LANE_HEIGHT } from './layout'
import { EVIDENCE_COLOUR } from '../evidence'

const PRESS = '#4b5563'
const PICKED = 'hsl(220, 60%, 50%)'

/** How far about its line a press can be grabbed, in pixels across. */
const GRIP = 9

interface PressBoxProps {
    pedal: AlignedPedal
    /** The line the press recorded, on the tick grid. */
    line: readonly TickVertex[]
    stretchX: number
    /**
     * What of the press takes the pointer: the box its line encloses, or only the line, where the
     * box would cover something that is a target too.
     */
    grab?: 'box' | 'line'
    /** Whether a selected call was fitted to this press. */
    evidence?: boolean
    /** Being guided on the pedal desk: drawn as a press under the pointer is, and no target. */
    picked?: boolean
    /** What a click on the press does. Absent in the viewer, where the press is only named. */
    onPick?: (pedal: AlignedPedal) => void
}

/**
 * One recorded press, drawn in its lane as the line it recorded: at rest along the rail, a full
 * stroke down at the bottom.
 */
export const PressBox = ({
    pedal,
    line,
    stretchX,
    grab = 'box',
    evidence = false,
    picked = false,
    onPick,
}: PressBoxProps) => {
    const [hovered, setHovered] = useState(false)

    const lane = { type: pedal.type, rest: 0, pressed: LANE_HEIGHT }
    const placed = line.map(vertex => ({ x: vertex.date * stretchX, y: laneY(lane, vertex.position) }))
    const points = stepLine(placed, lane.rest)
    const from = line[0]?.date ?? 0
    const to = line.at(-1)?.date ?? from
    const box = { x: from * stretchX, y: 0, width: Math.max(1, (to - from) * stretchX), height: LANE_HEIGHT }
    const id = pedal['xml:id']
    const lit = picked || (hovered && onPick !== undefined)

    const target = {
        'data-press': id,
        style: onPick && { cursor: 'pointer' },
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false),
        onClick: onPick && (() => {
            // What a click does can swap the target out from under the pointer, which then never
            // leaves it.
            setHovered(false)
            onPick(pedal)
        }),
    }

    return (
        <g
            className='pedalPress'
            data-id={`pedalPress_${id}`}
            data-evidence={evidence ? '' : undefined}
            pointerEvents={picked ? 'none' : undefined}
        >
            <title>{`${pedal.type} @${String(Math.round(from))}`}</title>
            {/* A faint wash, so a marked press reads as marked across its whole span. */}
            {evidence && <rect {...box} fill={EVIDENCE_COLOUR} fillOpacity={0.08} pointerEvents='none' />}
            <polyline
                data-line={id}
                points={points}
                fill='none'
                stroke={lit ? PICKED : evidence ? EVIDENCE_COLOUR : PRESS}
                strokeWidth={lit || evidence ? 2 : 1.5}
                pointerEvents='none'
            />
            {grab === 'box'
                ? <rect {...target} {...box} fill='transparent' />
                : <polyline {...target} points={points} fill='none' stroke='transparent' strokeWidth={GRIP} />}
        </g>
    )
}
