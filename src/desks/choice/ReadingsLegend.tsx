import { Box, IconButton, Tooltip } from "@mui/material"
import { PlayArrow, Stop } from "@mui/icons-material"
import type { ReactNode } from "react"
import { readingName } from "./readings"

interface ReadingsLegendProps {
    /** Every reading, in the order the desk colours them. */
    readings: readonly string[]
    colorFor: (source: string) => string
    /** The reading sounding, where one is; null while nothing does, or the base text does. */
    sounding: string | null
    /** Whether anything sounds, so a reading's button turns to it rather than starting afresh. */
    playing: boolean
    /** Plays the reading, turns to it from what sounds, or stops it where it is the one sounding. */
    onPlay: (source: string) => void
    /** What the button plays, in words: `the whole piece`, `bars 3–5`. */
    where: string
}

/**
 * Which colour is which reading, over the plot in front, and a button to hear each.
 *
 * A reading to a line, its button first: it plays the passage in that reading, or, while another
 * version plays, turns to this one at the same place, and stops it where it is the one sounding.
 * The base text as the choices take it is the bar's to play, as the one version that is not a
 * reading.
 *
 * Nothing more: what each choice prefers where is its mark over the plot (`ChoiceLane`), what the
 * chain took of each note is drawn on the note, solid or struck through, and the rest the plot
 * says by itself; the help of the desk has the marks in full.
 */
export const ReadingsLegend = ({ readings, colorFor, sounding, playing, onPlay, where }: ReadingsLegendProps) => (
    <Box
        data-legend
        role='group'
        aria-label='The readings'
        sx={{
            display: 'flex',
            flexDirection: 'column',
            py: 0.25,
            pl: 0.25,
            pr: 1.25,
            fontSize: '0.8125rem',
            bgcolor: 'rgba(255, 255, 255, 0.92)',
            border: '1px solid #e5e7eb',
            borderRadius: '4px',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.06)',
        }}
    >
        {readings.map(source => {
            const name = readingName(source, readings)
            const heard = sounding === source
            const tooltip = heard
                ? 'Stop'
                : playing
                  ? `Hear ${name} from here`
                  : `Play ${where}, as ${name} recorded it`
            return (
                <Box key={source} data-reading={source} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap' }}>
                    <Tooltip title={tooltip} placement='right' disableInteractive>
                        <IconButton
                            size='small'
                            aria-label={heard ? `Stop ${name}` : `Hear ${name}`}
                            aria-pressed={heard}
                            onClick={() => onPlay(source)}
                            // Off the focus, so that Space after a click plays rather than pressing
                            // the button again.
                            onMouseDown={event => event.preventDefault()}
                            sx={{ p: 0.25 }}
                        >
                            {heard ? <Stop sx={{ fontSize: 18 }} /> : <PlayArrow sx={{ fontSize: 18 }} />}
                        </IconButton>
                    </Tooltip>
                    <Box sx={{ width: 10, height: 10, flexShrink: 0, borderRadius: '2px', bgcolor: colorFor(source) }} />
                    <Box component='span' data-name title={source} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {name}
                    </Box>
                </Box>
            )
        })}
    </Box>
)

/**
 * Where a plot sets its legend: over its top left, under the marks of the choices, clear of the
 * column beside it. It stands over the plot rather than taking rows from it.
 */
export const PlotLegend = ({ top, left, children }: { top: number; left: number; children: ReactNode }) => (
    <Box sx={{ position: 'absolute', top: top + 6, left: left + 8, zIndex: 2 }}>
        {children}
    </Box>
)
