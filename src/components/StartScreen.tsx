import React, { useRef } from 'react';
import { Alert, Button, Divider, Stack, Typography } from '@mui/material';
import { FolderOpen, NoteAdd } from '@mui/icons-material';

interface StartScreenProps {
    /** The files as picked; which open together is the editor's to decide. */
    onOpen: (files: File[]) => void;
    /** Why the last pick did not open. */
    problem?: string;
    onDismiss: () => void;
}

/**
 * The two ways in: open an existing project (its zip, or the score with its work JSON), or start
 * a new one from a score. Recordings are added later, on the alignment desk.
 */
export const StartScreen: React.FC<StartScreenProps> = ({ onOpen, problem, onDismiss }) => {
    const projectInputRef = useRef<HTMLInputElement>(null);
    const meiInputRef = useRef<HTMLInputElement>(null);

    // [knowledge] Copy the files out before emptying the value, which empties the list too.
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
                        .zip, or .mei with its .json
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
