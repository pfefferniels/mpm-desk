import { useState } from "react"
import {
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    MenuItem,
    Select,
    Stack,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material"
import type { AlignedPedal } from "../../fitting/alignment"
import type { ChoiceAspect } from "../../fitting/transformers/choice/MakeChoice"
import type { Plot } from "../PlotSwitch"

type PedalType = AlignedPedal['type']

/** What the dialog was asked for. */
export interface Chosen {
    prefer: string
    aspect: ChoiceAspect
    /** The pedals a choice of the pedalling decides; every pedal the readings use otherwise. */
    pedals: PedalType[]
}

interface ChoiceDialogProps {
    /** The plot in front: what a choice made from it takes. */
    plot: Plot
    /** Where the choice is: `3 notes`, `ticks 720–1440`, `the whole piece`. */
    about: string
    /** Whether it covers the whole piece, where a choice of the timing takes the pedalling too. */
    whole: boolean
    /** Of the timing roll, what the click that scoped it was on: a note's timing, or a press. */
    take: 'timing' | 'pedalling'
    /** The pedals the scope names, to start the dialog on. */
    pedals: readonly PedalType[]
    /** The pedals the readings use, which are what a choice of the pedalling can decide. */
    lanes: readonly PedalType[]
    sources: readonly string[]
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    onClose: () => void
    onChoose: (chosen: Chosen) => void
}

/**
 * Which reading to take, and on the timing roll, whether its timing or its pedalling.
 *
 * The plot in front says what is taken: the velocity plot makes a choice of the velocity, the roll
 * a choice of the timing or of the pedalling. The roll asks which, starting from what was clicked,
 * a note or a press, since the stretch a note scopes can as well be the stretch whose una corda is
 * wanted. Mounted afresh for each choice, so it opens on the scope rather than on the last one.
 */
export const ChoiceDialog = ({
    plot,
    about,
    whole,
    take: initialTake,
    pedals: initialPedals,
    lanes,
    sources,
    colorFor,
    nameFor,
    onClose,
    onChoose,
}: ChoiceDialogProps) => {
    const [prefer, setPrefer] = useState('')
    const [take, setTake] = useState(initialTake)
    const [pedals, setPedals] = useState<PedalType[]>(
        lanes.filter(lane => initialPedals.length === 0 || initialPedals.includes(lane)),
    )
    const aspect: ChoiceAspect = plot === 'velocity' ? 'velocity' : take
    const ready = prefer !== '' && (aspect !== 'pedalling' || pedals.length > 0)

    const note =
        aspect === 'velocity'
            ? 'Every reading of the notes stays until a choice of the timing takes one, which then plays at this velocity.'
            : aspect === 'timing'
              ? whole
                  ? 'Takes the pedalling of the reading too, wherever no choice of the pedalling has taken it.'
                  : 'Keeps the reading’s notes and drops the others. The pedalling is left to its own choice.'
              : 'Takes the reading’s presses over the stretch, and drops another reading’s there.'

    return (
        <Dialog open onClose={onClose}>
            <DialogTitle>Make Choice</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 1, minWidth: 360 }}>
                    {plot === 'timing' && (
                        <ToggleButtonGroup
                            value={take}
                            exclusive
                            size='small'
                            onChange={(_, next: 'timing' | 'pedalling' | null) => {
                                if (next) setTake(next)
                            }}
                        >
                            <ToggleButton value='timing'>Timing</ToggleButton>
                            <ToggleButton value='pedalling' disabled={lanes.length === 0}>Pedalling</ToggleButton>
                        </ToggleButtonGroup>
                    )}

                    <Box>{`For ${about}, take the ${aspect} from:`}</Box>
                    <FormControl fullWidth>
                        <Select
                            value={prefer}
                            displayEmpty
                            inputProps={{ 'aria-label': 'Reading' }}
                            onChange={(e) => setPrefer(e.target.value)}
                        >
                            <MenuItem value='' disabled>Choose a reading</MenuItem>
                            {sources.map(source => (
                                <MenuItem key={`select_${source}`} value={source} title={source}>
                                    <Box component='span' sx={{ width: 12, height: 12, mr: 1, flexShrink: 0, borderRadius: '2px', bgcolor: colorFor(source) }} />
                                    {nameFor(source)}
                                </MenuItem>
                            ))}
                        </Select>
                    </FormControl>

                    {aspect === 'pedalling' && lanes.length > 1 && (
                        <Box>
                            {lanes.map(lane => (
                                <FormControlLabel
                                    key={lane}
                                    label={`${lane} pedal`}
                                    control={
                                        <Checkbox
                                            size='small'
                                            checked={pedals.includes(lane)}
                                            onChange={(e) =>
                                                setPedals(e.target.checked
                                                    ? lanes.filter(other => other === lane || pedals.includes(other))
                                                    : pedals.filter(other => other !== lane))}
                                        />
                                    }
                                />
                            ))}
                        </Box>
                    )}

                    <Typography variant='caption' color='text.secondary'>{note}</Typography>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button
                    variant='contained'
                    color='primary'
                    disabled={!ready}
                    onClick={() => onChoose({ prefer, aspect, pedals })}
                >
                    Make Choice
                </Button>
            </DialogActions>
        </Dialog>
    )
}
