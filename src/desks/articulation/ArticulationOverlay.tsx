import { useState } from "react"
import type { AlignedNote } from "../../fitting/alignment"
import type { ArticulationDefOptions, Instruction } from "../../fitting/instructions/index"
import type { Residual } from "../../fitting/residual"
import { convexHull } from "../../utils/convexHull"
import { barThickness } from "./barThickness"

interface ArticulationOverlayProps {
    instruction: Instruction<'articulation'>
    def?: ArticulationDefOptions
    notes: AlignedNote[]
    /** Where each note's recorded span sits on the tick grid — the same figures the notes are drawn from. */
    residual: Residual
    stretchX: number
    /** The middle of a note's row, as the notes are drawn on. */
    yOf: (note: AlignedNote) => number
    active: boolean
    onClick: () => void
}

const padding = 4

export const ArticulationOverlay = ({ instruction, def, notes, residual, stretchX, yOf, active, onClick }: ArticulationOverlayProps) => {
    const [hovered, setHovered] = useState(false)

    const noteIds = instruction.noteid?.split(' ') || []
    const affected = notes.filter(n => noteIds.includes(`#${n["xml:id"]}`))

    if (affected.length === 0) return null

    const cornerPoints: { x: number; y: number }[] = []

    for (const note of affected) {
        const placed = residual.of(note)
        const onset = note.date
        // The same two decisions the note itself is drawn from, so the hull wraps what is on
        // screen: an unplaceable note has a zero-length recorded span, and the bar is as thick as
        // `barThickness` makes it.
        const duration = placed?.tickDuration ?? 0
        const noteHeight = barThickness(placed?.velocity)

        const x = onset * stretchX
        const w = Math.max(1, (onset + duration) * stretchX - x)
        const cy = yOf(note)
        const top = cy - noteHeight / 2
        const bottom = cy + noteHeight / 2

        cornerPoints.push(
            { x: x - padding, y: top - padding },
            { x: x + w + padding, y: top - padding },
            { x: x + w + padding, y: bottom + padding },
            { x: x - padding, y: bottom + padding }
        )
    }

    const hull = convexHull(cornerPoints)
    const pointsStr = hull.map(p => `${p.x},${p.y}`).join(' ')

    const minX = Math.min(...hull.map(p => p.x))
    const maxX = Math.max(...hull.map(p => p.x))
    const minY = Math.min(...hull.map(p => p.y))
    const centerX = (minX + maxX) / 2

    // The modifiers as the document states them, an unstated one absent: the label shows the
    // attributes actually written, not the neutral values the renderer would use in their place.
    const source = def ?? instruction
    const r = (n: number) => Math.round(n * 100) / 100
    const attrs: string[] = []
    if (source.relativeDuration !== undefined) attrs.push(`duration: ${r(source.relativeDuration)}`)
    if (source.relativeVelocity !== undefined) attrs.push(`velocity: ${r(source.relativeVelocity)}`)
    if (source.absoluteDuration !== undefined) attrs.push(`abs. duration: ${r(source.absoluteDuration)}`)
    if (source.absoluteDurationChange !== undefined) attrs.push(`duration change: ${r(source.absoluteDurationChange)}`)

    return (
        <g>
            <polygon
                points={pointsStr}
                fill={active ? 'darkblue' : 'lightblue'}
                fillOpacity={hovered ? 0.4 : 0.2}
                stroke="black"
                strokeWidth={0.5}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onClick={onClick}
                style={{ cursor: 'pointer' }}
            />
            {hovered && attrs.length > 0 && (
                <text
                    x={centerX}
                    y={minY - 8}
                    textAnchor="middle"
                    fontSize={10}
                    fill="black"
                    style={{ pointerEvents: 'none' }}
                >
                    {attrs.join(', ')}
                </text>
            )}
        </g>
    )
}
