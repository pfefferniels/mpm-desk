import { Box, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import { PlayArrow, Repeat, Stop } from '@mui/icons-material';
import { useHotkeys } from 'react-hotkeys-hook';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import { ToolbarButton, ToolbarToggle } from '../../components/toolbar/ToolbarButton';
import { ToolStatus } from '../../components/toolbar/ToolStatus';
import { SampleProgress } from '../../components/SampleLoading';
import { sampleLoadingHint, useSampleLoading } from '../../performance/piano';
import type { ComparePlayback } from './useComparePlayback';
import { passageWords, type Passage, type Version } from './versions';

/** What takes Space for itself when it has the focus, so that Space there does not play. */
const TAKES_SPACE =
    'button, summary, [role="button"], [role="combobox"], [role="listbox"], [role="slider"], [contenteditable="true"]';

/** The keys that choose a version, by its place among the buttons. */
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

interface HearToolsProps {
    playback: ComparePlayback;
    versions: readonly Version[];
    /** The passage selected, which plays at the next press of play. */
    passage: Passage | null;
    /**
     * The one version the bar plays, by its key, where the desk offers the others elsewhere: the
     * bar then has no buttons for them, and its play button plays this one, or turns to it from
     * another that sounds. The keys still choose any of them.
     */
    only?: string;
}

/**
 * The toolbar's controls for listening comparatively: play the passage, the version it is heard
 * in, and the loop. Or, where the desk offers the versions beside what it draws, the one version
 * the bar plays (`only`), and the loop.
 *
 * A version is chosen with its button or its number on the keyboard, and while the passage plays
 * a change of version is heard at once, at the same place in the score. Space plays and stops the
 * passage on this desk rather than the document's MPM, as on the describe desk.
 */
export const HearTools = ({ playback, versions, passage, only }: HearToolsProps) => {
    const samples = useSampleLoading();
    const { playing, pending, heard, looping, playingPassage, toggle, hear, setLooping } = playback;
    const sounding = playing || pending;
    const alone = only === undefined ? undefined : versions.find((version) => version.key === only);
    const audible = alone ? !alone.unavailable : versions.some((version) => !version.unavailable);
    const named = alone ?? versions.find((version) => version.key === heard);
    // Of the one version, whether it is another that sounds, which the button turns to it; where
    // the one cannot be heard, the button stops the other instead.
    const elsewhere = alone !== undefined && audible && sounding && heard !== alone.key;

    /** Plays, or stops; of the one version, plays it, or turns to it from another. */
    const press = () => {
        if (!alone || (sounding && !elsewhere)) {
            toggle();
            return;
        }
        hear(alone.key);
        if (!sounding) toggle();
    };

    // Space is the editor's key for playing the document's MPM. While this desk is open it plays
    // the passage instead, so it is taken before the editor's own binding hears it: both are bound
    // on the document, and that one is not to start as well.
    useHotkeys(
        'space',
        (event) => {
            event.stopPropagation();
            // Space stops whatever sounds, and plays the one version where there is one.
            if (sounding) toggle();
            else press();
        },
        {
            preventDefault: true,
            eventListenerOptions: { capture: true },
            enabled: audible || sounding,
            ignoreEventWhen: (event) => event.target instanceof Element && event.target.closest(TAKES_SPACE) !== null,
        },
        [toggle, press, audible, sounding],
    );
    useHotkeys(
        DIGITS,
        (event) => {
            const version = versions[DIGITS.indexOf(event.key)];
            if (version) hear(version.key);
        },
        [versions, hear],
    );

    const where = passageWords(playingPassage ?? passage);
    const playTooltip = !audible
        ? (alone?.unavailable ?? 'There is nothing to hear yet')
        : samples.loading || samples.failed
          ? sampleLoadingHint(samples, pending)
          : elsewhere
            ? `Hear ${named?.label ?? ''} from here`
            : sounding
              ? 'Stop (Space)'
              : `Play ${where}${named ? `, ${named.label}` : ''} (Space)${passage ? '' : ' — click notes to play only their bars'}`;

    return (
        <ToolGroup label="Hear">
            <ToolbarButton
                icon={
                    samples.loading && pending && !elsewhere ? (
                        <SampleProgress size={18} />
                    ) : sounding && !elsewhere ? (
                        <Stop fontSize="small" />
                    ) : (
                        <PlayArrow fontSize="small" />
                    )
                }
                label={sounding && !elsewhere ? 'Stop' : alone ? `Play the passage, ${alone.label}` : 'Play the passage'}
                tooltip={playTooltip}
                disabled={(!audible && !sounding) || samples.failed}
                onClick={press}
            >
                {alone?.label}
            </ToolbarButton>
            {!alone && (
            <ToggleButtonGroup
                exclusive
                size="small"
                value={heard}
                aria-label="The version heard"
                // A click on the pressed one answers `null`, and there is no hearing nothing.
                onChange={(_, key: string | null) => {
                    if (key !== null) hear(key);
                }}
            >
                {versions.map((version, index) => (
                    <ToggleButton
                        key={version.key}
                        value={version.key}
                        // Greyed rather than disabled, which would take the pointer and with it
                        // the tooltip that says why; `hear` refuses it all the same.
                        aria-disabled={version.unavailable !== undefined || undefined}
                        aria-label={version.title}
                        // Off the focus, so that Space after a click plays rather than pressing the
                        // button again. The keyboard still reaches it with Tab.
                        onMouseDown={(event) => event.preventDefault()}
                        sx={{
                            gap: 0.75,
                            textTransform: 'none',
                            py: 0.25,
                            ...(version.unavailable !== undefined && { opacity: 0.45, cursor: 'default' }),
                        }}
                    >
                        <Tooltip
                            describeChild
                            title={`${version.unavailable ?? version.title} (${String(index + 1)})`}
                        >
                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                                {version.colour && (
                                    <Box
                                        component="span"
                                        aria-hidden
                                        sx={{
                                            width: 10,
                                            height: 10,
                                            borderRadius: '50%',
                                            bgcolor: version.colour,
                                            border: 1,
                                            borderColor: 'rgba(0, 0, 0, 0.35)',
                                            flexShrink: 0,
                                        }}
                                    />
                                )}
                                {version.label}
                            </Box>
                        </Tooltip>
                    </ToggleButton>
                ))}
            </ToggleButtonGroup>
            )}
            <ToolbarToggle
                selected={looping}
                icon={<Repeat fontSize="small" />}
                label="Loop"
                tooltip="Play the passage again and again, to switch between the versions while it repeats"
                onChange={setLooping}
            />
            {/* Wide enough for `bars 123–456`. */}
            <ToolStatus width={88}>{where}</ToolStatus>
        </ToolGroup>
    );
};
