import React, { useRef } from 'react';
import { Alert, Button, Divider, Stack, Typography } from '@mui/material';
import { FolderOpen, NoteAdd } from '@mui/icons-material';

interface StartScreenProps {
    /** What was picked, as picked: which files open together is the editor's to decide. */
    onOpen: (files: File[]) => void;
    /** Why the last pick did not open. Said here, since the editor's snackbar is not on this screen. */
    problem?: string;
    onDismiss: () => void;
}

/**
 * The two ways in, and what happens after the second.
 *
 * A project is a score and what was played of it, but the recordings are not chosen here: a
 * recording of nothing is nothing, and until a score is open there is nothing to say a MIDI file
 * is a performance *of*. So an unaligned score opens on the alignment desk, and the takes are
 * added there, against the score they belong to.
 *
 * An existing project is its zip, or the score and the work JSON it was saved as, picked
 * together.
 */
export const StartScreen: React.FC<StartScreenProps> = ({ onOpen, problem, onDismiss }) => {
    const projectInputRef = useRef<HTMLInputElement>(null);
    const meiInputRef = useRef<HTMLInputElement>(null);

    /** Copied out before the value is emptied, which empties the list with it. */
    const picked = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = '';
        if (files.length > 0) onOpen(files);
    };

    return (
        <Stack
            alignItems="center"
            justifyContent="center"
            spacing={2}
            sx={{ height: '100vh', bgcolor: 'background.default' }}
        >
            <Stack direction="row" alignItems="center" sx={{ height: 100 }}>
                <Stack alignItems="center">
                    <Button
                        size="large"
                        startIcon={<FolderOpen />}
                        onClick={() => projectInputRef.current?.click()}
                    >
                        Open existing project
                    </Button>
                    <Typography variant="caption" color="text.secondary">
                        a .zip, or an .mei with its work .json
                    </Typography>
                </Stack>

                <Divider orientation="vertical" flexItem sx={{ mx: 3 }}>
                    or
                </Divider>

                <Button
                    size="large"
                    startIcon={<NoteAdd />}
                    onClick={() => meiInputRef.current?.click()}
                >
                    New project
                </Button>
            </Stack>

            {problem && (
                <Alert severity="error" onClose={onDismiss} sx={{ maxWidth: 560 }}>
                    {problem}
                </Alert>
            )}

            <input
                ref={projectInputRef}
                type="file"
                accept=".zip,.mei,.xml,.json,application/xml,application/json"
                multiple
                style={{ display: 'none' }}
                onChange={picked}
            />
            <input
                ref={meiInputRef}
                type="file"
                accept="application/xml,.mei"
                style={{ display: 'none' }}
                onChange={picked}
            />
        </Stack>
    );
};
