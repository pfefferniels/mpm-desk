import { UnitWithDef } from "./ArticulationDesk"
import type { ArticulationProperty } from "../../fitting/transformers/articulation/index"
import { useState } from "react"
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    TextField,
    Button,
    Checkbox,
    FormGroup,
    FormControlLabel,
    FormHelperText,
} from "@mui/material"

const properties: readonly ArticulationProperty[] = [
    'relativeDuration',
    'relativeVelocity',
    'absoluteDuration',
    'absoluteDurationChange',
]

/**
 * The aspects measured against the recorded duration on the tick grid, which only a `<tempo>`
 * provides. Without one they yield an `<articulationDef>` stating nothing (issue #39).
 */
const tickBorne: readonly ArticulationProperty[] = [
    'relativeDuration',
    'absoluteDuration',
    'absoluteDurationChange',
]

interface UnitDialogProps {
    unit: UnitWithDef
    /** Whether any note of the unit has a recorded duration on the tick grid. */
    durationMeasured: boolean
    open: boolean
    onClose: () => void
    onDone: (unit: UnitWithDef) => void
}

export const UnitDialog = ({ unit, durationMeasured, open, onClose, onDone }: UnitDialogProps) => {
    // Seeded once, at mount: the caller keys this dialog by the unit.
    const [aspects, setAspects] = useState<Set<ArticulationProperty>>(unit.aspects)
    const [name, setName] = useState(unit.name)

    const handleCheckboxChange = (property: ArticulationProperty) => (e: React.ChangeEvent<HTMLInputElement>) => {
        const newAspects = new Set(aspects)
        if (e.target.checked) {
            newAspects.add(property)
        } else {
            newAspects.delete(property)
        }
        setAspects(newAspects)
    }

    const handleDone = () => {
        onDone({ ...unit, name, aspects })
    }

    return (
        <Dialog open={open} onClose={onClose}>
            <DialogTitle>Edit Unit</DialogTitle>
            <DialogContent>
                <TextField
                    autoFocus
                    margin="dense"
                    label="Name"
                    fullWidth
                    variant="standard"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
                <FormGroup>
                    {properties.map((property) => (
                        <FormControlLabel
                            key={property}
                            disabled={!durationMeasured && tickBorne.includes(property)}
                            control={
                                <Checkbox
                                    checked={aspects.has(property)}
                                    onChange={handleCheckboxChange(property)}
                                />
                            }
                            label={property}
                        />
                    ))}
                </FormGroup>
                {!durationMeasured && (
                    <FormHelperText>
                        Without a tempo, only relativeVelocity. Draw one on the tempo desk first.
                    </FormHelperText>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button onClick={handleDone}>Done</Button>
            </DialogActions>
        </Dialog>
    )
}
