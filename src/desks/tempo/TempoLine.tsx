import { MouseEventHandler, useState } from "react"
import { computeMillisecondsAt, getTempoAt } from "../../fitting/transformers/tempo/tempoCalculations"
import type { TempoWithEndDate } from "../../fitting/transformers/tempo/tempoCalculations"

/**
 * A `@bpm` as the hover label states it.
 *
 * A style-relative name such as "Allegro" is shown verbatim.
 */
const bpmLabel = (bpm: number | string | undefined): string | undefined =>
    typeof bpm === 'number' ? bpm.toFixed(2) : bpm

/**
 * How wide a written curve is to the pointer: six pixels either side of the drawn line.
 * Wider would take clicks from the boxes under the curve.
 */
const HIT_WIDTH = 12

/**
 * The keyframes of the flash a curve gives when its call is selected.
 *
 * Render once per skyline: keyframes are global to the document.
 */
export const TempoLineKeyframes = () => (
    <style>{`
        @keyframes tempo-highlight-fade {
            from { opacity: 0.2; }
            to { opacity: 0; }
        }
    `}</style>
)

interface TempoLineProps {
    tempo: TempoWithEndDate
    startTime: number
    stretchX: number
    stretchY: number
    active?: boolean
    onClick?: MouseEventHandler
    onMouseEnter?: () => void
    onMouseLeave?: () => void
}

export const TempoLine = ({ tempo, startTime, stretchX, stretchY, active, onClick, onMouseEnter, onMouseLeave }: TempoLineProps) => {
    const [hovered, setHovered] = useState(false)
    const [flashKey, setFlashKey] = useState(0)

    // The flash restarts by remounting the rect under a new `key`, on the edge into active only.
    const [wasActive, setWasActive] = useState(false)
    if (wasActive !== !!active) {
        setWasActive(!!active)
        if (active) setFlashKey(k => k + 1)
    }

    const step = 20
    const curvePoints: { time: number, bpm: number }[] = []
    for (let i = tempo.date; i <= tempo.endDate; i += step) {
        curvePoints.push({
            time: startTime + computeMillisecondsAt(i, tempo) / 1000,
            bpm: getTempoAt(i, tempo)
        })
    }

    if (curvePoints.length === 0) return null

    const points = curvePoints.map(p => `${p.time * stretchX},${p.bpm * -stretchY}`).join(' ')

    const color = 'hsl(220, 60%, 40%)'

    return (
        <g
            className='tempoLine'
            onMouseOver={() => setHovered(true)}
            onMouseOut={() => setHovered(false)}
            onClick={onClick}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
        >
            {hovered && (
                <>
                    <text x={curvePoints[0].time * stretchX} y={-stretchY * curvePoints[0].bpm - 10} fontSize={12}>
                        {bpmLabel(tempo.bpm)}
                    </text>
                    <text x={curvePoints[curvePoints.length - 1].time * stretchX} y={-stretchY * curvePoints[curvePoints.length - 1].bpm - 10} fontSize={12}>
                        {bpmLabel(tempo.transitionTo)}
                    </text>
                </>
            )}

            {flashKey > 0 && (
                <rect
                    key={`flash_${flashKey}`}
                    x={curvePoints[0].time * stretchX}
                    y={Math.min(...curvePoints.map(p => p.bpm * -stretchY)) - 10}
                    width={(curvePoints[curvePoints.length - 1].time - curvePoints[0].time) * stretchX}
                    height={Math.abs(Math.min(...curvePoints.map(p => p.bpm * -stretchY))) + 10}
                    fill="steelblue"
                    pointerEvents="none"
                    style={{
                        animation: 'tempo-highlight-fade 3.5s ease-out forwards',
                    }}
                />
            )}

            <polyline
                points={points}
                fill="none"
                strokeWidth={hovered ? 3 : 2}
                stroke={color}
                strokeOpacity={hovered ? 1 : 0.7}
            />

            {/* The pointer's target: the same line, wide and `transparent` (an unpainted stroke
                takes no pointer events), with no `pointerEvents` of its own so that it inherits
                the skyline's `none` under Draw. */}
            <polyline
                className="tempoLineHit"
                points={points}
                fill="none"
                strokeWidth={HIT_WIDTH}
                stroke="transparent"
            />
        </g>
    )
}
