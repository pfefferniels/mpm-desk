import type { AlignedNote, AlignedPedal } from '../../fitting/alignment';
import {
    displace,
    restretch,
    restretchPress,
    type ModifyOptions,
} from '../../fitting/transformers/modification/Modify';
import { withDraft, type LineDraft } from './lineDraft';

/** The recording's events, as a correction that has not reached the fit yet leaves them. */
export interface Events {
    notes: readonly AlignedNote[];
    pedals: readonly AlignedPedal[];
}

/** A shift of some events in one aspect: a drag, or one sent and not yet fitted. */
interface Shift {
    aspect: ModifyOptions['aspect'];
    change: number;
}

/**
 * The events with a shift applied to those of `ids`, as `Modify` applies one: the velocity of a
 * note, never below silence; the onset of a note or a press, which keeps its length; or the
 * release, which does not come before the onset, and of a press where its line comes down.
 *
 * Copies of what it changes, and the same objects for everything else.
 */
const shifted = ({ notes, pedals }: Events, ids: ReadonlySet<string>, { aspect, change }: Shift): Events => ({
    notes: notes.map((note) => {
        if (!ids.has(note['xml:id'])) return note;
        const copy = { ...note };
        if (aspect === 'velocity') copy.velocity = Math.max(0, copy.velocity + change);
        else if (!Number.isFinite(copy['milliseconds.date'])) return note;
        else if (aspect === 'onset') displace(copy, change);
        else restretch(copy, change);
        return copy;
    }),
    // A pedal has no velocity.
    pedals:
        aspect === 'velocity'
            ? pedals
            : pedals.map((pedal) => {
                  if (!ids.has(pedal['xml:id'])) return pedal;
                  const copy = { ...pedal };
                  if (aspect === 'onset') displace(copy, change);
                  else restretchPress(copy, change);
                  return copy;
              }),
});

/** A correction as it is drafted or sent: a shift and the events it reaches, or a press's line. */
export type Unfitted = { shift: Shift; ids: ReadonlySet<string> } | { line: LineDraft };

/** The events as the corrections given would leave them, in order. */
export const drafted = (events: Events, corrections: readonly Unfitted[]): Events =>
    corrections.reduce<Events>(
        (now, correction) =>
            'line' in correction
                ? { notes: now.notes, pedals: withDraft(now.pedals, correction.line) }
                : shifted(now, correction.ids, correction.shift),
        events,
    );
