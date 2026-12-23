import type { MidiFile } from 'midifile-ts';
import {
    alignScoreToPerformance,
    hasRepeatSigns,
    hasUntimedGraceNotes,
    unshowableScoreIds,
    type AlignProgress,
    type AlignResult,
} from '../../alignment/mlign';
import type { MlignModelId } from '../../alignment/mlign/models';
import { asSpans, type NoteSpan } from '../../performance/midiSpans';
import { getNotesFromMEI, type ScoreNote } from '../../score/scoreNotes';

/** How far along the whole job each stage starts, in percent. */
const STAGE_PERCENT = {
    score: 8,
    featurizing: 18,
    loading: 30,
    running: 45,
    decoding: 88,
    rendering: 94,
} as const;

type Stage = keyof typeof STAGE_PERCENT;

export interface Status {
    text: string;
    percent: number;
}

/** The stage after this one, for interpolating within a stage. */
const nextPercent = (stage: Stage): number => {
    const stages = Object.keys(STAGE_PERCENT) as Stage[];
    const next = stages[stages.indexOf(stage) + 1];
    return next ? STAGE_PERCENT[next] : 100;
};

/** How long the score may take verovio to read before the run gives up on it. */
const SCORE_READ_TIMEOUT_MS = 120_000;

const withTimeout = async <T>(work: Promise<T>, ms: number, message: string): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(message));
        }, ms);
    });

    try {
        return await Promise.race([work, limit]);
    } finally {
        clearTimeout(timer);
    }
};

/**
 * The notes of the score.
 *
 * Rejects with a sentence the reader can act on where verovio cannot lay the score out, logging
 * the original error, or where reading takes longer than {@link SCORE_READ_TIMEOUT_MS}.
 */
export const readScore = async (mei: string): Promise<ScoreNote[]> => {
    // As the model was trained: a unison in two voices stays two notes, with notated onsets.
    const reading = getNotesFromMEI(mei, {
        collapseUnisons: false,
        notatedOnsets: true,
    }).catch((cause: unknown) => {
        console.warn('Alignment: verovio could not read this score', cause);
        throw new Error(
            'That score could not be read as music. The file is XML, but the notation in it ' +
                'could not be laid out. Check that it opens in another MEI viewer.',
        );
    });

    return withTimeout(
        reading,
        SCORE_READ_TIMEOUT_MS,
        'This score takes too long to read.',
    );
};

export interface AlignmentRun {
    result: AlignResult;
    scoreNotes: ScoreNote[];
    spans: NoteSpan[];
    /** Matches the model found in a passage the engraving cannot show. */
    hidden: Set<string>;
    /** What is worth saying about the run, in the reader's own terms. */
    notices: string[];
}

interface RunOptions {
    mei: string;
    midi: MidiFile;
    model: MlignModelId;
    allowMismatch?: boolean;
    onStatus: (status: Status) => void;
}

/**
 * What the run has to say about the score's engraving, beyond the alignment: repeats, untimed
 * grace notes and unreadable notes.
 */
const noticesFor = (mei: string, result: AlignResult, unshowable: ReadonlySet<string>): string[] => {
    const messages: string[] = [];

    if (unshowable.size > 0) {
        messages.push(`${String(unshowable.size)} notes on a repeat are aligned but not shown.`);
    } else if (hasRepeatSigns(mei)) {
        messages.push('Repeats are not unfolded: notes played on a repeat show as added.');
    }
    if (hasUntimedGraceNotes(mei)) {
        messages.push('Untimed grace notes are aligned just before their beat.');
    }
    if (result.stats.skippedScoreNotes > 0) {
        messages.push(`${String(result.stats.skippedScoreNotes)} score notes without a readable pitch were left out.`);
    }
    if (result.stats.skippedPerformedNotes > 0) {
        messages.push(`${String(result.stats.skippedPerformedNotes)} MIDI notes without a readable pitch or time were left out.`);
    }

    return messages;
};

/**
 * Aligns one score against one performance.
 *
 * Throws `MismatchedPairError` where the two do not look like the same music, which
 * `allowMismatch` overrules.
 */
export const runAlignment = async ({
    mei,
    midi,
    model,
    allowMismatch,
    onStatus,
}: RunOptions): Promise<AlignmentRun> => {
    const at = (stage: Stage, text: string, within = 0) =>
        onStatus({
            text,
            percent: STAGE_PERCENT[stage] + within * (nextPercent(stage) - STAGE_PERCENT[stage]),
        });

    at('score', 'Reading the score…');
    // Let the status reach the screen before verovio's synchronous read starts
    await new Promise((resolve) => setTimeout(resolve, 0));

    const scoreNotes = await readScore(mei);
    const spans = asSpans(midi, true).filter((span): span is NoteSpan => span.type === 'note');

    const onProgress = (progress: AlignProgress) => {
        if (progress.stage === 'running') {
            const done = progress.done ?? 0;
            const total = progress.total ?? 1;
            at(
                'running',
                total > 1
                    ? `Running the model, passage ${String(Math.min(done + 1, total))} of ${String(total)}…`
                    : 'Running the model…',
                total > 0 ? done / total : 0,
            );
        } else if (progress.stage === 'loading') {
            at('loading', 'Loading the alignment model (3 MB)…');
        } else if (progress.stage === 'featurizing') {
            at('featurizing', 'Preparing the notes…');
        } else {
            at('decoding', 'Working out the alignment…');
        }
    };

    const result = await alignScoreToPerformance(scoreNotes, spans, {
        model,
        onProgress,
        allowMismatch,
    });

    // Matches on a repeat's second pass, which verovio mints ids for: aligned, but they cannot be
    // written into the MEI.
    const hidden = unshowableScoreIds(mei, result.matches);

    at('rendering', 'Drawing the score…');

    return { result, scoreNotes, spans, hidden, notices: noticesFor(mei, result, hidden) };
};
