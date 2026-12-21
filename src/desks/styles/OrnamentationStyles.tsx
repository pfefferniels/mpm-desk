import { useMemo, useState } from "react";
import { ScopedTransformerViewProps } from "../TransformerViewProps";
import { StylizeOrnamentation } from "../../fitting/transformers/ornamentation/StylizeOrnamentation";
import { FrameDomain } from "../../fitting/instructions";
import { Stack, Box, Typography, Slider } from "@mui/material";
import { Plot } from "./Plot";
import { axisOver } from "./axis";
import { DeskToolbar } from "../../components/DeskToolbar";
import { ToolGroup } from "../../components/toolbar/ToolGroup";
import { ToolbarButton } from "../../components/toolbar/ToolbarButton";
import { DeleteOutline } from "@mui/icons-material";
import { useCallSelection } from "../../hooks/CallSelection";
import { useEditable } from "../../hooks/Editing";
import { isCallOf } from "../../fitting/calls";
import { SilentOrnaments } from "../SilentOrnaments";
import { GRACE_COLOUR } from "../arpeggiation/graceFigures";

interface ToleranceProps {
    label: string
    unit?: string
    value: number
    min: number
    max: number
    step: number
    /** Held where it is, at the tolerance a call already stylized with. */
    disabled?: boolean
    onChange: (value: number) => void
}

const Tolerance = ({ label, unit, value, min, max, step, disabled, onChange }: ToleranceProps) => (
    <Box>
        <Stack direction='row' justifyContent='space-between' alignItems='baseline'>
            <Typography variant='body2'>{label}</Typography>
            <Typography variant='body2' color='text.secondary'>
                {unit ? `${value} ${unit}` : value}
            </Typography>
        </Stack>
        <Slider
            size='small'
            value={value}
            onChange={(_, newValue) => onChange(newValue as number)}
            step={step}
            min={min}
            max={max}
            disabled={disabled}
        />
    </Box>
)

/** Where the sliders start, and what the viewer clusters at where the chain stylizes nothing. */
const DEFAULT_TOLERANCES = { tickTolerance: 10, intensityTolerance: 0.2, gradientTolerance: 0.2 }

/**
 * The unit the frames are in, as the axes and the frame tolerance state it, read off the
 * ornaments: the hinge puts every frame a tempo covers into ticks.
 */
const unitOf = (units: readonly FrameDomain[]): string =>
    units.length === 1 && units[0] === FrameDomain.Milliseconds
        ? 'ms'
        : units.length > 1 ? 'ticks or ms' : 'ticks'

/**
 * The fitted ornaments of a scope as the clustering places them, and the tolerances that decide
 * which share a definition.
 *
 * Drawn from the document the chain's `StylizeOrnamentation` call found, where there is one,
 * since the call clears the frames off the ornaments; at that call's tolerances. Without a call
 * the viewer clusters at the defaults. Silent ornaments are counted on the finished document.
 */
export const OrnamentationStyles = ({ mpm, found, addTransformer, part }: ScopedTransformerViewProps<StylizeOrnamentation>) => {
    const { calls, removeCall } = useCallSelection()
    const editable = useEditable()

    // [knowledge] Found by name alone: `StylizeOrnamentationOptions` has no `scope`, as one call
    // covers the whole document.
    const existingTransformer = calls.find(isCallOf('StylizeOrnamentation'))
    const [draftTick, setTickTolerance] = useState(DEFAULT_TOLERANCES.tickTolerance)
    const [draftIntensity, setIntensityTolerance] = useState(DEFAULT_TOLERANCES.intensityTolerance)
    const [draftGradient, setGradientTolerance] = useState(DEFAULT_TOLERANCES.gradientTolerance)
    const { tickTolerance, intensityTolerance, gradientTolerance } = existingTransformer
        ? { ...DEFAULT_TOLERANCES, ...existingTransformer.options }
        : editable
            ? { tickTolerance: draftTick, intensityTolerance: draftIntensity, gradientTolerance: draftGradient }
            : DEFAULT_TOLERANCES

    const transformOrnaments = () => {
        addTransformer(new StylizeOrnamentation({
            tickTolerance,
            intensityTolerance,
            gradientTolerance
        }))
    }

    // Memoised: a slider drag repaints this desk on every frame.
    const plotted = found ?? mpm
    const styles = useMemo(
        () => new StylizeOrnamentation({
            tickTolerance,
            intensityTolerance,
            gradientTolerance
        }).stylesOf(plotted, part),
        [plotted, part, tickTolerance, intensityTolerance, gradientTolerance]
    )
    const unit = unitOf(styles.units)

    return (
        <div>
            <DeskToolbar>
                <ToolGroup>
                    {editable && <>
                        <ToolbarButton
                            primary
                            label='Stylize Ornaments'
                            tooltip={existingTransformer ? 'Already stylized' : ''}
                            disabled={existingTransformer !== undefined}
                            onClick={transformOrnaments}
                        >
                            Stylize Ornaments
                        </ToolbarButton>
                        <ToolbarButton
                            icon={<DeleteOutline />}
                            label='Remove Style'
                            tooltip={existingTransformer ? '' : 'Not stylized'}
                            disabled={!existingTransformer}
                            onClick={() => { if (existingTransformer) removeCall(existingTransformer.id) }}
                        >
                            Remove Style
                        </ToolbarButton>
                    </>}
                    <SilentOrnaments mpm={mpm} scope={part} />
                </ToolGroup>
            </DeskToolbar>

            {/* The slider column has a width of its own: MUI sizes a slider to its container. */}
            <Stack direction='row' spacing={4} alignItems='flex-start' sx={{ p: 2 }}>
                <Box>
                    {/* A spread is a roll's or a grace figure's alike: both are clustered here. */}
                    {styles.points.length === 0
                        ? (
                            <Typography color='text.secondary' sx={{ width: 560, py: 4 }}>
                                No ornament in this scope
                            </Typography>
                        )
                        : (
                            <>
                                <Plot
                                    points={styles.points}
                                    x={axisOver(`frame.offset (${unit})`, styles.points, 0)}
                                    y={axisOver(`frameLength (${unit})`, styles.points, 1)}
                                    width={560}
                                    height={320}
                                    // Intensity, the third clustered dimension, as the radius,
                                    // bounded so a point does not swallow its neighbours.
                                    radiusOf={point => 3 + Math.min(point.value[2] ?? 1, 3) * 2}
                                    // The ring says which kind of ornament the point is.
                                    ringOf={point => styles.figures.has(point.index) ? GRACE_COLOUR : undefined}
                                />
                                <Typography variant='caption' color='text.secondary' sx={{ display: 'block', width: 560 }}>
                                    <Box component='span' sx={{ mr: 2 }}>Size: intensity</Box>
                                    <Box component='span' sx={{ color: GRACE_COLOUR, fontWeight: 600 }}>Ringed</Box>
                                    : grace figure
                                </Typography>
                            </>
                        )}
                </Box>

                <Stack spacing={3} sx={{ width: 240 }}>
                    {!editable && (
                        <Typography variant='body2' color='text.secondary'>
                            {existingTransformer
                                ? `Stylized: frame within ${tickTolerance} ${unit}, intensity within ${intensityTolerance}, gradient within ${gradientTolerance}`
                                : 'Not stylized: clustered at the default tolerances'}
                        </Typography>
                    )}
                    {editable && <>
                        <Tolerance
                            label='Frame'
                            unit={unit}
                            value={tickTolerance}
                            onChange={setTickTolerance}
                            disabled={existingTransformer !== undefined}
                            step={1}
                            min={1}
                            max={200}
                        />
                        <Tolerance
                            label='Intensity'
                            value={intensityTolerance}
                            onChange={setIntensityTolerance}
                            disabled={existingTransformer !== undefined}
                            step={0.05}
                            min={0}
                            max={2}
                        />
                        <Tolerance
                            label='Gradient'
                            value={gradientTolerance}
                            onChange={setGradientTolerance}
                            disabled={existingTransformer !== undefined}
                            step={0.05}
                            min={0}
                            max={2}
                        />
                        {existingTransformer && (
                            <Typography variant='body2' color='text.secondary'>
                                Remove Style to change the tolerances.
                            </Typography>
                        )}
                    </>}
                    <Typography variant='body2' color='text.secondary'>
                        {`${styles.points.length} ornaments → ${styles.definitions} definitions`}
                    </Typography>
                </Stack>
            </Stack>
        </div>
    )
}
