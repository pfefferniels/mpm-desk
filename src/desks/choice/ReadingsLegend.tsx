import { Box } from "@mui/material"
import type { ReactNode, Ref } from "react"
import { readingName } from "./readings"
import type { Plot } from "../PlotSwitch"

interface ReadingsLegendProps {
    /** The plot in front, whose marks the key is about. */
    plot: Plot
    /** Every reading, in the order the desk colours them. */
    readings: readonly string[]
    colorFor: (source: string) => string
}

/**
 * Which colour is which reading, over the plot in front, and its marks in a word each.
 *
 * Nothing more: what each choice prefers where is its mark over the plot (`ChoiceLane`), what the
 * chain took of each note is drawn on the note, solid or struck through, and the help of the desk
 * says the marks in full.
 */
export const ReadingsLegend = ({ plot, readings, colorFor }: ReadingsLegendProps) => (
    <Box
        data-legend
        sx={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: 2,
            rowGap: 0.25,
            px: 1,
            py: 0.5,
            fontSize: '0.8125rem',
            lineHeight: 1.5,
            bgcolor: 'rgba(255, 255, 255, 0.9)',
            border: '1px solid #e5e7eb',
            borderRadius: '4px',
        }}
    >
        {readings.map(source => (
            <Box key={source} data-reading={source} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap' }}>
                <Box sx={{ width: 10, height: 10, flexShrink: 0, borderRadius: '2px', bgcolor: colorFor(source) }} />
                <Box component='span' title={source} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {readingName(source, readings)}
                </Box>
            </Box>
        ))}
        <Box component='span' data-key sx={{ color: 'text.secondary', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
            {plot === 'velocity'
                ? <>edged in black: taken · {STRUCK}: set aside</>
                : <>grey: alike · braced: they differ · solid: taken · {STRUCK}: set aside</>}
        </Box>
    </Box>
)

/** The words for a mark set aside, struck through as the mark is — see `SET_ASIDE_OPACITY`. */
const STRUCK = <Box component='s'>struck through</Box>

/**
 * Where a plot sets its legend: over its top left, under the marks of the choices, clear of the
 * column beside it. Its clicks fall through to the plot, as it has nothing to click.
 */
export const PlotLegend = ({ ref, top, left, children }: { ref: Ref<HTMLDivElement>; top: number; left: number; children: ReactNode }) => (
    <Box
        ref={ref}
        sx={{
            position: 'absolute',
            top: top + 4,
            left: left + 8,
            maxWidth: `calc(100% - ${String(left + 16)}px)`,
            zIndex: 1,
            pointerEvents: 'none',
        }}
    >
        {children}
    </Box>
)
