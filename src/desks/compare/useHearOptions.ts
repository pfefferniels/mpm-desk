import { useHotkeys } from 'react-hotkeys-hook';
import { useTransportOptions } from '../../hooks/Transport';
import type { ComparePlayback } from './useComparePlayback';
import { passageWords, type Passage, type Version } from './versions';

/** The keys that choose a version, by its place among the versions. */
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** `corrected` as it begins an option's name: `Corrected, bars 3–5`. */
const capitalised = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * Offers the passage in each version to the app bar's transport, and binds the number keys to
 * the versions.
 *
 * One option per version, named for the version and the passage playing: `Corrected, bars 3–5`.
 * Picking another while it plays turns to it at the same place in the score. A number key
 * chooses a version by its place, and the transport's choice turns with it.
 */
export const useHearOptions = (
    playback: ComparePlayback,
    versions: readonly Version[],
    passage: Passage | null,
) => {
    const { playing, pending, heard, playingPassage, toggle, hear, stop } = playback;
    const sounding = playing || pending;
    const where = passageWords(playingPassage ?? passage);

    const { choose } = useTransportOptions(
        versions.map((version) => ({
            key: version.key,
            label: `${capitalised(version.label)}, ${where}`,
            detail: version.title,
            ...(version.colour !== undefined && { colour: version.colour }),
            ...(version.unavailable !== undefined && { unavailable: version.unavailable }),
            sounding: sounding && heard === version.key,
            pending: pending && heard === version.key,
            preferred: heard === version.key,
            play: () => {
                hear(version.key);
                if (!sounding) toggle();
            },
            stop,
        })),
    );

    useHotkeys(
        DIGITS,
        (event) => {
            const version = versions[DIGITS.indexOf(event.key)];
            if (!version || version.unavailable !== undefined) return;
            hear(version.key);
            choose(version.key);
        },
        [versions, hear, choose],
    );
};
