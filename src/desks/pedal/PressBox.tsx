import { useState } from 'react'
import type { AlignedPedal } from '../../fitting/alignment'
import type { TickVertex } from '../../fitting/transformers/tempo/tickTimes'
import { laneY, stepLine } from '../pedalGeometry'
import { ROW_HEIGHT } from './layout'
import { EVIDENCE_COLOUR } from '../evidence'

const PRESS = '#4b5563'
const PICKED = 'hsl(220, 60%, 50%)'

interface PressBoxProps {
    pedal: AlignedPedal
    /** The line the press recorded, on the tick grid. */
    line: readonly TickVertex[]
    /** The top of the row it is drawn on. */
    y: number
    stretchX: number
    /** Whether a selected call was fitted to this press. */
    evidence?: boolean
    /** Being guided on the pedal desk, and drawn as a press under the pointer is. */
    picked?: boolean
    /** What a click on the press does. Absent in the viewer, where the press is no target. */
    onPick?: (pedal: AlignedPedal) => void
}

/**
 * One recorded press, drawn as the line it recorded: at rest along the top of its row, a full
 * stroke down at the bottom.
 *
 * The box the line encloses takes the click, not the line. Without `onPick` it is only drawn.
 */
export const PressBox = ({ pedal, line, y, stretchX, evidence = false, picked = false, onPick }: PressBoxProps) => {
    const [hovered, setHovered] = useState(false)

    const lane = { type: pedal.type, rest: y, pressed: y + ROW_HEIGHT }
    const placed = line.map(vertex => ({ x: vertex.date * stretchX, y: laneY(lane, vertex.position) }))
    const from = line[0]?.date ?? 0
    const to = line.at(-1)?.date ?? from
    const id = pedal['xml:id']

    return (
        <g
            className='pedalPress'
            data-id={`pedalPress_${id}`}
            data-evidence={evidence ? '' : undefined}
        >
            <polyline
                data-line={id}
                points={stepLine(placed, y)}
                fill='none'
                stroke={hovered || picked ? PICKED : evidence ? EVIDENCE_COLOUR : PRESS}
                strokeWidth={hovered || picked || evidence ? 2 : 1.5}
                pointerEvents='none'
            />
            <rect
                data-press={id}
                x={from * stretchX}
                y={y}
                width={Math.max(1, (to - from) * stretchX)}
                height={ROW_HEIGHT}
                // A faint wash, so a marked press reads as marked across its whole span.
                fill={evidence ? EVIDENCE_COLOUR : 'transparent'}
                fillOpacity={evidence ? 0.08 : undefined}
                style={onPick ? { cursor: 'pointer' } : undefined}
                onMouseEnter={onPick ? () => setHovered(true) : undefined}
                onMouseLeave={onPick ? () => setHovered(false) : undefined}
                onClick={onPick ? () => onPick(pedal) : undefined}
            >
                <title>{`${pedal.type} @${String(Math.round(from))}`}</title>
            </rect>
        </g>
    )
}
