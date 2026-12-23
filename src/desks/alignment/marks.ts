import type { Divergence } from '../../alignment/divergences';
import { isOmittedPassage } from '../../alignment/readings';
import { writtenIdOf, type Outcome } from '../../alignment/transcription';
import type { NoteSpan } from '../../performance/midiSpans';
import type { ExtraNote } from '../../verovio/extraNotes';
import type { OmittedGroup } from '../../verovio/omissionMarks';

/**
 * What is drawn onto the engraving besides verovio's notes: a cross for each played note the
 * score does not show, and a bracket over each passage the recording skips. Each carries its
 * divergence, so a click on it asks about that.
 */
interface Marks {
    extraNotes: ExtraNote[];
    omissions: OmittedGroup[];
}

export const marksOf = (
    divergences: readonly Divergence[],
    spans: readonly NoteSpan[],
    outcomes: ReadonlyMap<string, Outcome>,
): Marks => {
    const byId = new Map(spans.map((span) => [span.id, span]));

    const cross = (divergence: Divergence, perfId: string): ExtraNote[] => {
        const span = byId.get(perfId);
        if (!span) return [];
        // Written into the score: verovio has drawn it already
        const key = writtenIdOf(span);
        if (outcomes.get(divergence.id)?.notes.some((note) => note.played === key)) return [];
        return [
            {
                id: span.id,
                divergenceId: divergence.id,
                onsetMs: span.onsetMs,
                offsetMs: span.offsetMs,
                pitch: span.pitch,
                resolved: true,
            },
        ];
    };

    /**
     * A substitution is crossed at the pitch struck, except `unmatched-pair`, whose notehead
     * already stands there.
     */
    const extraNotes = divergences.flatMap((divergence) => {
        if (divergence.kind === 'added') {
            return divergence.perfIds.flatMap((perfId) => cross(divergence, perfId));
        }
        if (divergence.kind === 'replaced' && divergence.reading !== 'unmatched-pair') {
            return cross(divergence, divergence.perfId);
        }
        return [];
    });

    /** Only passages not played at all: a lone missing note stays a red notehead. */
    const omissions = divergences.filter(isOmittedPassage).map((divergence) => ({
        divergenceId: divergence.id,
        scoreIds: divergence.kind === 'missing' ? divergence.scoreIds : [],
        resolved: true,
    }));

    return { extraNotes, omissions };
};
