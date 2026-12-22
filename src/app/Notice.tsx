import { useState } from 'react';
import { Alert, Snackbar } from '@mui/material';

/** What the snackbar says, and how gravely. */
export interface Message {
    text: string;
    severity: 'error' | 'info';
}

interface NoticeProps {
    /** The message raised, until it is closed; `undefined` hides the bar. */
    message: Message | undefined;
    onClose: () => void;
}

/** The message last raised, which closes itself after four seconds. */
export const Notice = ({ message, onClose }: NoticeProps) => {
    /** The message last raised, kept through the snackbar's exit so it fades out unchanged. */
    const [shown, setShown] = useState(message);
    if (message !== undefined && message !== shown) setShown(message);

    return (
        // Keyed on its text, so a new message gets its own timer.
        <Snackbar key={shown?.text} open={message !== undefined} autoHideDuration={4000} onClose={onClose}>
            <Alert
                onClose={onClose}
                severity={shown?.severity}
                variant="filled"
                // `pre-line` keeps a refused chain's problems one per line.
                sx={{ maxWidth: 560, whiteSpace: 'pre-line' }}
            >
                {shown?.text}
            </Alert>
        </Snackbar>
    );
};
