import { Repeat } from '@mui/icons-material';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import { ToolbarToggle } from '../../components/toolbar/ToolbarButton';
import type { ComparePlayback } from './useComparePlayback';

/**
 * The desk's own part of hearing comparatively, which the transport has no place for: the loop.
 * What plays, and in which version, is the app bar's; see `useHearOptions`.
 */
export const HearTools = ({ playback }: { playback: ComparePlayback }) => (
    <ToolGroup label="Hear">
        <ToolbarToggle
            selected={playback.looping}
            icon={<Repeat fontSize="small" />}
            label="Loop"
            tooltip="Play the passage again and again, to switch between the versions while it repeats"
            onChange={playback.setLooping}
        />
    </ToolGroup>
);
