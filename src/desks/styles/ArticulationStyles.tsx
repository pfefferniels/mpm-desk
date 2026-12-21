import { Slider, Stack, Typography } from "@mui/material"
import { DeleteOutline } from "@mui/icons-material"
import { useMemo, useState } from "react"
import { StylizeArticulation } from "../../fitting/transformers/articulation/StylizeArticulation"
import { getInstructions, scopesOf } from "../../fitting/instructions/index"
import type { IPoint } from "../../fitting/dbscan"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { ScopedTransformerViewProps } from "../TransformerViewProps"
import { useCallSelection } from "../../hooks/CallSelection"
import { useEditable } from "../../hooks/Editing"
import { isCallOf } from "../../fitting/calls"
import { Plot } from "./Plot"
import type { Axis } from "./axis"

/**
 * The points the clustering could place. `clustersOf` keeps a slot for every articulation, so
 * its length counts articulations, not placed points.
 */
const placeable = (points: readonly IPoint[]) => points.filter(point => point.value.length > 0)

/** For the placement questions, which depend on no tolerance; it carries the defaults. */
const placement = new StylizeArticulation()

/** Where the sliders start, and what the viewer clusters at where the chain stylizes nothing. */
const DEFAULT_TOLERANCES = { volumeTolerance: 0.05, relativeDurationTolerance: 0.15 }

/**
 * `axis`, widened to take in every value drawn on it. Both axes are ratios against the notated
 * value, so the range is fixed and only widened where a value would fall off it.
 */
const spanning = (axis: Axis, values: readonly number[]): Axis => {
    const min = Math.min(axis.min, ...values)
    const max = Math.max(axis.max, ...values)
    const padding = (max - min) * 0.04
    return {
        label: axis.label,
        min: min < axis.min ? min - padding : min,
        max: max > axis.max ? max + padding : max,
    }
}

/**
 * The articulations of a scope where they render, and the tolerances that decide which share a
 * def.
 *
 * Each articulation is drawn at the two ratios it renders with, an unstated ratio being 1; one
 * with an absolute duration in force is counted under the plot instead. Drawn from the document
 * the chain's `StylizeArticulation` call found, where there is one, at that call's tolerances.
 * Without a call the viewer clusters at the defaults.
 */
export const ArticulationStyles = ({ mpm, found, addTransformer, part }: ScopedTransformerViewProps<StylizeArticulation>) => {
    const editable = useEditable()
    const { calls, removeCall } = useCallSelection()
    const written = calls.find(isCallOf('StylizeArticulation'))

    const [draftVolume, setVolumeTolerance] = useState(DEFAULT_TOLERANCES.volumeTolerance)
    const [draftDuration, setRelativeDurationTolerance] = useState(DEFAULT_TOLERANCES.relativeDurationTolerance)
    const shown = written
        ? { ...DEFAULT_TOLERANCES, ...written.options }
        : editable
            ? { volumeTolerance: draftVolume, relativeDurationTolerance: draftDuration }
            : DEFAULT_TOLERANCES
    const { volumeTolerance, relativeDurationTolerance } = shown

    const transformArticulations = () => {
        addTransformer(new StylizeArticulation({
            volumeTolerance,
            relativeDurationTolerance
        }))
    }

    const plotted = found ?? mpm
    const articulations = useMemo(() => getInstructions(plotted, 'articulation', part), [plotted, part])

    // Memoised: a slider drag repaints this desk on every frame.
    const clusters = useMemo(
        () => new StylizeArticulation({
            relativeDurationTolerance,
            volumeTolerance
        }).clustersOf(articulations, plotted),
        [articulations, plotted, relativeDurationTolerance, volumeTolerance]
    )

    // The clustering's labels at the renderer's positions, slot for slot. One with no position
    // keeps `[]`, which `Plot` skips.
    const positions = useMemo(() => placement.positionsOf(articulations, plotted), [articulations, plotted])
    const points = clusters.map((point, index) => ({ ...point, value: [...(positions[index] ?? [])] }))
    const drawn = points.filter(point => point.value.length > 0)
    const absolute = points.length - drawn.length

    // [knowledge] Over the whole document, not `part`: `transform` restyles every scope it finds.
    const canStylize = useMemo(
        () => scopesOf(mpm).some(scope =>
            placeable(placement.clustersOf(getInstructions(mpm, 'articulation', scope), mpm)).length > 0),
        [mpm]
    )

    // An absolute duration replaces the notated one rather than scaling it, so it is no ratio.
    const emptyNote = articulations.length > 0
        ? 'Every articulation here has an absolute duration'
        : 'No articulation in this scope'

    return (
        <div>
            {editable && <DeskToolbar>
                <ToolGroup>
                    <ToolbarButton
                        primary
                        label='Stylize Articulations'
                        tooltip={written
                            ? 'Already stylized'
                            : canStylize
                                ? ''
                                : 'No articulations to stylize'}
                        disabled={written !== undefined || !canStylize}
                        onClick={transformArticulations}
                    >
                        Stylize Articulations
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<DeleteOutline />}
                        label='Remove Style'
                        tooltip={written ? '' : 'Not stylized'}
                        disabled={!written}
                        onClick={() => { if (written) removeCall(written.id) }}
                    >
                        Remove Style
                    </ToolbarButton>
                </ToolGroup>
            </DeskToolbar>}

            {!editable && (
                <Typography variant='body2' color='text.secondary' sx={{ width: 600, py: 1 }}>
                    {written
                        ? `Stylized: volume within ${volumeTolerance}, duration within ${relativeDurationTolerance}`
                        : 'Not stylized: clustered at the default tolerances'}
                </Typography>
            )}

            {editable && <Stack direction='row' spacing={1}>
                <Typography gutterBottom>
                    Volume Tolerance
                </Typography>
                <Slider
                    value={volumeTolerance}
                    onChange={(_, newValue) => setVolumeTolerance(newValue as number)}
                    disabled={written !== undefined}
                    step={0.01}
                    min={0}
                    max={1}
                    valueLabelDisplay="auto"
                />

                <Typography gutterBottom>
                    Duration Tolerance
                </Typography>
                <Slider
                    value={relativeDurationTolerance}
                    onChange={(_, newValue) => setRelativeDurationTolerance(newValue as number)}
                    disabled={written !== undefined}
                    step={0.01}
                    min={0}
                    max={1}
                    valueLabelDisplay="auto"
                />
            </Stack>}
            {editable && written && (
                <Typography variant='body2' color='text.secondary' sx={{ width: 600 }}>
                    Remove Style to change the tolerances.
                </Typography>
            )}

            {drawn.length === 0
                ? (
                    <Typography data-empty color='text.secondary' sx={{ width: 600, py: 4 }}>
                        {emptyNote}
                    </Typography>
                )
                : (
                    <>
                        <Plot
                            points={points}
                            x={spanning({ label: 'Relative Duration', min: 0, max: 2.5 }, drawn.map(point => point.value[0] ?? 1))}
                            y={spanning({ label: 'Relative Volume', min: 0.5, max: 1.5 }, drawn.map(point => point.value[1] ?? 1))}
                            width={600}
                            height={400}
                        />
                        {absolute > 0 && (
                            <Typography variant='caption' color='text.secondary' sx={{ display: 'block', width: 600 }}>
                                {`Not drawn: ${absolute} with an absolute duration`}
                            </Typography>
                        )}
                    </>
                )}
        </div>
    )
}
