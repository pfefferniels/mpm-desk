/**
 * What the wait for the piano's samples looks like: a progress ring for a transport button, and a
 * notice for a play refused while the samples load.
 */

import { useState } from 'react';
import { Box, CircularProgress, Paper, Snackbar, Typography } from '@mui/material';
import { ErrorOutline } from '@mui/icons-material';
import { useRefusedPlays, useSampleLoading } from '../performance/piano';

/**
 * How far the samples have got, as a ring the size of an icon; indeterminate until the first
 * samples arrive.
 */
export const SampleProgress = ({ size = 20 }: { size?: number }) => {
    const { percent } = useSampleLoading();

    // [knowledge] Draw a full ring behind: MUI's determinate variant draws only the arc.
    return (
        <Box sx={{ position: 'relative', display: 'inline-flex', width: size, height: size }}>
            <CircularProgress
                variant='determinate'
                value={100}
                size={size}
                thickness={5}
                sx={{ color: 'grey.200', position: 'absolute' }}
            />
            <CircularProgress
                variant={percent === 0 ? 'indeterminate' : 'determinate'}
                value={percent}
                size={size}
                thickness={5}
                aria-label={`Loading piano samples, ${String(percent)}%`}
            />
        </Box>
    );
};

/**
 * The notice a play gets when the samples are not there: open while a refusal is newer than the
 * last dismissal and the piano is still loading or has failed. Mount once per tree.
 */
export const SampleLoadingNotice = () => {
    const loading = useSampleLoading();
    const refusals = useRefusedPlays();
    const [dismissed, setDismissed] = useState(0);

    const open = refusals > dismissed && (loading.loading || loading.failed);

    return (
        <Snackbar
            open={open}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            onClose={() => setDismissed(refusals)}
            autoHideDuration={loading.failed ? 6000 : null}
        >
            <Paper
                elevation={6}
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    px: 2,
                    py: 1.25,
                    borderRadius: 2,
                    border: '1px solid',
                    borderColor: 'divider',
                }}
            >
                {loading.failed ? (
                    <ErrorOutline color='error' fontSize='small' />
                ) : (
                    <SampleProgress />
                )}
                <Typography variant='body2'>
                    {loading.failed
                        ? 'Piano samples could not be loaded'
                        : `Loading piano samples (${String(loading.loaded)} of ${String(loading.total)})`}
                </Typography>
            </Paper>
        </Snackbar>
    );
};
