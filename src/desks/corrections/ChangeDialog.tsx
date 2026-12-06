import { useState } from 'react';
import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    TextField,
    Typography,
} from '@mui/material';
import type { ModifyOptions } from '../../fitting/transformers/modification/Modify';

type Aspect = ModifyOptions['aspect'];

const UNIT: Record<Aspect, string> = { velocity: 'velocity steps', onset: 'ms', duration: 'ms' };

interface ChangeDialogProps {
    /** What the shift is about, in words: "3 notes", "ticks 1440–2880". */
    about: string;
    aspect: Aspect;
    /** The amount it adds now. */
    change: number;
    onClose: () => void;
    onApply: (change: number) => void;
}

/**
 * The amount of a shift the document holds, typed in again.
 *
 * The drag that made it said how far by where the pointer stopped, which is the right way to find
 * an amount and the wrong way to correct one by a step: a second drag adds a second shift beside
 * the first instead. Here the call itself says something else, where it stands.
 *
 * A shift of nothing is no correction, and is refused rather than kept: the list beside the plot
 * removes one.
 *
 * Mounted only while open, so it starts afresh each time.
 */
export const ChangeDialog = ({ about, aspect, change, onClose, onApply }: ChangeDialogProps) => {
    const [typed, setTyped] = useState(String(change));

    const value = typed.trim() === '' ? NaN : Number(typed);
    const problem = !Number.isFinite(value)
        ? 'A number, positive to raise or delay, negative to lower or bring forward.'
        : value === 0
          ? 'A shift of nothing: remove the correction instead.'
          : value === change
            ? 'This is the amount it adds already.'
            : undefined;

    return (
        <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
            <DialogTitle>Edit the shift of {about}</DialogTitle>
            <DialogContent>
                <DialogContentText variant="body2" sx={{ mb: 2 }}>
                    How much the {aspect} of {about} moves from what the roll recorded.
                </DialogContentText>
                <TextField
                    label={`Change (${UNIT[aspect]})`}
                    type="number"
                    size="small"
                    autoFocus
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                />
                {problem && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        {problem}
                    </Typography>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button variant="contained" disabled={problem !== undefined} onClick={() => onApply(value)}>
                    Apply
                </Button>
            </DialogActions>
        </Dialog>
    );
};
