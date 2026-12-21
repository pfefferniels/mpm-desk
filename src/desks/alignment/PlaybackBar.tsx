/** Which part of the performance the app bar's Play plays, and whether the piano is ready. */

import { IconButton, Slider, Stack, Typography } from "@mui/material";
import { SettingsBackupRestore } from "@mui/icons-material";
import { useSampleLoading } from "../../performance/piano";
import { clock, type Playback } from "./useRecordingPlayback";

interface PlaybackBarProps {
    playback: Playback;
    /** How wide the range slider is drawn */
    width?: string;
}

export const PlaybackBar = ({ playback, width = "14rem" }: PlaybackBarProps) => {
    const { durationMs, range, setRange, whole, status } = playback;
    const samples = useSampleLoading();
    // Only once the samples have failed: the piano fetches nothing until something asks for sound.
    const failed = status === "error";

    if (durationMs === 0) return null;

    return (
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Stack sx={{ width }}>
                <Slider
                    size="small"
                    min={0}
                    max={durationMs}
                    step={100}
                    value={range}
                    onChange={(_, value) => setRange(value as [number, number])}
                    valueLabelDisplay="auto"
                    valueLabelFormat={clock}
                    disableSwap
                    disabled={failed}
                />
                <Typography variant="caption" color="text.secondary" sx={{ mt: -0.5 }}>
                    {clock(range[0])} – {clock(range[1])}
                </Typography>
            </Stack>

            {!whole && (
                <IconButton
                    size="small"
                    onClick={() => setRange([0, durationMs])}
                    title="Whole performance"
                >
                    <SettingsBackupRestore fontSize="small" />
                </IconButton>
            )}

            {samples.failed && (
                <Typography variant="body2" color="error">
                    Piano samples could not be loaded
                </Typography>
            )}
        </Stack>
    );
};
