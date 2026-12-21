import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, GlobalStyles, LinearProgress, Slider, Stack, Typography } from '@mui/material';
import { NavigateBefore, NavigateNext } from '@mui/icons-material';
import { applyAlignment } from '../../alignment/applyAlignment';
import { divergencesOf, type Divergence } from '../../alignment/divergences';
import { MismatchedPairError, hasRepeatSigns, toMatches } from '../../alignment/mlign';
import { DEFAULT_MODEL } from '../../alignment/mlign/models';
import { recordedAlignment, type RecordedAlignment } from '../../alignment/recorded';
import { actionFor, notationOf, type Resolution } from '../../alignment/readings';
import {
    transcribe,
    untranscribed,
    writtenIdOf,
    type Notation,
    type NoteEdit,
    type Outcome,
    type SignKind,
} from '../../alignment/transcription';
import { ornamentSignsOf } from '../../mei/ornamentSigns';
import { parseRecordings } from '../../mei/parseRecordings';
import type { PlayablePedal } from '../../performance/buildMidiFile';
import { asSpans } from '../../performance/midiSpans';
import { heldTiesOf, type ScoreNote } from '../../score/scoreNotes';
import { Score } from '../../verovio/Score';
import { DEFAULT_PERFORMANCE_SCALE, performedOptions, unitsPerSecond } from '../../verovio/toolkit';
import { EXTRA_COLOUR } from '../../verovio/extraNotes';
import { OMITTED_COLOUR } from '../../verovio/omissionMarks';
import { useScoreDocument } from '../../hooks/ScoreDocument';
import { usePerformances, type Performance } from '../../hooks/Performances';
import { useWorkDocument } from '../../hooks/WorkDocument';
import type { WorkAlignment } from '../../model/workReducer';
import { APP_BAR_HEIGHT } from '../../components/toolbar/EditorAppBar';
import { DeskToolbar } from '../../components/DeskToolbar';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import { ToolbarButton } from '../../components/toolbar/ToolbarButton';
import { AlterationEditor } from './AlterationEditor';
import { Legend } from './Legend';
import { PlaybackBar } from './PlaybackBar';
import { REPLACED_COLOUR, alignmentStyles, paintAlignment, paintingOf } from './paintAlignment';
import { marksOf } from './marks';
import { readScore, runAlignment, type AlignmentRun, type Status } from './runAlignment';
import { recordingOption, useRecordingPlayback } from './useRecordingPlayback';
import { useTransportOptions } from '../../hooks/Transport';
import { momentOf } from './momentOf';
import { sameDocument } from '../../mei/sameDocument';
import { useStepKeys } from '../../hooks/useStepKeys';

const EMPTY_RESOLUTIONS: ReadonlyMap<string, Resolution> = new Map();
const EMPTY_OUTCOMES: ReadonlyMap<string, Outcome> = new Map();
const EMPTY_EDITS: ReadonlyMap<string, NoteEdit> = new Map();

/** The coloured note whose notehead box, give or take a few pixels, holds a point. */
const markedAt = (root: Element, x: number, y: number): Element | null => {
    const REACH = 3;
    for (const element of root.querySelectorAll('[data-divergence]')) {
        const box = element.querySelector('.notehead')?.getBoundingClientRect();
        if (!box || box.width === 0 || box.height === 0) continue;
        if (x >= box.left - REACH && x <= box.right + REACH && y >= box.top - REACH && y <= box.bottom + REACH) {
            return element;
        }
    }
    return null;
};

/** How much of the recording is sounded around an alteration when the reader asks to hear it. */
const HEAR_BEFORE_MS = 1500;
const HEAR_AFTER_MS = 2500;

/** How long after the reader's last change the page is written into the document. */
const AUTOSAVE_MS = 600;

/** The size the score opens at, as verovio's `scale` (a percentage of the engraving's size). */
const DEFAULT_ZOOM = 55;

/** Room left between the end of a system and whatever stands to its right, in pixels. */
const RIGHT_MARGIN = 24;

/** How much of the score's width the floating list of aspects covers, in pixels. */
const coveredOf = (root: Element): number => {
    const card = document.querySelector('[data-aspect-select]');
    if (!card) return 0;
    const over = root.getBoundingClientRect().right - card.getBoundingClientRect().left;
    return Math.max(0, Math.ceil(over));
};

/** What a system needs before its music (margin, clef and key), in pixels at a zoom. */
const besideTheMusic = (zoom: number) => 8 + 3.2 * zoom;

/** How many seconds of the recording one system holds, so that it is `width` wide. */
const secondsAcross = (width: number, zoom: number): number =>
    Math.min(120, Math.max(SHORTEST_SYSTEM, Math.floor((width - besideTheMusic(zoom)) / pixelsPerSecond(zoom))));

/** How wide a second of the recording is drawn at a zoom, in pixels. */
const pixelsPerSecond = (zoom: number): number =>
    (unitsPerSecond({ performanceScale: DEFAULT_PERFORMANCE_SCALE }) * zoom) / 1000;

/** No system is asked to hold less than this many seconds, however narrow the window. */
const SHORTEST_SYSTEM = 4;

/** How many notes were added, left out and changed, which is what the legend counts. */
const countsOf = (divergences: readonly Divergence[], outcomes: ReadonlyMap<string, Outcome>) => {
    const counts = { added: 0, omitted: 0, changed: 0, total: 0 };
    for (const divergence of divergences) {
        const outcome = outcomes.get(divergence.id);
        if (!outcome) continue;
        counts.total++;
        if (divergence.kind === 'added' && outcome.written === 'variant') counts.changed++;
        else if (divergence.kind === 'added') counts.added += outcome.noteIds.length;
        else if (divergence.kind === 'missing' && outcome.written === 'omitted') {
            counts.omitted += divergence.scoreIds.length;
        } else if (divergence.kind === 'replaced' && outcome.written === 'variant') counts.changed++;
    }
    return counts;
};

/**
 * The score as it was played: aligns a take with the score and writes what was played
 * differently into it as readings beside the source.
 */
export const AlignmentDesk = () => {
    const { mei, setMei } = useScoreDocument();
    const { performances, openPerformance } = usePerformances();
    const { alignments, setAlignment, metadata } = useWorkDocument();
    const midiInput = useRef<HTMLInputElement>(null);

    /** The take under review. The first there is, until somebody picks another. */
    const [picked, setPicked] = useState<string>();
    const [zoom, setZoom] = useState(DEFAULT_ZOOM);

    /** This session's run, until it is written. Absent means: show what the document holds. */
    const [run, setRun] = useState<AlignmentRun>();
    /** Whether the reader has done anything here yet: aligned, or changed how something is written. */
    const [touched, setTouched] = useState(false);
    const [status, setStatus] = useState<Status>();
    const [error, setError] = useState<string>();
    /** The two files do not look like the same music; the reader may insist. */
    const [mismatch, setMismatch] = useState<string>();
    const [notices, setNotices] = useState<string[]>([]);

    /** The notes of the score, which both a fresh run and a re-read alignment are grouped over. */
    const [scoreNotes, setScoreNotes] = useState<ScoreNote[]>([]);

    /** The alteration the reader has opened, and the mark they opened it on. */
    const [selected, setSelected] = useState<string>();
    /** The written-in note of it they clicked, which is the one the editor's hands are on. */
    const [selectedNote, setSelectedNote] = useState<string>();
    const [anchor, setAnchor] = useState<Element>();
    const [root, setRoot] = useState<HTMLDivElement | null>(null);

    // [knowledge] Derive everything from this, never from `mei`: the document may already hold
    // a transcription, and a transcription is never built on another.
    /** The score as its source has it, every transcribed reading taken out. */
    const source = useMemo(() => (mei ? untranscribed(mei) : undefined), [mei]);

    /** Every take to review: in the MEI, opened as MIDI, or named by an `AlignSource` call. */
    const takes = useMemo(() => {
        const inScore = source
            ? parseRecordings(source).recordings.map((entry) => entry.source)
            : [];
        return [
            ...new Set([
                ...inScore,
                ...performances.map((performance) => performance.source),
                ...alignments.map((alignment) => alignment.source),
            ]),
        ];
    }, [source, performances, alignments]);

    const take = picked && takes.includes(picked) ? picked : takes[0];
    const performance = performances.find((entry) => entry.source === take);
    const recorded = alignments.find((entry) => entry.source === take);

    const resolutions = recorded?.resolutions ?? EMPTY_RESOLUTIONS;
    const edits = recorded?.edits ?? EMPTY_EDITS;
    const resp = metadata.author.trim();

    useEffect(() => {
        if (!source) return;
        let live = true;
        readScore(source)
            .then((notes) => {
                if (live) setScoreNotes(notes);
            })
            .catch((reason: unknown) => {
                if (live) setError(reason instanceof Error ? reason.message : String(reason));
            });
        return () => {
            live = false;
        };
    }, [source]);

    /** The alignment the document holds for this take, where it holds one. */
    const committed = useMemo((): RecordedAlignment | undefined => {
        if (!source || !take) return undefined;
        const info = parseRecordings(source).recordings.find((entry) => entry.source === take);
        return info ? recordedAlignment(info) : undefined;
    }, [source, take]);

    /** A fresh run stands in front of what the document holds, until it is written. */
    const alignment: RecordedAlignment | undefined = useMemo(() => {
        if (!run) return committed;
        return { ...run.result, spans: run.spans };
    }, [run, committed]);

    const signs = useMemo(() => (source ? ornamentSignsOf(source) : new Map()), [source]);
    const hasRepeats = useMemo(() => (source ? hasRepeatSigns(source) : false), [source]);

    const divergences = useMemo((): Divergence[] => {
        if (!alignment || scoreNotes.length === 0) return [];
        return divergencesOf(
            {
                matches: alignment.matches,
                deletions: alignment.deletions,
                insertions: alignment.insertions,
                scoreNotes,
                spans: alignment.spans,
                signs,
            },
            { hasRepeats },
        );
    }, [alignment, scoreNotes, signs, hasRepeats]);

    /** The source with the matching in it, which is what the transcriber reads. */
    const aligned = useMemo(() => {
        if (!source || !take) return undefined;
        if (!run || !performance) return { mei: source };

        const pairs = toMatches(run.result.matches).filter(
            (pair) => !run.hidden.has(pair.score_id),
        );
        try {
            return {
                mei: applyAlignment(source, performance.midi, pairs, {
                    source: take,
                    divergences,
                    resolutions: new Map(
                        [...resolutions].map(([id, { reading }]) => [id, { reading }]),
                    ),
                }),
            };
        } catch (reason: unknown) {
            // Runs during render, where a throw would take the desk down.
            return {
                mei: undefined,
                failed: `The alignment could not be written into the score. ${
                    reason instanceof Error ? reason.message : String(reason)
                }`,
            };
        }
    }, [source, take, run, performance, divergences, resolutions]);

    /**
     * The transcription, twice over: `written` is the document, and `shown` is the page, which
     * also keeps the notes the performer left out standing, in red.
     */
    const transcription = useMemo(() => {
        if (!aligned?.mei || !take || !alignment || divergences.length === 0) return undefined;

        const choices = new Map<string, Notation>();
        const signs = new Map<string, SignKind>();
        for (const divergence of divergences) {
            const resolution = resolutions.get(divergence.id);
            if (resolution?.action) choices.set(divergence.id, notationOf(resolution.action));
            if (resolution?.sign) signs.set(divergence.id, resolution.sign);
        }
        try {
            const input = {
                mei: aligned.mei,
                source: take,
                divergences,
                spans: alignment.spans,
                edits,
                signs,
                resp: resp || undefined,
            };
            const written = transcribe({ ...input, choices });
            const shown = transcribe({ ...input, choices, omissionsStand: true });
            return {
                written: written.mei,
                shown: shown.mei,
                outcomes: written.outcomes,
                readings: written.readings,
            };
        } catch (reason: unknown) {
            return {
                failed: `The differences could not be written into the score. ${
                    reason instanceof Error ? reason.message : String(reason)
                }`,
            };
        }
    }, [aligned, take, alignment, divergences, resolutions, edits, resp]);

    const outcomes = transcription?.outcomes ?? EMPTY_OUTCOMES;
    const shown = transcription?.shown ?? aligned?.mei;
    const failed = aligned?.failed ?? transcription?.failed;

    const marks = useMemo(
        () => marksOf(divergences, alignment?.spans ?? [], outcomes),
        [divergences, alignment, outcomes],
    );

    // The ties of what is on the page, less any the performer did not hold.
    const ties = useMemo(() => (shown ? heldTiesOf(shown) : undefined), [shown]);

    const painting = useMemo(
        () =>
            paintingOf({
                matches: alignment?.matches ?? [],
                deletions: alignment?.deletions ?? [],
                divergences,
                minConfidence: 0,
                hidden: run?.hidden ?? new Set(),
                outcomes,
                ties,
            }),
        [alignment, divergences, run, outcomes, ties],
    );

    const paint = useCallback(
        (element: HTMLElement) => {
            paintAlignment(element, painting, selected);

            // The card follows its alteration to whichever mark stands for it after a repaint.
            if (!selected) return;
            const escape = (id: string) => (typeof CSS?.escape === 'function' ? CSS.escape(id) : id);
            const mark =
                (selectedNote && element.querySelector(`[data-id="${escape(selectedNote)}"]`)) ||
                element.querySelector(`[data-divergence="${escape(selected)}"]:not([data-omitted])`);
            setAnchor((current) => (current?.isConnected ? current : mark ?? undefined));
        },
        [painting, selected, selectedNote],
    );

    /** The bar in the editor, coloured as the page is, with the note in hand ringed. */
    const paintBar = useCallback(
        (element: HTMLElement) => {
            paintAlignment(element, painting, undefined);
            for (const ringed of element.querySelectorAll('.alignment-editing')) {
                ringed.classList.remove('alignment-editing');
            }
            if (!selectedNote) return;
            const escaped = typeof CSS?.escape === 'function' ? CSS.escape(selectedNote) : selectedNote;
            element.querySelector(`[data-id="${escaped}"]`)?.classList.add('alignment-editing');
        },
        [painting, selectedNote],
    );

    // The width the score is drawn into, debounced: engraving a whole performance is slow.
    const [width, setWidth] = useState(0);
    useEffect(() => {
        if (!root || typeof ResizeObserver === 'undefined') return;
        let pending: ReturnType<typeof setTimeout> | undefined;
        let known = false;
        const observer = new ResizeObserver(() => {
            clearTimeout(pending);
            // The first answer at once, so that the score is first engraved at the right length.
            pending = setTimeout(
                () => {
                    setWidth(root.clientWidth - coveredOf(root) - RIGHT_MARGIN);
                },
                known ? 200 : 0,
            );
            known = true;
        });
        observer.observe(root);
        // The list of aspects too: folded or opened, it changes the room there is.
        const card = document.querySelector('[data-aspect-select]');
        if (card) observer.observe(card);
        return () => {
            clearTimeout(pending);
            observer.disconnect();
        };
    }, [root]);

    // Where the desk begins under the bar, measured: the bar wraps to more rows when narrow.
    const frame = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState(APP_BAR_HEIGHT);
    useLayoutEffect(() => {
        const measure = () => {
            const element = frame.current;
            if (element) setTop(Math.ceil(element.getBoundingClientRect().top + window.scrollY));
        };
        measure();
        window.addEventListener('resize', measure);
        return () => {
            window.removeEventListener('resize', measure);
        };
    }, []);

    /**
     * Seconds taken off every system because the engraving came out wider than asked (a system
     * breaks at a note, not at a moment), for the width, zoom and take it was found for.
     */
    const [trimmed, setTrimmed] = useState({ fit: '', seconds: 0 });
    const fit = `${String(width)}:${String(zoom)}:${take ?? ''}`;
    const trim = trimmed.fit === fit ? trimmed.seconds : 0;
    const seconds = width > 0 ? Math.max(SHORTEST_SYSTEM, secondsAcross(width, zoom) - trim) : undefined;

    // The engraving last judged, by its first system, so that a repaint does not trim it twice.
    const judged = useRef<Element | null>(null);

    const paintScore = useCallback(
        (element: HTMLElement) => {
            paint(element);
            if (!root || seconds === undefined || seconds <= SHORTEST_SYSTEM) return;

            const first = element.querySelector('g.system');
            if (!first || first === judged.current) return;
            judged.current = first;

            // Where each system ends, from the left edge of the score
            const origin = root.getBoundingClientRect().left - root.scrollLeft;
            const ends = [...element.querySelectorAll('g.system')].map(
                (system) => system.getBoundingClientRect().right - origin,
            );
            if (ends.length === 0) return;
            const byLength = [...ends].sort((a, b) => a - b);

            // The first system and four in five of all must fit the width; the longest (a chord
            // held for seconds) need only stay inside the window.
            const most = byLength[Math.max(0, Math.ceil(byLength.length * 0.8) - 1)];
            const widest = byLength[byLength.length - 1];
            const over = Math.max(0, ends[0] - width, most - width, widest - root.clientWidth);
            if (over > 1) {
                setTrimmed({ fit, seconds: trim + Math.ceil(over / pixelsPerSecond(zoom)) });
            }
        },
        [paint, root, seconds, width, zoom, fit, trim],
    );
    const options = useMemo(
        () => ({
            ...performedOptions,
            scale: zoom,
            ...(seconds !== undefined && { performanceSystemDuration: seconds }),
            performanceRecording: take ?? '',
        }),
        [zoom, seconds, take],
    );

    const pedals = useMemo<PlayablePedal[]>(() => {
        if (!performance) return [];
        return asSpans(performance.midi, true).flatMap((span) =>
            span.type === 'note'
                ? []
                : [
                      {
                          type: span.type,
                          onsetMs: span.onsetMs,
                          durationMs: span.offsetMs - span.onsetMs,
                          travel: span.travel,
                      },
                  ],
        );
    }, [performance]);

    /** The page note of each played note: the written note it matched, or the one transcribed. */
    const pageNoteOf = useMemo(() => {
        const notes = new Map((alignment?.matches ?? []).map((m) => [m.performanceId, m.scoreId]));
        const inScore = new Map(
            [...outcomes.values()].flatMap((outcome) =>
                outcome.notes.map((note) => [note.played, note.id] as const),
            ),
        );
        for (const span of alignment?.spans ?? []) {
            const id = inScore.get(writtenIdOf(span));
            if (id) notes.set(span.id, id);
        }
        return notes;
    }, [alignment, outcomes]);

    /**
     * What to light up while a played note sounds: its note on the page (and in an open
     * alteration's bar), or else the cross drawn where it was played.
     */
    const elementsFor = useCallback(
        (performanceId: string) => {
            if (!root) return [];
            const escaped = (id: string) =>
                typeof CSS?.escape === 'function' ? CSS.escape(id) : id;
            const noteId = pageNoteOf.get(performanceId);
            if (!noteId) {
                const cross = root.querySelector(`[data-perf-id="${escaped(performanceId)}"]`);
                return cross ? [cross] : [];
            }
            const drawn = `[data-id="${escaped(noteId)}"]`;
            const onPage = root.querySelector(drawn);
            return [
                ...(onPage ? [onPage] : []),
                ...document.querySelectorAll(`.alignment-bar ${drawn}`),
            ];
        },
        [root, pageNoteOf],
    );

    const playback = useRecordingPlayback({
        notes: alignment?.spans ?? [],
        pedals,
        elementsFor,
    });
    useTransportOptions([recordingOption(playback)]);

    const align = useCallback(
        async (allowMismatch = false, of?: Performance) => {
            // The take on the desk, or one just opened that the desk has not turned to yet
            const target = of ?? performance;
            const name = of?.source ?? take;
            if (!source || !target || !name) return;

            setError(undefined);
            setMismatch(undefined);
            setSelected(undefined);
            setAnchor(undefined);

            try {
                const fresh = await runAlignment({
                    mei: source,
                    midi: target.midi,
                    model: DEFAULT_MODEL,
                    allowMismatch,
                    onStatus: setStatus,
                });
                setRun(fresh);
                setScoreNotes(fresh.scoreNotes);
                setNotices(fresh.notices);
                setSelectedNote(undefined);

                // Recorded at once, so that a decision about the run has somewhere to go.
                const before = alignments.find((entry) => entry.source === name);
                setAlignment({
                    source: name,
                    midi: target.name,
                    model: DEFAULT_MODEL,
                    minConfidence: 0,
                    resolutions: before?.resolutions ?? EMPTY_RESOLUTIONS,
                    edits: before?.edits ?? EMPTY_EDITS,
                    resp,
                    certainty: before?.certainty ?? 'medium',
                });
                setTouched(true);
            } catch (reason: unknown) {
                if (reason instanceof MismatchedPairError) {
                    // A judgement the reader may overrule.
                    setMismatch(reason.message);
                } else {
                    setError(reason instanceof Error ? reason.message : String(reason));
                }
            } finally {
                setStatus(undefined);
            }
        },
        [source, performance, take, alignments, setAlignment, resp],
    );

    /** Whether the page shows something the document does not hold yet, by content, not text. */
    const unwritten = useMemo(() => {
        if (run) return true;
        if (!mei || !transcription?.written) return false;
        return !sameDocument(transcription.written, mei);
    }, [run, mei, transcription]);

    /** The work file's record of this take, or a new one where it has none. */
    const record = useMemo((): WorkAlignment | undefined => {
        if (recorded) return recorded;
        if (!take) return undefined;
        return {
            source: take,
            midi: performance?.name ?? '',
            model: DEFAULT_MODEL,
            minConfidence: 0,
            resolutions: EMPTY_RESOLUTIONS,
            edits: EMPTY_EDITS,
            resp,
            certainty: 'medium',
        };
    }, [recorded, take, performance, resp]);

    /** Writes the page into the document, and the readings' names onto the take's call. */
    const write = useCallback(() => {
        const next = transcription?.written ?? aligned?.mei;
        if (!next) return;
        setMei(next);
        if (record) setAlignment({ ...record, resp }, transcription?.readings ?? []);
        setRun(undefined);
    }, [transcription, aligned, setMei, record, setAlignment, resp]);

    // [knowledge] Only after a change by the reader, and once per change: merely opening a
    // document must not rewrite it, and an undo elsewhere must not be written over.
    const busy = status !== undefined;
    useEffect(() => {
        if (!touched || busy) return;
        const timer = setTimeout(() => {
            if (unwritten) write();
            setTouched(false);
        }, AUTOSAVE_MS);
        return () => {
            clearTimeout(timer);
        };
    }, [touched, unwritten, busy, write]);

    const choose = useCallback(
        (divergence: Divergence, notation: Notation, sign?: SignKind) => {
            if (!record) return;
            setTouched(true);
            setAlignment({
                ...record,
                resolutions: new Map([
                    ...record.resolutions,
                    [
                        divergence.id,
                        {
                            reading: divergence.reading,
                            action: actionFor(divergence, notation),
                            // The sign the reader named; without it the transcriber reads it
                            // off the figure.
                            ...(notation === 'sign' && sign && { sign }),
                        },
                    ],
                ]),
            });
        },
        [record, setAlignment],
    );

    /** Changes one thing about one written-in note: where it stands, how long, on which staff. */
    const edit = useCallback(
        (noteId: string, change: NoteEdit) => {
            if (!record) return;
            setTouched(true);
            setSelectedNote(noteId);
            setAlignment({
                ...record,
                edits: new Map([...record.edits, [noteId, { ...record.edits.get(noteId), ...change }]]),
            });
        },
        [record, setAlignment],
    );

    /** Hands a divergence back to the transcriber, dropping its decision and every note edit. */
    const reset = useCallback(
        (divergence: Divergence) => {
            if (!record) return;
            setTouched(true);
            const kept = new Map(record.resolutions);
            kept.delete(divergence.id);
            const untouched = new Map(record.edits);
            // By the note written and by the key played: an edit can be kept under either.
            for (const note of outcomes.get(divergence.id)?.notes ?? []) {
                untouched.delete(note.id);
                untouched.delete(note.played);
            }
            setAlignment({ ...record, resolutions: kept, edits: untouched });
        },
        [record, outcomes, setAlignment],
    );

    /** The alterations drawn on the page, in the order they stand there. */
    const onPage = useCallback((): { id: string; element: Element }[] => {
        if (!root) return [];
        const seen = new Set<string>();
        const found: { id: string; element: Element }[] = [];
        // Not an omitted note: it is still in the layout, but has no size to scroll to.
        for (const element of root.querySelectorAll('[data-divergence]:not([data-omitted])')) {
            const id = element.getAttribute('data-divergence');
            if (!id || seen.has(id)) continue;
            seen.add(id);
            found.push({ id, element });
        }
        return found;
    }, [root]);

    const step = useCallback(
        (direction: -1 | 1) => {
            const all = onPage();
            if (all.length === 0) return;
            const at = all.findIndex((entry) => entry.id === selected);
            const next =
                all[at < 0 ? (direction > 0 ? 0 : all.length - 1) : (at + direction + all.length) % all.length];

            next.element.scrollIntoView({ block: 'center', inline: 'center' });
            setSelected(next.id);
            setSelectedNote(next.element.getAttribute('data-id') ?? undefined);
            setAnchor(next.element);
        },
        [onPage, selected],
    );
    useStepKeys(step);

    /** Opens the card at the coloured note clicked, or closes it on a click elsewhere. */
    const onScoreClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        const element =
            (event.target as Element).closest('[data-divergence]') ??
            markedAt(event.currentTarget, event.clientX, event.clientY);
        const id = element?.getAttribute('data-divergence');

        if (!id || !element) {
            setSelected(undefined);
            setSelectedNote(undefined);
            setAnchor(undefined);
            return;
        }
        setSelected(id);
        // A notehead carries the id of its note; a cross is no note of the score
        setSelectedNote(element.getAttribute('data-id') ?? undefined);
        setAnchor(element);
    }, []);

    const counts = useMemo(() => countsOf(divergences, outcomes), [divergences, outcomes]);
    const open = divergences.find((divergence) => divergence.id === selected);

    /** Plays the place of the open alteration, or stops playback while it sounds. */
    const hear = useCallback(() => {
        if (playback.playing || playback.pending) {
            playback.stop();
            return;
        }
        if (!open || !alignment) return;

        const at = momentOf(open, alignment.matches, alignment.spans, scoreNotes);
        if (at === undefined) return;
        playback.playStretch(Math.max(0, at - HEAR_BEFORE_MS), at + HEAR_AFTER_MS);
    }, [open, alignment, scoreNotes, playback]);

    /**
     * The notes in the open alteration's bar that may be the same note, unpaired by the aligner:
     * struck late, or at another pitch.
     */
    const counterparts = useMemo(() => {
        const bar = open ? outcomes.get(open.id)?.measure : undefined;
        if (!open || bar === undefined) return [];
        return divergences.flatMap((other) => {
            const outcome = outcomes.get(other.id);
            if (outcome?.measure !== bar) return [];
            if (open.kind === 'added' && other.kind === 'missing' && outcome.written === 'omitted') {
                return other.scoreIds;
            }
            if (open.kind === 'missing' && other.kind === 'added') {
                // Notes written for a key, not written notes a key turned out to be
                return outcome.notes.filter((note) => note.id === note.played).map((note) => note.id);
            }
            return [];
        });
    }, [open, divergences, outcomes]);
    const alignTooltip = !performance ? 'Add a recording first' : busy ? 'Aligning…' : '';

    if (!mei) return null;

    return (
        <>
            <GlobalStyles styles={alignmentStyles(EXTRA_COLOUR, OMITTED_COLOUR)} />

            <DeskToolbar>
                <ToolGroup label="Performance">
                    <Box
                        component="select"
                        aria-label="Recording"
                        value={take ?? ''}
                        onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                            setPicked(event.target.value);
                            setRun(undefined);
                        }}
                        sx={{ height: 30, borderRadius: 1, border: '1px solid #e5e7eb' }}
                    >
                        {takes.length === 0 && <option value="">No recording</option>}
                        {takes.map((entry) => (
                            <option key={entry} value={entry}>
                                {performances.find((p) => p.source === entry)?.name ?? entry}
                            </option>
                        ))}
                    </Box>
                    <ToolbarButton
                        label="Add recording"
                        tooltip="Open a MIDI file"
                        onClick={() => midiInput.current?.click()}
                    >
                        Add…
                    </ToolbarButton>
                    <ToolbarButton
                        label="Align"
                        tooltip={alignTooltip}
                        disabled={!performance || busy}
                        onClick={() => void align()}
                    >
                        {run || committed ? 'Align again' : 'Align'}
                    </ToolbarButton>
                </ToolGroup>

                <ToolGroup label="Played differently">
                    <Legend
                        entries={[
                            {
                                colour: EXTRA_COLOUR,
                                count: counts.added,
                                name: 'added',
                            },
                            {
                                colour: OMITTED_COLOUR,
                                count: counts.omitted,
                                name: 'left out',
                            },
                            {
                                colour: REPLACED_COLOUR,
                                count: counts.changed,
                                name: 'changed',
                            },
                        ]}
                    />
                    <ToolbarButton
                        icon={<NavigateBefore fontSize="small" />}
                        label="Previous"
                        tooltip="Previous ([)"
                        disabled={counts.total === 0}
                        onClick={() => {
                            step(-1);
                        }}
                    />
                    <ToolbarButton
                        icon={<NavigateNext fontSize="small" />}
                        label="Next"
                        tooltip="Next (])"
                        disabled={counts.total === 0}
                        onClick={() => {
                            step(1);
                        }}
                    />
                </ToolGroup>

                <ToolGroup label="Zoom">
                    <Slider
                        aria-label="Zoom"
                        sx={{ width: '5rem', mx: 1 }}
                        min={20}
                        max={100}
                        step={5}
                        value={zoom}
                        onChange={(_, value) => {
                            setZoom(value as number);
                        }}
                    />
                </ToolGroup>
            </DeskToolbar>

            {/* As tall as the window under the bar; the score takes what the notices leave. */}
            <Stack
                ref={frame}
                spacing={1}
                sx={{
                    p: 1,
                    pb: 0,
                    boxSizing: 'border-box',
                    height: `calc(100dvh - ${String(top)}px)`,
                }}
            >
                {status && (
                    <LinearProgress
                        variant="determinate"
                        value={status.percent}
                        aria-label={status.text}
                        title={status.text}
                        sx={{ maxWidth: '32rem', my: 1 }}
                    />
                )}

                {error && (
                    <Alert
                        severity="error"
                        onClose={() => {
                            setError(undefined);
                        }}
                    >
                        {error}
                    </Alert>
                )}

                {mismatch && (
                    <Alert
                        severity="warning"
                        action={
                            <ToolbarButton
                                label="Align anyway"
                                tooltip=""
                                onClick={() => void align(true)}
                            >
                                Align anyway
                            </ToolbarButton>
                        }
                    >
                        {mismatch}
                    </Alert>
                )}

                {notices.map((notice) => (
                    <Alert
                        severity="warning"
                        key={notice}
                        onClose={() => {
                            setNotices((all) => all.filter((entry) => entry !== notice));
                        }}
                    >
                        {notice}
                    </Alert>
                ))}

                {failed && <Alert severity="error">{failed}</Alert>}

                {(alignment?.spans.length ?? 0) > 0 && <PlaybackBar playback={playback} />}

                <Box
                    ref={setRoot}
                    onClick={onScoreClick}
                    sx={{
                        overflow: 'auto',
                        bgcolor: '#ffffff',
                        flex: '1 1 0',
                        minHeight: 0,
                    }}
                >
                    {shown && (alignment?.spans.length ?? 0) > 0 ? (
                        <Score
                            className="alignment-score"
                            mei={shown}
                            options={options}
                            paint={paintScore}
                            extenders
                            extraNotes={marks.extraNotes}
                            omissions={marks.omissions}
                            style={{ width: 'max-content' }}
                        />
                    ) : (
                        !status && (
                            <Typography variant="body2" color="text.secondary" sx={{ p: 4 }}>
                                Nothing aligned yet. Add a recording.
                            </Typography>
                        )
                    )}
                </Box>
            </Stack>

            {/* Its value is reset on change, so that a refused file can be chosen again. */}
            <input
                ref={midiInput}
                type="file"
                accept=".mid,.midi"
                style={{ display: 'none' }}
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    // A recording added here is aligned at once.
                    void Promise.resolve(openPerformance(file)).then((opened) => {
                        if (!opened) return;
                        setPicked(opened.source);
                        return align(false, opened);
                    });
                }}
            />

            <AlterationEditor
                divergence={open}
                outcome={selected ? outcomes.get(selected) : undefined}
                anchor={anchor}
                mei={shown}
                paint={paintBar}
                noteId={selectedNote}
                changed={
                    selected !== undefined &&
                    (resolutions.has(selected) ||
                        (outcomes.get(selected)?.notes ?? []).some(
                            (note) => edits.has(note.id) || edits.has(note.played),
                        ))
                }
                counterparts={counterparts}
                hearing={playback.playing || playback.pending}
                onHear={hear}
                onChoose={choose}
                onEdit={edit}
                onReset={reset}
                onClose={() => {
                    setSelected(undefined);
                    setSelectedNote(undefined);
                    setAnchor(undefined);
                }}
            />
        </>
    );
};
