import { useState, type MouseEvent } from "react"
import { Box, Tooltip } from "@mui/material"
import { Close } from "@mui/icons-material"
import { useCallSelection } from "../../hooks/CallSelection"
import { useEditable } from "../../hooks/Editing"
import { BAR, FONT, HANDLE, INSET, PAD, ROW, listed, type LaidChoice } from "./choiceLane"

interface ChoiceLaneProps {
    marks: readonly LaidChoice[]
    /** How tall the lane is, from `layChoices`. */
    height: number
    /** How wide the plot is, for the lane to run its length. */
    width: number
    /** How far down the plot under the lane reaches, for the shade over what a mark covers. */
    depth: number
    colorFor: (source: string) => string
    nameFor: (source: string) => string
}

/**
 * The choices made, over the plot they were made on: a mark each, in the colour of the reading it
 * prefers, as wide as the stretch it covers.
 *
 * A `MakeChoice` writes no instruction, and what it took is drawn on the plot without saying by
 * which choice, so the marks are the handle on the calls. Clicking one selects its call, which
 * marks the notes it was made for, as clicking a curve does on the other desks; ⌘ or shift adds
 * it to the selection, and a second click lets it go. A selected mark carries ✕, to take the
 * choice back. Resting on one shades the stretch it covers. The viewer selects and nothing else.
 *
 * The velocity plot draws the choices of the velocity, the roll those of the timing and the
 * pedalling; one that takes all three is on both.
 */
export const ChoiceLane = ({ marks, height, width, depth, colorFor, nameFor }: ChoiceLaneProps) => {
    const editable = useEditable()
    const { activeCallIds, setActiveCallIds, toggleActiveCall, removeCall } = useCallSelection()
    const [hovered, setHovered] = useState<LaidChoice>()

    if (height === 0) return null

    const select = (call: string) => (event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) toggleActiveCall(call)
        else setActiveCallIds(activeCallIds.size === 1 && activeCallIds.has(call) ? new Set() : new Set([call]))
    }

    return (
        <Box
            data-choices
            sx={{
                position: 'absolute',
                top: 0,
                left: 0,
                width,
                height,
                zIndex: 1,
                borderBottom: '1px solid #e5e7eb',
                bgcolor: '#fafafa',
                fontSize: FONT,
            }}
        >
            {hovered && hovered.reach.kind !== 'nothing' && (
                <Box
                    data-shade
                    sx={{
                        position: 'absolute',
                        top: height,
                        left: hovered.left,
                        width: hovered.bar,
                        height: Math.max(0, depth - height),
                        bgcolor: `${colorFor(hovered.preference.source)}14`,
                        pointerEvents: 'none',
                    }}
                />
            )}

            {marks.length === 0 && (
                <Box
                    component='span'
                    sx={{
                        position: 'sticky',
                        left: 8,
                        display: 'inline-block',
                        lineHeight: `${String(height)}px`,
                        color: 'text.secondary',
                        whiteSpace: 'nowrap',
                    }}
                >
                    No choice yet. Make Choice takes a reading for the whole piece; click notes or a press first to take it for them alone.
                </Box>
            )}

            {marks.map(mark => {
                const { preference, reach, label, left, bar, inside, row } = mark
                const { call, source } = preference
                const selected = activeCallIds.has(call)
                const colour = colorFor(source)
                const said = `${nameFor(source)}, preferred for ${listed(preference.aspects)} over ${preference.scope}`

                return (
                    <Box
                        key={`${call}_${source}`}
                        data-call={call}
                        data-source={source}
                        data-row={row}
                        sx={{
                            position: 'absolute',
                            top: PAD + row * ROW,
                            left,
                            width: bar,
                            height: BAR,
                            zIndex: selected ? 2 : 1,
                        }}
                    >
                        <Tooltip
                            describeChild
                            placement='bottom-start'
                            disableInteractive
                            title={
                                <>
                                    <div>{said}</div>
                                    <div style={{ opacity: 0.8 }}>
                                        {reach.kind === 'nothing' ? 'It covers no note drawn here. ' : ''}
                                        {selected
                                            ? 'Selected: the notes it was made for are marked. Click to let go.'
                                            : 'Click to select it, and mark the notes it was made for.'}
                                    </div>
                                </>
                            }
                        >
                            <Box
                                component='button'
                                type='button'
                                aria-pressed={selected}
                                aria-label={said}
                                onClick={select(call)}
                                onMouseEnter={() => setHovered(mark)}
                                onMouseLeave={() => setHovered(undefined)}
                                sx={{
                                    position: 'absolute',
                                    inset: 0,
                                    boxSizing: 'border-box',
                                    m: 0,
                                    p: 0,
                                    border: `${selected ? 2 : 1}px ${reach.kind === 'nothing' ? 'dashed' : 'solid'} ${colour}`,
                                    borderRadius: '3px',
                                    bgcolor: `${colour}${selected ? '59' : '26'}`,
                                    cursor: 'pointer',
                                    '&:hover': { bgcolor: `${colour}${selected ? '73' : '40'}` },
                                }}
                            />
                        </Tooltip>

                        <Box
                            sx={{
                                position: 'absolute',
                                top: 0,
                                left: inside ? 0 : bar,
                                width: inside ? bar : undefined,
                                height: BAR,
                                pointerEvents: 'none',
                            }}
                        >
                            {/* Sticky, so the label of a mark wider than the window is in it. */}
                            <Box
                                sx={{
                                    position: 'sticky',
                                    left: 0,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    height: BAR,
                                    pl: `${String(INSET)}px`,
                                    whiteSpace: 'nowrap',
                                    color: '#1f2937',
                                    fontWeight: selected ? 600 : 400,
                                }}
                            >
                                <Box
                                    component='span'
                                    aria-hidden
                                    onClick={inside ? undefined : select(call)}
                                    sx={inside ? undefined : { pointerEvents: 'auto', cursor: 'pointer' }}
                                >
                                    {label}
                                </Box>
                                {selected && editable && (
                                    <Tooltip describeChild title='Take this choice back (Delete; undo brings it back)' disableInteractive>
                                        <Box
                                            component='button'
                                            type='button'
                                            aria-label={`Remove the choice of ${said}`}
                                            onClick={() => removeCall(call)}
                                            sx={{
                                                pointerEvents: 'auto',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                width: HANDLE,
                                                height: HANDLE,
                                                m: 0,
                                                p: 0,
                                                border: '1px solid #d1d5db',
                                                borderRadius: '3px',
                                                bgcolor: '#ffffff',
                                                color: '#374151',
                                                cursor: 'pointer',
                                                '&:hover': { bgcolor: '#f3f4f6' },
                                            }}
                                        >
                                            <Close sx={{ fontSize: FONT }} />
                                        </Box>
                                    </Tooltip>
                                )}
                            </Box>
                        </Box>
                    </Box>
                )
            })}
        </Box>
    )
}

/** The lane's name, in the column beside the plot, as `PedalLaneLabels` names the pedals. */
export const ChoiceLaneLabel = ({ height }: { height: number }) =>
    height === 0 ? null : (
        <text x={-6} y={height / 2} dy='.32em' textAnchor='end' fontSize='9' fill='#6b7280'>
            choices
        </text>
    )
