import { MouseEventHandler, useState } from "react"
import { Instruction } from "../../fitting/instructions/index"
import { PULSES_PER_WHOLE } from "../../fitting/ppq"
import type { DatedTimeSignature } from "../../fitting/timeSignature"
import { Accentuation } from "./AccentuationDesk"

interface PatternProps {
    pattern: Instruction<'accentuationPattern'> & { length: number, children: Accentuation[] }
    stretchX: number
    stretchY: number
    getScreenY: (velocity: number) => number
    /** The signature governing the pattern: its beat and the phase it is read on. */
    signature: DatedTimeSignature | undefined
    onClick?: MouseEventHandler
    selected: boolean
}

export const Pattern = ({ pattern, stretchX, stretchY, getScreenY, signature, onClick, selected }: PatternProps) => {
    const [hovered, setHovered] = useState(false)

    const denominator = signature?.denominator ?? 4
    const beatTicks = PULSES_PER_WHOLE / denominator
    const patternTicks = pattern.length * beatTicks

    // The def fills in absent numbers, but a literal `NaN` parses as a number and would spoil
    // the `Math.min`/`Math.max`.
    const allPositions = pattern.children
        .map(child => [child.value, child.transitionFrom, child.transitionTo])
        .flat()
        .filter(n => !isNaN(n))

    const posMin = Math.min(...allPositions) * pattern.scale
    const posMax = Math.max(...allPositions) * pattern.scale

    /**
     * Where the renderer sounds a beat of this pattern: the first `tsDate + k · patternTicks` at
     * or after the pattern's start, never counted from the instruction's `@date` (issue #47).
     */
    const tickOf = (beat: number) => {
        const raw = (signature?.date ?? 0) + (beat - 1) * beatTicks
        return raw + Math.ceil((pattern.date - raw) / patternTicks) * patternTicks
    }

    return (
        <g className="pattern" data-id={pattern.id} data-ref={pattern.accentuationPatternDefName} onClick={onClick}>
            {pattern.accentuationPatternDefName === 'neutral' && (
                <line
                    x1={pattern.date * stretchX}
                    y1={getScreenY(2)}
                    x2={pattern.date * stretchX}
                    y2={getScreenY(-2)}
                    stroke='red'
                    strokeWidth={2}
                />
            )}

            <rect
                x={pattern.date * stretchX}
                y={getScreenY(posMax)}
                width={patternTicks * stretchX}
                height={getScreenY(posMin) - getScreenY(posMax)}
                fill='red'
                fillOpacity={(hovered || selected) ? 0.6 : 0.2}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                strokeWidth={0.8}
                stroke='black'
                strokeDasharray={'5 5'}
            />

            {hovered && (
                <text
                    x={pattern.date * stretchX - 5}
                    y={getScreenY(posMin + (posMax - posMin) / 2)}
                    fontSize={10}
                    fill="black"
                >
                    {pattern.scale.toFixed(0)}
                </text>
            )}

            {pattern.children.map((child, i) => {
                const nextBeat = i === pattern.children.length - 1
                    ? (pattern.length + 1)
                    : pattern.children[i + 1].beat

                // The def fills absent transition ends at parse time.
                const from = child.value
                const to = child.transitionTo

                return (
                    <line
                        key={`accentuation_${pattern.date}_${i}`}
                        x1={tickOf(child.beat) * stretchX}
                        y1={getScreenY(from * pattern.scale)}
                        x2={(tickOf(child.beat) + (nextBeat - child.beat) * beatTicks) * stretchX}
                        y2={getScreenY(to * pattern.scale)}
                        fill='red'
                        fillOpacity={0.5}
                        strokeWidth={1}
                        stroke='black'
                    />
                )
            })}

            {(hovered && pattern.loop) && (
                <g>
                    <rect
                        x={(pattern.date + patternTicks) * stretchX - 2}
                        y={getScreenY(1)}
                        width={40}
                        height={1.5 * stretchY}
                        fill="white"
                        fillOpacity={0.7}
                    />
                    <text
                        x={(pattern.date + patternTicks) * stretchX}
                        y={getScreenY(0)}
                        fontSize={10}
                        fill="black"
                    >
                        loop →
                    </text>
                </g>
            )}
        </g>
    )
}