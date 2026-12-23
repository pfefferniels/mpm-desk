import { SVGProps, useState } from "react"
import { computeInnerControlPointsXPositions, positionAtDate } from "../../fitting/transformers/dynamics/Approximation"
import type { Instruction } from "../../fitting/instructions/index"
import type { Normalized } from "espressivo"
import { areaPath, sampleTransition } from "../transitionSamples"

/** The curve of a movement, apart from the line of a press in the same lane. */
const CURVE = '#0e7490'

interface MovementSegmentProps extends SVGProps<SVGPathElement> {
    /** What of a `<movement>` the curve is drawn from, and where the next one takes over. */
    instruction: Pick<Instruction<'movement'>, 'id' | 'date' | 'position' | 'transitionTo' | 'curvature' | 'protraction'> & {
        endDate: number
    }
    stretchX: number
    stretchY: number
}

/**
 * One movement: the area between the rail and its curve, which takes the pointer and what is not
 * named here, and the curve itself, which is all that is stroked. The area's sides would read as
 * the presses' going down and up.
 */
export const MovementSegment = ({
    instruction,
    stretchX,
    stretchY,
    stroke = CURVE,
    strokeDasharray,
    ...rest
}: MovementSegmentProps) => {
    const [hovered, setHovered] = useState(false)

    // [knowledge] Key the path on the attributes, not on the instruction, which the desk reads
    // afresh on every render.
    const { date, endDate, position, transitionTo, curvature, protraction } = instruction

    const span = {
        date,
        endDate,
        transitionTo,
        // An absent `@position` is drawn from a released pedal.
        position: (position ?? 0) as Normalized,
        // `<movement>` defaults are curvature 0.4 and protraction 0.0, unlike dynamics'.
        // `??`, not `||`: `curvature="0"` is stated.
        ...computeInnerControlPointsXPositions(curvature ?? 0.4, protraction ?? 0.0)
    }
    const samples = sampleTransition(span, at => positionAtDate(span, at), stretchX)
    const points = samples.map(({ x, value }) => ({ x, y: value * stretchY }))

    return (
        <g
            className='movementSegment'
            data-id={`movementSegment_${instruction.id}`}
        >
            <path
                d={areaPath(points, 0)}
                fill="lightblue"
                fillOpacity={hovered ? 0.6 : 0.3}
                // Not absent: at rest the area has no height, and only its outline to be hit by.
                stroke="transparent"
                strokeWidth={1}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                {...rest}
            />
            <polyline
                points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
                fill="none"
                stroke={stroke}
                strokeWidth={1.5}
                strokeDasharray={strokeDasharray}
                pointerEvents="none"
            />
        </g>
    )
}