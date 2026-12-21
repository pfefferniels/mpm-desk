import { computeInnerControlPointsXPositions, volumeAtDate } from "../../fitting/transformers/dynamics/Approximation"
import { DynamicsWithEndDate } from "../../fitting/transformers/dynamics/InsertDynamics"
import { useMemo, useState } from "react"
import { areaPath, sampleTransition } from "../transitionSamples"
import type { VelocityAxis } from "../velocityAxis"

interface CurveSegmentProps {
    active: boolean
    instruction: DynamicsWithEndDate
    stretchX: number
    /** The plot's, so a curve and the dots it was fitted over are drawn to the one scale. */
    axis: VelocityAxis
    onClick: () => void
}

export const CurveSegment = ({ instruction, stretchX, axis, active, onClick }: CurveSegmentProps) => {
    const [hovered, setHovered] = useState(false)

    // [knowledge] Key the path on the attributes, not on the instruction, which the desk reads
    // afresh on every render.
    const { date, endDate, volume, transitionTo, curvature, protraction } = instruction

    const path = useMemo(() => {
        const span = {
            date,
            endDate,
            volume,
            transitionTo,
            // Absent, both are 0.0, as `resolveDynamics` fills them. See issue #15.
            ...computeInnerControlPointsXPositions(curvature ?? 0.0, protraction ?? 0.0)
        }

        const samples = sampleTransition(span, at => volumeAtDate(span, at), stretchX)

        // Filled to the foot of the axis, which need not be velocity 0.
        return areaPath(
            samples.map(({ x, value }) => ({ x, y: axis.y(value) })),
            axis.y(axis.min),
            { closed: true }
        )
    }, [date, endDate, volume, transitionTo, curvature, protraction, stretchX, axis])

    return (
        <g
            className='curveSegment'
            data-id={`curve_${instruction.id}`}
            onClick={onClick}
        >
            <path
                d={path}
                fill={active ? 'darkblue' : 'lightblue'}
                fillOpacity={hovered ? 0.6 : 0.3}
                stroke="black"
                strokeWidth={1}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
            />
        </g>
    )
}
