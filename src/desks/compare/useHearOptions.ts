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
 * One option a version, each named for the version and the passage: `Corrected, bars 3–5`. The
 * version first, since it is what tells the options apart, and the app bar cuts a long name short
 * at its end. The passage is the one playing where one plays, which can be another than the one selected (see
 * `player.ts`). An option of a version sounds while the passage plays in it, and picking another
 * while it plays turns to that one at the same place in the score, which is what comparing them
 * by ear takes. The version the desk hears in is the one Play plays until another is picked.
 *
 * A number key chooses a version by its place, at once where the passage plays and from the next
 * press of play where it does not: the transport's choice turns with it, so that Space plays what
 * the key chose.
 *
 * A hook of the desk's rather than a part of its toolbar: what the transport offers is not to
 * depend on whether there is a bar to portal into.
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
