import type { Divergence } from '../../alignment/divergences';
import type { MatchedNote, DeletedNote } from '../../alignment/mlign';
import type { Outcome } from '../../alignment/transcription';

/** A matched note: the ordinary case, and most of the page. */
const MATCHED_COLOUR = '#6b7280';
/** A note verovio could place nowhere: nothing is known about it, rather than something. */
const UNALIGNED_COLOUR = '#c9ced6';
/** A written note the recording played as something else: sounded, but not as written. */
export const REPLACED_COLOUR = '#7c3aed';
/** Whichever disagreement the reader currently has open. */
const SELECTED_COLOUR = '#1d4ed8';
/** A note sounding, while the performance is being listened to. */
const PLAYING_COLOUR = '#f97316';

const CLASSES = [
    'alignment-matched',
    'alignment-added',
    'alignment-unplayed',
    'alignment-outside',
    'alignment-replaced',
    'alignment-selected',
];

/** What each note of the score is, as far as the colouring is concerned. */
interface Painting {
    matched: ReadonlySet<string>;
    /** Written, and nothing in the recording answers to it. */
    unplayed: ReadonlySet<string>;
    /** Beyond where the recording reaches: not something the performer did. */
    outside: ReadonlySet<string>;
    /**
     * Notes played as another note, each naming the disagreement it belongs to: the played note
     * where the transcriber wrote it in, and the written one where it was left standing.
     */
    replaced: ReadonlyMap<string, string>;
    /** Played notes written into the score, each naming the disagreement it belongs to. */
    added: ReadonlyMap<string, string>;
    /** Written notes nothing answered to that are *not* taken out: a unison's twin, a cut. */
    kept: ReadonlySet<string>;
    /** Every note a click can ask about, and what it would ask about. */
    divergenceOf: ReadonlyMap<string, string>;
}

interface PaintingInput {
    matches: readonly MatchedNote[];
    deletions: readonly DeletedNote[];
    divergences: readonly Divergence[];
    /** Matches the model was less sure of than this stand in the score as unplayed. */
    minConfidence: number;
    /** Matches in a passage the engraving cannot show, such as a repeat written with signs. */
    hidden: ReadonlySet<string>;
    /** What the transcriber wrote for each divergence; without it nothing counts as written. */
    outcomes?: ReadonlyMap<string, Outcome>;
    /** The ties the score holds: the note each starts on, and the note it runs into. */
    ties?: ReadonlyMap<string, string>;
}

export const paintingOf = ({
    matches,
    deletions,
    divergences,
    minConfidence,
    hidden,
    outcomes,
    ties,
}: PaintingInput): Painting => {
    // A written note played as another sounded; it is drawn in its own colour, not as unplayed.
    const written = new Map(
        divergences
            .filter((divergence) => divergence.kind === 'replaced')
            .map((divergence) => [divergence.scoreId, divergence.id]),
    );

    // Where the played note was written in its place, that note is the one on the page. A pair
    // the aligner merely failed to make is no change at all.
    const replaced = new Map<string, string>();
    for (const divergence of divergences) {
        if (divergence.kind !== 'replaced') continue;
        const outcome = outcomes?.get(divergence.id);
        if (outcome?.written === 'as-written') continue;
        replaced.set(outcome?.noteIds[0] ?? divergence.scoreId, divergence.id);
    }

    const added = new Map<string, string>();
    const kept = new Set<string>();
    for (const divergence of divergences) {
        const outcome = outcomes?.get(divergence.id);
        if (!outcome) continue;
        if (divergence.kind === 'added' && outcome.written === 'variant') {
            // A played note a reader matched to a written one of another pitch: drawn as one.
            for (const id of outcome.noteIds) replaced.set(id, divergence.id);
        } else if (divergence.kind === 'added') {
            for (const id of outcome.noteIds) added.set(id, divergence.id);
        } else if (divergence.kind === 'missing' && outcome.written !== 'omitted') {
            for (const id of divergence.scoreIds) kept.add(id);
        }
    }

    const matched = new Set(
        matches
            .filter((match) => match.confidence >= minConfidence && !hidden.has(match.scoreId))
            .map((match) => match.scoreId),
    );

    // A written note a played note turned out to be was played; the aligner had not paired them.
    const found = new Set(
        divergences.flatMap((divergence) =>
            divergence.kind === 'added'
                ? (outcomes?.get(divergence.id)?.notes ?? []).map((note) => note.id)
                : [],
        ),
    );
    for (const id of found) {
        if (!added.has(id)) matched.add(id);
    }

    const unplayed = new Set(
        [
            ...deletions.map((deletion) => deletion.scoreId),
            // A match below the confidence floor stands in the score as unplayed
            ...matches
                .filter((match) => match.confidence < minConfidence)
                .map((match) => match.scoreId),
        ].filter((id) => !written.has(id) && !found.has(id)),
    );

    const outside = new Set(
        divergences.flatMap((divergence) =>
            divergence.kind === 'missing' && divergence.reading === 'outside'
                ? divergence.scoreIds
                : [],
        ),
    );

    // Which disagreement each note belongs to, so a click asks about it; noteheads are verovio's,
    // so they are told here, while the crosses carry it already.
    const divergenceOf = new Map(replaced);
    for (const divergence of divergences) {
        if (divergence.kind !== 'missing') continue;
        for (const id of divergence.scoreIds) divergenceOf.set(id, divergence.id);
    }

    // A note a tie runs into shares what is true of the note it is tied from. A pass of a repeat
    // verovio unfolded names its notes after the ones they came from.
    const along = (start: string, each: (id: string) => void) => {
        const pass = /-rend\d+$/.exec(start)?.[0] ?? '';
        const seen = new Set<string>();
        let from = pass ? start.slice(0, -pass.length) : start;
        for (let into = ties?.get(from); into && !seen.has(into); into = ties?.get(from)) {
            seen.add(into);
            const id = `${into}${pass}`;
            if (added.has(id) || replaced.has(id) || matched.has(id) || unplayed.has(id)) return;
            each(id);
            from = into;
        }
    };
    for (const start of [...matched]) along(start, (id) => matched.add(id));
    for (const start of [...unplayed]) {
        along(start, (id) => {
            unplayed.add(id);
            if (kept.has(start)) kept.add(id);
            if (outside.has(start)) outside.add(id);
            const divergence = divergenceOf.get(start);
            if (divergence) divergenceOf.set(id, divergence);
        });
    }

    return { matched, unplayed, outside, replaced, added, kept, divergenceOf };
};

const escaped = (id: string) => (typeof CSS?.escape === 'function' ? CSS.escape(id) : id);

// [knowledge] Attributes and classes only, so that `Score`'s observer can tell this from a render.
/** Colours the engraving, and marks what each note would be asked about. */
export const paintAlignment = (
    root: HTMLElement,
    painting: Painting,
    selected: string | undefined,
): void => {
    for (const element of root.querySelectorAll(CLASSES.map((name) => `.${name}`).join(', '))) {
        element.classList.remove(...CLASSES);
    }

    const find = (id: string) => root.querySelector(`[data-id="${escaped(id)}"]`);

    for (const id of painting.matched) find(id)?.classList.add('alignment-matched');

    for (const id of painting.unplayed) {
        const element = find(id);
        if (!element) continue;

        element.classList.add(
            painting.outside.has(id) || painting.kept.has(id)
                ? 'alignment-outside'
                : 'alignment-unplayed',
        );
        const divergence = painting.divergenceOf.get(id);
        if (divergence) {
            element.setAttribute('data-divergence', divergence);
            (element as SVGElement).style.cursor = 'pointer';
        }
    }

    for (const [id, divergence] of painting.replaced) {
        const element = find(id);
        if (!element) continue;

        element.classList.add('alignment-replaced');
        element.setAttribute('data-divergence', divergence);
        (element as SVGElement).style.cursor = 'pointer';
    }

    for (const [id, divergence] of painting.added) {
        const element = find(id);
        if (!element) continue;

        element.classList.remove('alignment-matched');
        element.classList.add('alignment-added');
        element.setAttribute('data-divergence', divergence);
        (element as SVGElement).style.cursor = 'pointer';
    }

    if (!selected) return;

    // What the reader has open; the crosses and brackets carry the id themselves.
    for (const element of root.querySelectorAll(
        `[data-divergence="${escaped(selected)}"]`,
    )) {
        element.classList.add('alignment-selected');
    }
};

/** The sheet the classes above mean something under, scoped to one engraving. */
export const alignmentStyles = (extra: string, omitted: string) => {
    const ink = (colour: string) => ({
        fill: `${colour} !important`,
        stroke: `${colour} !important`,
    });

    /** Ink at full strength, not thinned by how softly the note was played. */
    const marked = (colour: string) => ({ ...ink(colour), opacity: '1 !important' });

    // [knowledge] Same specificity throughout, so order decides a note in several: what the reader
    // has open over the judgement, and what is sounding over everything.
    return {
        '.alignment-score [data-perf-unaligned], .alignment-score [data-perf-unaligned] *':
            ink(UNALIGNED_COLOUR),
        '.alignment-score .alignment-matched, .alignment-score .alignment-matched *':
            ink(MATCHED_COLOUR),
        '.alignment-score .alignment-unplayed, .alignment-score .alignment-unplayed *':
            marked(omitted),
        '.alignment-score .alignment-outside, .alignment-score .alignment-outside *':
            ink(UNALIGNED_COLOUR),
        '.alignment-score .alignment-replaced, .alignment-score .alignment-replaced *':
            marked(REPLACED_COLOUR),
        '.alignment-score .alignment-added, .alignment-score .alignment-added *': marked(extra),
        '.alignment-score .alignment-selected, .alignment-score .alignment-selected *':
            marked(SELECTED_COLOUR),
        '.alignment-score .note-playing, .alignment-score .note-playing *': ink(PLAYING_COLOUR),
        // The bar in the editor shows where notes stand and what they are, and nothing else.
        '.alignment-bar .pedal, .alignment-bar .dir, .alignment-bar .dynam, .alignment-bar .hairpin, .alignment-bar .tempo, .alignment-bar .slur, .alignment-bar .harm, .alignment-bar .fing, .alignment-bar .label, .alignment-bar .labelAbbr':
            { display: 'none' },
        // A note that may be picked while another is being matched to it
        '.alignment-bar .alignment-pickable': {
            cursor: 'pointer',
            filter: `drop-shadow(0 0 2px ${SELECTED_COLOUR}) drop-shadow(0 0 5px ${SELECTED_COLOUR})`,
            animation: 'alignment-pick 1.1s ease-in-out infinite',
        },
        '@keyframes alignment-pick': {
            '0%, 100%': { opacity: 1 },
            '50%': { opacity: 0.45 },
        },
        // The note the editor's hands are on, ringed rather than recoloured
        '.alignment-bar .alignment-editing': {
            filter: `drop-shadow(0 0 3px ${SELECTED_COLOUR}) drop-shadow(0 0 1px ${SELECTED_COLOUR})`,
        },
        '.alignment-score .performanceExtraNote': { color: extra },
    };
};
