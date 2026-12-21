import { useState } from 'react';
import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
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
 * The amount of a shift the document holds, typed in again; a shift of nothing is refused.
 * Mount it only while open: it reads its props into state once.
 */
export const ChangeDialog = ({ about, aspect, change, onClose, onApply }: ChangeDialogProps) => {
    const [typed, setTyped] = useState(String(change));

    const value = typed.trim() === '' ? NaN : Number(typed);
    const problem = !Number.isFinite(value) ? 'Not a number' : value === 0 ? 'Zero: remove the correction instead' : undefined;

    return (
        <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
            <DialogTitle>Shift the {aspect} of {about}</DialogTitle>
            <DialogContent>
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
                <Button variant="contained" disabled={problem !== undefined || value === change} onClick={() => onApply(value)}>
                    Apply
                </Button>
            </DialogActions>
        </Dialog>
    );
};
