/**
 * Lighting what sounds, on whichever plot is in front.
 *
 * A class put on the marks of a note while it sounds and taken off again, rather than state: the
 * notes come many to the second, and a render for each would redraw the whole plot as often.
 */

/** The class a sounding mark carries; `PLAYING_STYLE` draws it. */
const PLAYING_CLASS = 'note-playing';

/** How long a mark stays lit after its note is struck. */
const LIT_MS = 450;

/** A note sounding, as the alignment desk lights one. */
const PLAYING_COLOUR = '#f97316';

/** What a lit mark looks like, for the `sx` of the box the plots are drawn in. */
export const PLAYING_STYLE = {
    [`& .${PLAYING_CLASS}`]: {
        stroke: `${PLAYING_COLOUR} !important`,
        strokeWidth: '2.5px !important',
        fill: `${PLAYING_COLOUR} !important`,
        fillOpacity: '0.9 !important',
        opacity: '1 !important',
    },
} as const;

/** A value as it can stand inside a quoted attribute selector. */
export const quoted = (value: string): string =>
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(value)
        : value.replace(/["\\]/g, '\\$&');

/**
 * Lights the marks `selector` finds under `root` for a moment, and brings the first into view
 * where it has scrolled out of it.
 */
export const light = (root: Element | null, selector: string): void => {
    if (!root || selector === '') return;
    const marks = [...root.querySelectorAll(selector)];
    if (marks.length === 0) return;
    for (const mark of marks) mark.classList.add(PLAYING_CLASS);
    marks[0].scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    setTimeout(() => {
        for (const mark of marks) mark.classList.remove(PLAYING_CLASS);
    }, LIT_MS);
};
