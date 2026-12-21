import { SVGProps, useMemo, useState } from "react"
import { computeInnerControlPointsXPositions, positionAtDate } from "../../fitting/transformers/dynamics/Approximation"
import type { Instruction } from "../../fitting/instructions/index"
import type { Normalized } from "espressivo"
import { areaPath, sampleTransition } from "../transitionSamples"

interface MovementSegmentProps extends SVGProps<SVGPathElement> {
    /** What of a `<movement>` the curve is drawn from, and where the next one takes over. */
    instruction: Pick<Instruction<'movement'>, 'id' | 'date' | 'position' | 'transitionTo' | 'curvature' | 'protraction'> & {
        endDate: number
    }
    stretchX: number
    stretchY: number
}

export const MovementSegment = ({ instruction, stretchX, stretchY, ...rest }: MovementSegmentProps) => {
    const [hovered, setHovered] = useState(false)

    // [knowledge] Key the path on the attributes, not on the instruction, which the desk reads
    // afresh on every render.
    const { date, endDate, position, transitionTo, curvature, protraction } = instruction

    const path = useMemo(() => {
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

        return areaPath(samples.map(({ x, value }) => ({ x, y: value * stretchY })), 0)
    }, [date, endDate, position, transitionTo, curvature, protraction, stretchX, stretchY])

    return (
        <g
            className='movementSegment'
            data-id={`movementSegment_${instruction.id}`}
        >
            <path
                d={path}
                fill="lightblue"
                fillOpacity={hovered ? 0.6 : 0.3}
                stroke="black"
                strokeWidth={1}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                {...rest}
            />
        </g>
    )
}