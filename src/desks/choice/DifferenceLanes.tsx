import { onsetSeconds } from "../noteTiming"
import { AGREE_MS, apart, type NoteDifference } from "./differences"
import type { ReadingsPlotProps } from "./plot"

/** How tall one lane is: the line where the readings agree runs through its middle. */
const LANE = 32

/** Between the lanes and the roll beneath them. */
const GUTTER = 10

/** How tall the lanes are together with the gutter under them, so the roll can begin below. */
export const DIFFERENCE_AREA = 2 * LANE + GUTTER

/** Where the readings of a note are set apart, so that three that differ alike are all seen. */
const SPACING = 3

/** Wide enough to click a stem on, which is drawn thinner than that. */
const REACH = 4

/** Roughly how wide a figure of a label is, at the size labels are drawn, to keep two apart. */
const FIGURE = 5

/**
 * The scale never reaches less than this, in milliseconds, so that where the readings are never
 * further apart than a few times {@link AGREE_MS}, they still stand short.
 */
const LEAST_FULL = 50

interface Lane {
    /** What the lane measures, and its name beside the plot. */
    aspect: 'onset' | 'length'
    /** The line a reading that agrees with the reference is on. */
    zero: number
    /** The reading earlier or shorter, and later or longer, in words. */
    less: string
    more: string
    verb: string
}

const LANES: readonly Lane[] = [
    { aspect: 'onset', zero: LANE / 2, less: 'earlier', more: 'later', verb: 'strikes' },
    { aspect: 'length', zero: LANE + LANE / 2, less: 'shorter', more: 'longer', verb: 'holds' },
]

/**
 * How high a difference stands, on a scale that keeps both a few milliseconds and a few hundred
 * in sight: logarithmic beyond {@link AGREE_MS}, which is where it begins.
 */
const heightOf = (ms: number, full: number): number => {
    // Short of the lane's edge by half a figure's height, so the figure beside the tallest is whole.
    const half = LANE / 2 - 5
    return Math.sign(ms) * half * Math.log1p(Math.abs(ms) / AGREE_MS) / Math.log1p(full / AGREE_MS)
}

/** Which lane is which, for the column beside the plot, as `PedalLaneLabels` names the pedals. */
export const DifferenceLaneLabels = () => (
    <>
        {LANES.map(lane => (
            <text
                key={`label_${lane.aspect}`}
                x={-6}
                y={lane.zero}
                dy='.32em'
                textAnchor='end'
                fontSize='9'
                fill='#6b7280'
            >
                {lane.aspect}
            </text>
        ))}
    </>
)

interface DifferenceLanesProps {
    /** By `xml:id`, how the readings of each score note differ — see `timingDifferences`. */
    differences: ReadonlyMap<string, NoteDifference>
    stretchX: number
    /** How wide the plot is, so the lines run to the end of the piece. */
    width: number
    colorFor: ReadingsPlotProps['colorFor']
    nameFor: ReadingsPlotProps['nameFor']
    /** Scopes the choice to the note a stem stands for. Absent in the viewer. */
    onClick?: ReadingsPlotProps['onNote']
}

/**
 * How far each reading strikes and holds a note from the reference, over the roll.
 *
 * The roll cannot say it: at the zoom it opens at, a second is twenty pixels, and two takes that
 * strike a note 17 ms apart draw their bars a third of a pixel apart. Here a difference stands on
 * a scale of its own, at the note's onset, in the colour of the reading that differs: above the
 * line where it strikes later or holds longer than the reference, below where it strikes earlier
 * or holds shorter. Where the readings agree to within {@link AGREE_MS} nothing stands, so the
 * lanes are two flat lines broken only where there is something to choose between.
 *
 * The reference is the reading the timing of the note was taken from, or else the first, as the
 * roll's tooltips have it. A reading that leaves the note out is a ring on the onset line.
 */
export const DifferenceLanes = ({ differences, stretchX, width, colorFor, nameFor, onClick }: DifferenceLanesProps) => {
    const differing = [...differences].filter(([, difference]) => difference.differs)
    const full = Math.max(
        LEAST_FULL,
        ...differing.flatMap(([, difference]) =>
            difference.departures.flatMap(departure => [Math.abs(departure.onset), Math.abs(departure.length)])),
    )

    // Every stem, placed, so the figures beside them can be kept from running into each other.
    const stems = differing.flatMap(([id, difference]) => {
        const x = onsetSeconds(difference.reference) * stretchX
        const count = difference.departures.length + difference.silent.length
        return difference.departures.flatMap((departure, i) => LANES.flatMap(lane => {
            const ms = departure[lane.aspect]
            return apart(ms)
                ? [{ id, lane, source: departure.source, ms, x: x + (i - (count - 1) / 2) * SPACING, tip: lane.zero - heightOf(ms, full) }]
                : []
        }))
    })

    // A figure where there is room for it, lane by lane from the left: where differences crowd,
    // as where one reading drifts from another, the stems still say it and the tooltip says how far.
    const labelled = new Set<(typeof stems)[number]>()
    for (const lane of LANES) {
        let clear = -Infinity
        for (const stem of stems.filter(stem => stem.lane === lane).toSorted((a, b) => a.x - b.x)) {
            if (stem.x < clear) continue
            labelled.add(stem)
            clear = stem.x + 4 + (signedFigure(stem.ms).length + 1) * FIGURE
        }
    }

    return (
        <g data-lanes='differences'>
            {LANES.map(lane => (
                <line
                    key={`zero_${lane.aspect}`}
                    x1={0}
                    x2={width}
                    y1={lane.zero}
                    y2={lane.zero}
                    stroke='#d1d5db'
                    strokeWidth={1}
                />
            ))}

            {differing.map(([id, difference]) => {
                const x = onsetSeconds(difference.reference) * stretchX
                const reference = nameFor(difference.reference.source ?? '')
                const count = difference.departures.length + difference.silent.length
                const at = (i: number) => x + (i - (count - 1) / 2) * SPACING
                const said = [
                    ...difference.departures.flatMap(departure => LANES.flatMap(lane => {
                        const ms = departure[lane.aspect]
                        return apart(ms)
                            ? [`${nameFor(departure.source)} ${lane.verb} it ${String(Math.round(Math.abs(ms)))} ms ${ms > 0 ? lane.more : lane.less} than ${reference}`]
                            : []
                    })),
                    ...difference.silent.map(source => `${nameFor(source)} does not play it`),
                ]

                return (
                    <g
                        key={`difference_${id}`}
                        data-note={id}
                        style={onClick ? { cursor: 'pointer' } : undefined}
                        onClick={onClick && (e => onClick(e, [id], difference.reference.date))}
                    >
                        <title>{said.join('\n')}</title>
                        <rect
                            x={Math.min(at(0), at(count - 1)) - REACH}
                            y={0}
                            width={Math.abs(at(count - 1) - at(0)) + 2 * REACH}
                            height={2 * LANE}
                            fill='transparent'
                        />
                        {stems.filter(stem => stem.id === id).map(stem => (
                            <g key={`${stem.lane.aspect}_${stem.source}`} data-departure={stem.source} data-aspect={stem.lane.aspect}>
                                <line x1={stem.x} x2={stem.x} y1={stem.lane.zero} y2={stem.tip} stroke={colorFor(stem.source)} strokeWidth={2} />
                                <circle cx={stem.x} cy={stem.tip} r={2.2} fill={colorFor(stem.source)} />
                            </g>
                        ))}
                        {difference.silent.map((source, i) => (
                            <circle
                                key={`silent_${source}`}
                                data-silent={source}
                                cx={at(difference.departures.length + i)}
                                cy={LANES[0]?.zero}
                                r={2.5}
                                fill='white'
                                stroke={colorFor(source)}
                                strokeWidth={1.5}
                            />
                        ))}
                    </g>
                )
            })}

            {[...labelled].map(stem => (
                <text
                    key={`figure_${stem.id}_${stem.lane.aspect}_${stem.source}`}
                    x={stem.x + 4}
                    y={stem.tip}
                    dy='.32em'
                    fontSize='8'
                    fill='#374151'
                    pointerEvents='none'
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                    {signedFigure(stem.ms)}
                </text>
            ))}
        </g>
    )
}

/** `+117`, `−128`: a difference in whole milliseconds, with its sign. */
const signedFigure = (ms: number): string => `${ms > 0 ? '+' : '−'}${String(Math.round(Math.abs(ms)))}`
