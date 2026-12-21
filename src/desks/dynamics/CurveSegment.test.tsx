import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { CurveSegment } from './CurveSegment'
import {
    computeInnerControlPointsXPositions,
    volumeAtDate,
} from '../../fitting/transformers/dynamics/Approximation'
import type { DynamicsWithEndDate } from '../../fitting/transformers/dynamics/InsertDynamics'
import type { VelocityAxis } from '../velocityAxis'

/**
 * The desk draws the curve the renderer sounds: an absent `@curvature` is 0.0, as espressivo
 * fills it. See issue #15.
 */

const ramp: DynamicsWithEndDate = {
    id: 'd0',
    date: 0,
    endDate: 720,
    volume: 0,
    transitionTo: 127,
}

/** One unit a step, velocity 127 along the top, so a volume reads straight back off its y. */
const axis: VelocityAxis = {
    min: 0,
    max: 127,
    perStep: 1,
    y: velocity => 127 - velocity,
    velocityAt: y => 127 - y,
}

/** The volumes the drawn `d` attribute encodes, by date, the baseline corners dropped. */
const drawnVolumes = (instruction: DynamicsWithEndDate): Map<number, number> => {
    const { container } = render(
        <svg>
            <CurveSegment
                instruction={instruction}
                stretchX={1}
                axis={axis}
                active={false}
                onClick={() => { }}
            />
        </svg>
    )

    const d = container.querySelector('path')?.getAttribute('d') ?? ''
    const volumes = new Map<number, number>()
    for (const [, x, y] of d.matchAll(/L (-?[\d.]+) (-?[\d.]+)/g)) {
        const date = Number(x)
        // 127 - y is the volume; the baseline corners repeat dates already drawn.
        if (!volumes.has(date)) volumes.set(date, 127 - Number(y))
    }
    return volumes
}

/** What `volumeAtDate`, the renderer's own shape, answers for a given curvature. */
const soundedVolume = (instruction: DynamicsWithEndDate, curvature: number, date: number) =>
    volumeAtDate(
        { ...instruction, ...computeInnerControlPointsXPositions(curvature, 0.0) },
        date
    )

describe('CurveSegment', () => {
    // A quarter of the way in, where an S-curve and a straight ramp are far apart.
    const probe = 180

    it('draws an absent @curvature as the straight ramp the renderer sounds', () => {
        const drawn = drawnVolumes(ramp)

        expect(drawn.get(probe)).toBeCloseTo(soundedVolume(ramp, 0.0, probe), 6)
        expect(drawn.get(probe)).not.toBeCloseTo(soundedVolume(ramp, 0.5, probe), 1)
    })

    it('draws an explicit curvature="0" as no bend, not as an absent attribute', () => {
        const drawn = drawnVolumes({ ...ramp, curvature: 0 })

        expect(drawn.get(probe)).toBeCloseTo(soundedVolume(ramp, 0.0, probe), 6)
    })

    it('still honours a stated curvature', () => {
        const bent = { ...ramp, curvature: 0.5 }
        const drawn = drawnVolumes(bent)

        expect(drawn.get(probe)).toBeCloseTo(soundedVolume(bent, 0.5, probe), 6)
    })

    /** The desk samples per pixel rather than per tick; see issue #31. */
    it('samples what the segment covers on screen, not what it covers in ticks', () => {
        const long = { ...ramp, endDate: 46_000 }
        const corners = (stretchX: number) => {
            const { container } = render(
                <svg>
                    <CurveSegment
                        instruction={long}
                        stretchX={stretchX}
                        axis={axis}
                        active={false}
                        onClick={() => { }}
                    />
                </svg>
            )
            return [...(container.querySelector('path')?.getAttribute('d') ?? '').matchAll(/L /g)].length
        }

        expect(corners(0.3)).toBe(Math.ceil(46_000 * 0.3) + 2)
        expect(corners(0.005)).toBe(Math.ceil(46_000 * 0.005) + 2)
    })
})
