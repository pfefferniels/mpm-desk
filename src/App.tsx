import React, {
    Suspense,
    useCallback,
    useEffect,
    useEffectEvent,
    useMemo,
    useReducer,
    useRef,
    useState,
} from 'react';
import JSZip from 'jszip';
import { Alert, Box, Snackbar } from '@mui/material';
import { convertMeiToMsm } from 'espressivo';
import { performanceReading } from './mei/performanceReading';
// Populates the transformer registry for this thread. Stated at the editor's own root rather
// than left to whichever module happens to be imported first: the registry is module-level
// state, and a chain reconstructed before it is populated silently loses every call it cannot
// name. The fitting worker imports it on its own side for the same reason.
import './fitting/transformers/Order';

import { correspondingDesks, PLOTTED_INPUTS, type DocumentFacts } from './desks/DeskSwitch';
import { lockedScopes, NO_SCOPE_LOCK } from './desks/scopeLock';
import { deskOfCall } from './desks/transformerAliases';
import type { SecondaryData } from './desks/TransformerViewProps';
import { read, type MidiFile } from 'midifile-ts';
import { NotesProvider } from './hooks/NotesProvider';
import { PerformancesProvider, type Performance } from './hooks/Performances';
import { TakeSoundsProvider } from './hooks/TakeSounds';
import { soundsNamed } from './desks/take/document';
import { parseMetadata } from './mei/insertMetadata';
import { takeSource } from './mei/take';
import { checkPerformance } from './alignment/mlign';
import { ZoomContext } from './hooks/ZoomProvider';
import { CallSelectionProvider } from './hooks/CallSelection';
import { CallMenuProvider } from './components/CallMenu';
import { WorkDocumentProvider } from './hooks/WorkDocument';
import { ScoreDocumentProvider } from './hooks/ScoreDocument';
import { useLatest } from './hooks/useLatest';
import { ScrollSyncProvider } from './hooks/ScrollSyncProvider';
import { useTimeMapping } from './hooks/useTimeMapping';
import { PlaybackProvider } from './hooks/PlaybackProvider';
import { PinchZoomHandler } from './hooks/usePinchZoom';
import { DeskToolbarProvider } from './components/DeskToolbar';
import { DeskErrorBoundary } from './components/DeskErrorBoundary';
import { EditorHotkeys } from './components/EditorHotkeys';
import { SampleLoadingNotice } from './components/SampleLoading';
import { EditorAppBar } from './components/toolbar/EditorAppBar';
import { FollowPlayback } from './components/FollowPlayback';
import { AspectSelect } from './components/AspectSelect';
import { RemarkLane } from './desks/describe/lane/RemarkLane';
import { desksOf } from './desks/describe/lane/remarking';
import { StartScreen } from './components/StartScreen';
import { LoadingScreen } from './components/LoadingScreen';
import { useEditorFit } from './hooks/useEditorFit';
import { asMSM } from './fitting/asMSM';
import type { Alignment } from './fitting/alignment';
import { getInstructions, isScope } from './fitting/instructions/index';
import type { Transformer } from './fitting/transformers/Transformer';
import {
    initialHistory,
    metadataOf,
    partNamesOf,
    workHistoryReducer,
    type Secondary,
    type WorkHistoryAction,
} from './model/workReducer';
import { buildWorkArchive } from './model/exportWork';
import { parseWorkFile, sourcesOf, type Call, type WorkFile } from './model/Work';
import { callAddress, callAt, missedAddress } from './model/callAddress';
import { publishedUrl } from './model/published';
import { planOpen } from './model/openFiles';
import { EditingContext } from './hooks/Editing';
import { ViewerAddress } from './components/ViewerAddress';
import { ViewHistory, type View } from './components/ViewHistory';
import { RevealCall } from './components/RevealCall';
import { RevealNote } from './components/RevealNote';
import { FollowBackProvider, type Followed } from './hooks/FollowBack';
import { documentSlug, downloadAsFile } from './utils/utils';

/** A `history.state` that `ViewHistory` wrote, rather than none or what another page left. */
const isView = (state: unknown): state is View => {
    if (typeof state !== 'object' || state === null) return false;
    const { desk, scope, calls } = state as Partial<Record<keyof View, unknown>>;
    return (
        typeof desk === 'string' &&
        isScope(scope) &&
        Array.isArray(calls) &&
        calls.every((id) => typeof id === 'string')
    );
};

/** Where the viewer opens, and goes back to: the desk most of the reconstruction was made on. */
const VIEWER_DESK = 'tempo';

/** The desk the viewer follows a note back to, by the key the registry selects it under. */
const BASE_TEXT = 'Base Text';

/** Every edit refused: what the viewer's document is dispatched through. Opening one is not an edit. */
const opensOnly =
    (dispatch: (action: WorkHistoryAction) => void) =>
    (action: WorkHistoryAction): void => {
        if (action.type === 'load') dispatch(action);
    };

interface AppProps {
    /**
     * `edit` for the editor at `/editor`, `view` for the viewer at every other path.
     *
     * One component for both, because the viewer is the editor's desks with editing taken away
     * — see `hooks/Editing.tsx`. What differs is here: the viewer opens the published
     * reconstruction itself rather than asking for a file, offers no desk that is the editor's
     * alone, and refuses every edit to the document.
     */
    mode?: 'edit' | 'view';
}

/**
 * The editor, and the viewer.
 *
 * Each desk plots what the recording did in one dimension and turns a gesture on that plot into a
 * transformer call. Below them sits the chain in `src/fitting/`, which runs in a worker over a
 * document that is a `WorkFile`: a flat list of calls.
 *
 * The document itself lives in `workReducer`, so the rules about it are testable without React.
 * Every desk reaches it through `useWorkDocument`, so the aspect registry has no exceptions
 * rendered by name out of a branch here.
 */
export const App = ({ mode = 'edit' }: AppProps) => {
    const editable = mode === 'edit';

    // Named `workHistory`, not `history`: the global of that name is what `pushState` below is
    // reached through, and shadowing it here made an undo stack look like a browser one.
    const [workHistory, dispatch] = useReducer(workHistoryReducer, undefined, () =>
        initialHistory(),
    );
    const work = workHistory.present;

    /**
     * What the document is edited through: `dispatch` in the editor, and in the viewer a dispatch
     * that refuses everything but opening. Every gesture a desk withholds in the viewer is also
     * refused here, so one it forgot to withhold edits nothing.
     */
    const edit = useMemo(() => (editable ? dispatch : opensOnly(dispatch)), [editable]);

    const [pristine, setPristine] = useState<Alignment | null>(null);
    const [mei, setMEI] = useState<string>();
    const [performances, setPerformances] = useState<readonly Performance[]>([]);
    /** The voices of the take desk's takes, by the file name their `Take` calls give them. */
    const [takeSounds, setTakeSounds] = useState<ReadonlyMap<string, Uint8Array>>(() => new Map());
    /**
     * What the snackbar says, and how gravely. Nearly everything raised here went wrong; a link
     * that names no call did not, and reads as news rather than as a fault.
     */
    const [message, setMessage] = useState<{ text: string; severity: 'error' | 'info' }>();

    const [selectedDesk, setSelectedDesk] = useState<string>(editable ? 'metadata' : VIEWER_DESK);
    /** Why the viewer has nothing to show, where fetching the published reconstruction failed. */
    const [loadError, setLoadError] = useState<string>();
    /** The call last opened, for the desk to scroll to — see `RevealCall`. */
    const [opened, setOpened] = useState<{ id: string } | null>(null);
    /** The notes last followed back to Base Text, for it to scroll to and mark — see `RevealNote`. */
    const [followed, setFollowed] = useState<Followed | null>(null);
    const [scope, setScope] = useState<'global' | number>('global');
    const [activeCallIds, setActiveCallIds] = useState<Set<string>>(new Set());
    /**
     * The remark taken in hand in the lane under the desks (`RemarkLane`): what A adds the
     * selection to. Here rather than in the lane, so that the aspect menu can mark the desks
     * whose calls it points to.
     */
    const [remarkInHand, setRemarkInHand] = useState<string | null>(null);
    const [stretchX, setStretchX] = useState<number>(20);

    /**
     * The desk row's node, held in state rather than a ref.
     *
     * A desk portals its own controls into it (`DeskToolbar`). A ref cannot serve that: on the
     * commit where the bar and the desk first render together it is still null, so every desk's
     * toolbar would mount into `document.body` and move to the bar on a later render. A callback
     * ref into state re-renders when the node attaches.
     *
     * The target must hold nothing React owns. React places a child by finding the next host
     * sibling it tracks and calling `insertBefore`; among children that all arrived through
     * portals there is none, so it appends instead, and anything rendered into the target would
     * land after every desk's controls.
     */
    const [deskRow, setDeskRow] = useState<HTMLDivElement | null>(null);
    const [deskSettings, setDeskSettings] = useState<HTMLSpanElement | null>(null);

    /**
     * The document as it was last written out, and the hidden input Open reaches through.
     *
     * Dirtiness is `work !== savedWork`, by reference. Sound because `workHistoryReducer` hands
     * back the state it was given when an edit changed nothing, because `load` stores the very
     * object it dispatched, and because undo and redo step between objects the history already
     * holds, so saving, undoing and redoing back lands on the saved reference again.
     */
    const [savedWork, setSavedWork] = useState<WorkFile>(() => workHistory.present);
    const fileInputRef = useRef<HTMLInputElement>(null);

    /**
     * The desk currently open, the hold-out its residual must be derived with, and whether it is
     * handed the document as its own call found it.
     *
     * Both are correctness requirements rather than preferences — see `DeskSwitch.tsx`. Reading
     * them here, from the registry, is what saves each desk from having to remember its own.
     */
    const deskEntry = useMemo(
        () =>
            correspondingDesks.find(
                (entry) => entry.displayName === selectedDesk || entry.aspect === selectedDesk,
            ),
        [selectedDesk],
    );

    const { result, mpm, found, alignment, corrected, chosen, residual, pending, problems, error } = useEditorFit({
        work,
        pristine,
        holdOut: deskEntry?.holdOut,
        keep: PLOTTED_INPUTS,
        input: deskEntry?.plotsInput ? deskEntry.transformerName : undefined,
    });

    /**
     * What a desk answers `unavailable` against — see `DeskSwitch.tsx`.
     *
     * The two recording counts come off the alignment as *loaded*, never off the fitted one:
     * `MakeChoice` discards the variants it did not prefer, so the chain's output reports a
     * single reading once a choice has been made, and Base Text would take itself away as soon
     * as it had been used.
     *
     * The tempo and unchosen counts come off the last *finished* fit, which `useEditorFit` leaves
     * standing while the next runs, so a refit does not grey a desk out on its way to the same
     * answer. They have to: a `<tempo>` is something the chain writes, and whether `MakeChoice`
     * has collapsed the readings is not something the loaded alignment can know.
     */
    const documentFacts = useMemo<DocumentFacts>(
        () => ({
            readings: pristine?.sources().size ?? 0,
            aligned: pristine?.allNotes.length ?? 0,
            tempos: mpm ? getInstructions(mpm, 'tempo').length : 0,
            unchosen: alignment?.unchosenNotes() ?? 0,
        }),
        [pristine, mpm, alignment],
    );

    /**
     * What the last fit had to say, raised as a message.
     *
     * Adjusted during render against the last one seen, rather than from an effect, which would
     * cost a second render of the whole editor per problem reported. The message stays state
     * because it is not purely derived: a failed load writes one too, and dismissing clears it.
     *
     * Each problem once: `validate` reports one per call, and a chain refused for a transformer
     * fifty calls require says the same thing fifty times.
     */
    const fitMessage = problems ? [...new Set(problems)].join('\n') : (error ?? undefined);
    const [reportedFitMessage, setReportedFitMessage] = useState(fitMessage);
    if (fitMessage !== reportedFitMessage) {
        setReportedFitMessage(fitMessage);
        if (fitMessage) setMessage({ text: fitMessage, severity: 'error' });
    }

    /**
     * The message last raised, held through the snackbar's exit, so that it fades out as it was
     * rather than emptied and in the colour an `Alert` with no severity takes. Likewise adjusted
     * during render.
     */
    const [shownMessage, setShownMessage] = useState(message);
    if (message !== undefined && message !== shownMessage) setShownMessage(message);

    /**
     * The MEI, and the alignment read out of it.
     *
     * Called on open and again whenever the alignment desk commits — which is why it takes the
     * content rather than reading state, and why nothing here resets the scope: a rewritten
     * `<performance>` is the same score.
     */
    const readMei = useCallback((content: string) => {
        setMEI(content);
        // The reading that was played, which is the one verovio engraves and the one every
        // `<when>` points into; see `performanceReading`.
        const movement = convertMeiToMsm(performanceReading(content))[0];
        if (!movement) {
            setMessage({ text: 'The MEI holds no convertible movement.', severity: 'error' });
            return;
        }
        setPristine(asMSM(content, movement.msm, movement.graces));
    }, []);

    const loadMei = useCallback(
        (content: string) => {
            readMei(content);
            // A new score has new part indices, and the scope picker is a `Select`: left holding
            // a part the score does not have, it renders blank and warns.
            setScope('global');
            // And a new score is not the one the takes in hand were played from, nor hummed along with.
            setPerformances([]);
            setTakeSounds(new Map());
            // A score with no recording aligned into it has nothing for any other desk to draw:
            // every one of them plots what the performance did, and there is no performance yet.
            // So it opens where the work actually starts.
            if (editable && !content.includes('<when')) setSelectedDesk('alignment');
        },
        [readMei, editable],
    );

    /**
     * Say that an address names no call, and put the URL back to citing what is on screen: the
     * call still selected, or nothing.
     *
     * Left in place, the address would stand in the bar naming nothing while the desk showed
     * something else, and a reader copying it to cite what they see would cite neither.
     * `replaceState`, because the address was never a place.
     */
    const missedLink = useCallback(
        (address: string, calls: readonly Call[], selected: ReadonlySet<string>) => {
            setMessage({ text: missedAddress(address, calls), severity: 'info' });
            const [only] = selected;
            const shown =
                selected.size === 1 && only !== undefined
                    ? '#' + callAddress(only, calls.map((call) => call.id))
                    : '';
            window.history.replaceState(
                window.history.state,
                '',
                window.location.pathname + window.location.search + shown,
            );
        },
        [],
    );

    /**
     * Open the desk a call was made on, put its scope on the picker, and select it. Where no desk
     * makes it, it is still selected: the markup desk, or whichever is open, shows what it wrote.
     */
    const openCall = useCallback(
        (call: Call) => {
            const desk = deskOfCall(call.name, editable);
            if (desk) setSelectedDesk(desk);
            const { scope } = call.options;
            if (isScope(scope)) setScope(scope);
            setActiveCallIds(new Set([call.id]));
            setOpened({ id: call.id });
        },
        [editable],
    );

    const loadWork = useCallback(
        (loaded: WorkFile) => {
            dispatch({ type: 'load', work: loaded });
            setSavedWork(loaded);

            setMessage(undefined);

            // A link into a call opens it, and this is the moment that can be decided: the
            // document is in hand and the URL has not moved. Nothing of this document is
            // selected yet, so a link that names no call leaves no address behind.
            const address = window.location.hash.slice(1);
            const match = callAt(address, loaded.provenance);
            if (match) openCall(match);
            else if (address) missedLink(address, loaded.provenance, new Set());
        },
        [openCall, missedLink],
    );

    const loadWorkFromJson = useCallback(
        (content: string) => {
            try {
                loadWork(parseWorkFile(content));
            } catch (reason) {
                setMessage({
                    text: reason instanceof Error ? reason.message : String(reason),
                    severity: 'error',
                });
            }
        },
        [loadWork],
    );

    /**
     * The viewer's document: the reconstruction as welte225.org publishes it, which is the only
     * copy. The MEI and the chain are all a run needs, as they are all opening an archive reads;
     * the published MPM and score are what the chain makes of them, and are made again here.
     */
    useEffect(() => {
        if (editable) return;
        let cancelled = false;

        const text = async (url: string) => {
            const response = await fetch(url);
            if (!response.ok)
                throw new Error(`${url}: ${String(response.status)} ${response.statusText}`);
            return response.text();
        };

        Promise.all([text(publishedUrl('mei')), text(publishedUrl('work'))])
            .then(([meiText, workText]) => {
                if (cancelled) return;
                loadMei(meiText);
                loadWorkFromJson(workText);
            })
            .catch((reason: unknown) => {
                if (cancelled) return;
                setLoadError(
                    `The reconstruction could not be fetched from welte225.org. ${
                        reason instanceof Error ? reason.message : String(reason)
                    }`,
                );
            });

        return () => {
            cancelled = true;
        };
    }, [editable, loadMei, loadWorkFromJson]);

    const handleOpenMei = useCallback(
        async (file: File) => {
            loadMei(await file.text());
            document.title = `${file.name} - MPM Desk`;
        },
        [loadMei],
    );

    /**
     * A performance, read and kept as it arrived.
     *
     * The bytes as well as the parse: the aligner works on the parse, the archive stores the
     * bytes, and `midifile-ts` reads a file without writing one back.
     *
     * The `@source` is `#take-` and the file's stem, or the source the file names itself, which a
     * piano-roll scan does (see `takeSource`). Minted here rather than in the desk because it must
     * be unique against the takes already in hand, which is what this holds.
     */
    const readPerformance = useCallback(
        async (file: File): Promise<Performance | undefined> => {
            const buffer = await file.arrayBuffer();
            const problem = checkPerformance(buffer);
            if (problem) {
                setMessage({ text: problem, severity: 'error' });
                return undefined;
            }

            let midi: MidiFile;
            try {
                midi = read(buffer);
            } catch {
                setMessage({ text: `${file.name} could not be read as MIDI.`, severity: 'error' });
                return undefined;
            }

            const stem = file.name.replace(/\.[^.]+$/, '');
            return { source: takeSource(parseMetadata(midi).source ?? stem), name: file.name, midi, bytes: new Uint8Array(buffer) };
        },
        [],
    );

    const addPerformance = useCallback((performance: Performance) => {
        setPerformances((current) => {
            // By file name, because that is what the archive stores it under: a second take of
            // the same name would replace the first in the zip and leave its `AlignSource` call naming
            // a file that holds somebody else's playing.
            if (current.some((held) => held.name === performance.name)) {
                setMessage({ text: `${performance.name} is already open.`, severity: 'error' });
                return current;
            }
            return [...current, performance];
        });
    }, []);

    const handleOpenMidi = useCallback(
        async (file: File) => {
            const performance = await readPerformance(file);
            if (performance) addPerformance(performance);
            return performance ?? undefined;
        },
        [readPerformance, addPerformance],
    );

    const handleOpenZip = useCallback(
        async (file: File) => {
            const zip = await JSZip.loadAsync(file);
            const meiFile = zip.file('transcription.mei');
            const jsonFile = zip.file('work.json');
            // Read before the MEI is: `loadMei` empties the takes, because opening a score is
            // opening a different piece, and an archive's takes are that score's own.
            const midiFiles = zip.file(/^recordings\//);
            const takeFiles = zip.file(/^takes\/[^/]+\.wav$/);

            if (meiFile) {
                loadMei(await meiFile.async('string'));
                document.title = `${file.name} - MPM Desk`;
            }
            if (jsonFile) loadWorkFromJson(await jsonFile.async('string'));

            for (const entry of midiFiles) {
                const bytes = await entry.async('uint8array');
                const name = entry.name.replace(/^recordings\//, '');
                const midi = read(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
                const stem = name.replace(/\.[^.]+$/, '');
                addPerformance({ source: takeSource(parseMetadata(midi).source ?? stem), name, midi, bytes });
            }
            const voices = await Promise.all(
                takeFiles.map(async (entry) => [entry.name.replace(/^takes\//, ''), await entry.async('uint8array')] as const),
            );
            if (voices.length > 0) setTakeSounds(new Map(voices));
        },
        [loadMei, loadWorkFromJson, addPerformance],
    );

    /**
     * Open what was picked: a project zip, or the files a project is made of — a score, the work
     * JSON made against it, recordings of it — in any combination `planOpen` accepts.
     *
     * The work is parsed before the score is loaded, so that a JSON which is not a work refuses
     * the pair instead of opening the score under whatever chain was there before. The
     * recordings are added after it, because loading a score empties the takes.
     */
    const handleOpenFiles = useCallback(
        async (files: readonly File[]) => {
            // Whatever was said about the last attempt is not about this one. On the start
            // screen especially, where it stands until it is replaced.
            setMessage(undefined);

            const plan = planOpen(files, mei !== undefined);
            // An unrecognised suffix must say so, or it is indistinguishable from a file that
            // failed to parse.
            if ('problem' in plan) {
                setMessage({ text: plan.problem, severity: 'error' });
                return;
            }
            if (plan.zip) {
                await handleOpenZip(plan.zip);
                return;
            }

            let loaded: WorkFile | undefined;
            if (plan.work) {
                try {
                    loaded = parseWorkFile(await plan.work.text());
                } catch (reason) {
                    setMessage({
                        text: `${plan.work.name}: ${reason instanceof Error ? reason.message : String(reason)}`,
                        severity: 'error',
                    });
                    return;
                }
            }

            if (plan.mei) await handleOpenMei(plan.mei);
            if (loaded) loadWork(loaded);
            for (const recording of plan.recordings) await handleOpenMidi(recording);
        },
        [mei, handleOpenZip, handleOpenMei, loadWork, handleOpenMidi],
    );

    /** Opens the picker below. */
    const openFilePicker = useCallback(() => fileInputRef.current?.click(), []);

    /**
     * What a desk's gesture becomes.
     *
     * A desk hands over a constructed `Transformer` and only its three data fields are kept: a
     * call is a name, an id and its options.
     *
     * Here rather than on `useWorkDocument` because it is two things at once. The document gains
     * a call, and that call becomes the selection, which is `CallSelection`'s half.
     */
    const addTransformer = useCallback((transformer: Transformer) => {
        const call = {
            id: transformer.id,
            name: transformer.name,
            options: transformer.options as Record<string, unknown>,
        };
        edit({ type: 'add-call', call });
        if (editable) setActiveCallIds(new Set([call.id]));
    }, [edit, editable]);

    const removeCalls = useCallback(
        (ids: readonly string[]) => {
            edit({ type: 'remove-calls', ids });
        },
        [edit],
    );

    const setSecondary = useCallback<React.Dispatch<React.SetStateAction<SecondaryData>>>(
        (update) => {
            // The bag is `Record<string, unknown>` to the document and typed per desk to the
            // desks — deliberately both, because `Work.ts` says nothing outside a desk may
            // depend on its shape. This is that boundary, and the only place it is crossed.
            edit({
                type: 'set-secondary',
                update:
                    typeof update === 'function'
                        ? (previous: Secondary) => update(previous as SecondaryData) as Secondary
                        : (update as Secondary),
            });
        },
        [edit],
    );

    /**
     * Per-desk working state, defaulted.
     *
     * Memoised rather than left as a bare expression: `?? {}` builds a fresh object on every
     * render for a document with no secondary state, which is most of them. It sits in
     * `deskProps`, so all thirteen desks would take a prop that never compares equal, and the
     * save below depends on it.
     */
    const secondary = useMemo(() => (work.secondary ?? {}) as SecondaryData, [work.secondary]);

    /** Title and author, read off the chain's own `InsertMetadata` call — see `workReducer`. */
    const metadata = useMemo(() => metadataOf(work), [work]);

    /**
     * Which reading the chain prefers, as the `@source` a `MakeChoice` named — which is also what
     * the MEI's `<recording>` elements carry, so verovio's `performanceRecording` takes it as is.
     */
    const recording = useMemo(() => sourcesOf(work.provenance)[0] ?? '', [work.provenance]);

    /** What to call each part, read off the chain's own `ProcessVoices` call — likewise. */
    const partNames = useMemo(() => partNamesOf(work), [work]);

    /**
     * The score the performance is rendered against: the alignment's score half, never the raw
     * conversion.
     *
     * The two diverge as soon as a layout combines two voices into one part. The chain fits
     * against the alignment and the MPM's parts are numbered from it, so a score numbered from
     * the MEI's staves would send a part-local instruction to whichever part happened to carry
     * that number, or to none.
     *
     * It also makes a named part safe. espressivo derives a program change from a part's `@name`
     * by *fuzzy* match unless the part carries a `<programChangeMap>` ("melody" renders as GM 53,
     * Voice Oohs). The raw conversion has no such map; `Alignment.build` writes one per part.
     */
    const scoreMsm = useMemo(
        () => alignment?.serializeScore(partNames) ?? '',
        [alignment, partNames],
    );

    const dirty = work !== savedWork;

    /**
     * What to call the archive. The slug itself is `documentSlug`, shared with the markup desk's
     * MIDI render — the two files are the same document under two extensions, and the reasoning
     * about a title that is prose belongs in one place.
     */
    const archiveName = useMemo(() => `${documentSlug(metadata.title)}.zip`, [metadata.title]);

    /**
     * Save, which is a download: the archive Open reads back, whose first four files welte225.org
     * publishes.
     *
     * `buildWorkArchive` is the pure, tested half. This is the rest: the download itself, and
     * noticing that the document on disk is now this one.
     *
     * Here rather than in the toolbar because the shortcut calls it too, from a different
     * subtree.
     */
    const handleSave = useCallback(async () => {
        if (!mei || !mpm || !alignment || !result) return;

        const archive = await buildWorkArchive({
            mei,
            msm: alignment,
            mpm,
            scoreMsm,
            calls: work.provenance,
            outcomes: result.outcomes,
            metadata,
            // The same boundary `setSecondary` crosses in the other direction, and the only
            // other place it is crossed: the bag is typed per desk here and opaque to the
            // document, because nothing outside a desk may depend on its shape.
            secondary: secondary as WorkFile['secondary'],
            recordings: performances.map(({ name, bytes }) => ({ name, bytes })),
            // The voices the takes in the document name, and no others: one whose take has been
            // taken out is no evidence of anything the document says.
            takes: [...soundsNamed(work.provenance)].flatMap((name) => {
                const bytes = takeSounds.get(name);
                return bytes ? [{ name, bytes }] : [];
            }),
        });

        downloadAsFile(archive, archiveName, 'application/zip');
        setSavedWork(work);
    }, [
        mei,
        mpm,
        alignment,
        result,
        scoreMsm,
        work,
        metadata,
        secondary,
        archiveName,
        performances,
        takeSounds,
    ]);

    const saveWork = useCallback(() => void handleSave(), [handleSave]);

    const callsRef = useLatest(work.provenance);
    const selectedDeskRef = useLatest(selectedDesk);

    /**
     * Switch to the desk that made a call, put the scope on it, and name it in the hash.
     *
     * A new history entry wherever that takes the reader somewhere else, so that Back returns to
     * where they came from: another call, or another desk. The hash alone does not say so, since
     * in the viewer it already names the call selected, and the markup desk is where a selected
     * call's line is clicked. `ViewHistory` records the view into each entry.
     */
    const focusCall = useCallback(
        (id: string) => {
            const calls = callsRef.current;
            const call = calls.find((entry) => entry.id === id);
            if (!call) return;

            const address = callAddress(
                call.id,
                calls.map((entry) => entry.id),
            );
            const here = selectedDeskRef.current;
            const moves =
                window.location.hash.slice(1) !== address ||
                (deskOfCall(call.name, editable) ?? here) !== here;

            openCall(call);
            if (moves) window.history.pushState(null, '', '#' + address);
        },
        [callsRef, selectedDeskRef, openCall, editable],
    );

    /**
     * Open Base Text at notes clicked on another desk of the viewer, and mark them there. A new
     * history entry, as `focusCall` makes, so that Back returns to the desk the note was clicked
     * on; `ViewHistory` records the view into it.
     */
    const followToBaseText = useCallback((notes: Followed) => {
        setFollowed({ notes: notes.notes, date: notes.date });
        setSelectedDesk(BASE_TEXT);
        window.history.pushState(null, '');
    }, []);

    /**
     * Open the markup desk at a call, selected, so that its lines are marked and scrolled to. A
     * new history entry, as `followToBaseText` makes.
     */
    const showInMarkup = useCallback((id: string) => {
        setActiveCallIds(new Set([id]));
        setSelectedDesk('markup');
        window.history.pushState(null, '');
    }, []);

    /**
     * Back and Forward: put back the desk, scope and selection the entry was left on, where
     * `ViewHistory` recorded them. An entry that holds none is the hash's to answer, below: one
     * an address was typed into, or one left while the piece played.
     *
     * The calls are those the document still holds, and one call is revealed as an opened one
     * is. The desk is put back only where the registry still has it; a desk the mode does not
     * offer is taken off below as any other is.
     */
    const onPopState = useEffectEvent(() => {
        const state: unknown = window.history.state;
        if (!isView(state)) return;

        if (correspondingDesks.some((entry) => (entry.displayName ?? entry.aspect) === state.desk))
            setSelectedDesk(state.desk);
        setScope(state.scope);
        const calls = state.calls.filter((id) => work.provenance.some((call) => call.id === id));
        setActiveCallIds(new Set(calls));
        setOpened(calls.length === 1 ? { id: calls[0] } : null);
    });

    const onHashChange = useEffectEvent(() => {
        // An entry that holds a view is reached by Back or Forward, which also fire `popstate`,
        // and that has put the view back. A new entry, an address typed or followed, holds none.
        if (isView(window.history.state)) return;

        const hash = window.location.hash.slice(1);
        if (!hash) {
            if (activeCallIds.size > 0) {
                setActiveCallIds(new Set());
                window.history.replaceState(
                    window.history.state,
                    '',
                    window.location.pathname + window.location.search,
                );
            }
            return;
        }
        const match = callAt(hash, work.provenance);
        if (!match) {
            missedLink(hash, work.provenance, activeCallIds);
            return;
        }
        // The call already selected is not opened again, which would take the reader off the
        // desk they went to with it. By what the address names rather than by the selection's
        // id starting with it, which a fragment too short to be an address also does.
        if (activeCallIds.size === 1 && activeCallIds.has(match.id)) return;
        openCall(match);
    });

    useEffect(() => {
        window.addEventListener('popstate', onPopState);
        window.addEventListener('hashchange', onHashChange);
        return () => {
            window.removeEventListener('popstate', onPopState);
            window.removeEventListener('hashchange', onHashChange);
        };
    }, []);

    /**
     * Warn on reload, but only when there is something to lose. Asking unconditionally, straight
     * after a save included, is the fastest way to teach somebody to click through the dialog.
     */
    useEffect(() => {
        if (!dirty) return;

        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            // Safari still wants the legacy assignment.
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', warn);
        return () => {
            window.removeEventListener('beforeunload', warn);
        };
    }, [dirty]);

    const zoomContextValue = useMemo(
        () => ({
            symbolic: { stretchX: stretchX / 200 },
            physical: { stretchX },
            setStretchX,
        }),
        [stretchX],
    );

    const { tickToSeconds, secondsToTick } = useTimeMapping(alignment);

    /** The desks the remark in hand points to calls of, which the aspect menu marks. */
    const desksInHand = useMemo(() => desksOf(work.provenance, remarkInHand), [work.provenance, remarkInHand]);

    const performancesValue = useMemo(
        () => ({ performances, openPerformance: handleOpenMidi }),
        [performances, handleOpenMidi],
    );

    const takeSoundsValue = useMemo(
        () => ({
            sounds: takeSounds,
            putSound: (name: string, bytes: Uint8Array) =>
                setTakeSounds((current) => new Map(current).set(name, bytes)),
        }),
        [takeSounds],
    );

    /**
     * The parts the scope picker offers, ascending.
     *
     * `parts()` is a `Set` built by mapping `allNotes`, which the alignment sorts by *date* — so
     * its order is whichever part enters first, not part order. The scope picker is the one
     * reader that never sorted it.
     */
    const parts = useMemo(
        () =>
            Array.from(alignment?.parts() ?? [])
                .sort((a, b) => a - b)
                .map((part) => ({
                    scope: part,
                    label: partNames.get(part + 1) || `Part ${String(part + 1)}`,
                })),
        [alignment, partNames],
    );

    /**
     * Which scopes the open desk may not write into, and why — see `scopeLock.ts` for the rule and
     * `writes` in `DeskSwitch.tsx` for what each desk puts under it.
     *
     * The editor's only. The lock guards a write, and the viewer makes none: there a part is a
     * place to read one hand alone, and every map of the published reconstruction is global, so
     * locking the parts would leave nothing but the whole to read. A desk on a part draws what
     * that part performs, its own map or the global one (`performedInstructions`).
     */
    const scopeLock = useMemo(
        () =>
            editable && mpm ? lockedScopes(mpm, deskEntry?.writes ?? [], parts) : NO_SCOPE_LOCK,
        [editable, mpm, deskEntry, parts],
    );

    /**
     * Note `xml:id` ⇒ symbolic date, off the score the performance is rendered against.
     *
     * What turns a sounding note back into a place on the timeline: every follow reads it, and a
     * preview's tick range is placed in a rendering through it. Without it playback reports
     * nothing and a ranged preview falls back to the piece whole.
     *
     * Read off the notes, so it follows `MakeChoice`: an id the chain discarded is not reported.
     * The tied principals too, which that score holds and a grace figure sounds.
     */
    const dateByNoteId = useMemo(
        () =>
            new Map(
                [...(alignment?.allNotes ?? []), ...(alignment?.tiedPrincipals ?? [])].map(
                    (note) => [note['xml:id'], note.date],
                ),
            ),
        [alignment],
    );

    if (!mei) {
        if (!editable) return <LoadingScreen error={loadError} />;
        return (
            <StartScreen
                onOpen={(files) => void handleOpenFiles(files)}
                problem={message?.severity === 'error' ? message.text : undefined}
                onDismiss={() => setMessage(undefined)}
            />
        );
    }
    // No `residual` here. A document whose readings still stand side by side has none — and it is
    // exactly the document the reader has to be able to open, because Base Text is where the
    // choice that gives it one is made.
    //
    // A first fit that failed is the load failing: no result is coming, and the snackbar that
    // would have said why is not on this screen.
    if (!alignment || !mpm || !result) {
        return (
            <LoadingScreen
                message={pending ? 'Running the chain' : undefined}
                error={
                    pending || fitMessage === undefined
                        ? undefined
                        : `The chain could not be run.\n${fitMessage}`
                }
            />
        );
    }

    const DeskComponent = deskEntry?.desk;

    /** What the open desk calls itself. */
    const deskName = deskEntry ? (deskEntry.displayName ?? deskEntry.aspect) : selectedDesk;

    // A layout that empties a part leaves the picker holding a scope no note is in, which the
    // `Select` renders blank. Adjusted during render rather than from an effect, as `fitMessage`
    // above is.
    if (scope !== 'global' && !parts.some((part) => part.scope === scope)) {
        setScope('global');
    }

    // And a scope the picker greys out must not be the one the desk is writing into. Greying an
    // option guards the move onto it and nothing else, so a lock coming into force while the
    // picker is already there needs applying here. `holding[0]` is where the map that locked it
    // is. Never in the viewer, which locks nothing.
    if (scopeLock.locked.has(scope)) {
        setScope(scopeLock.holding[0] ?? 'global');
    }

    // A desk the menu greys out must not be the one on screen, or it draws a choice that cannot
    // be made while the row that would take the reader off it is disabled. The alignment desk is
    // where the work starts and is available for every document; the viewer, which has no
    // alignment desk and a document whose work is done, goes back to where it opens. Likewise a
    // desk the viewer's menu does not list.
    if (deskEntry?.unavailable?.(documentFacts) || (!editable && deskEntry?.editOnly)) {
        setSelectedDesk(editable ? 'alignment' : VIEWER_DESK);
    }

    // The notes followed are marked in Base Text for as long as it stays open. Whatever takes the
    // reader elsewhere, the menu, a call, Back, drops them, so that Base Text opened later by any
    // other way neither marks them nor scrolls back to them.
    if (followed && selectedDesk !== BASE_TEXT) setFollowed(null);

    // In the viewer, notes clicked on another desk open Base Text (`followToBaseText`, above),
    // where Base Text can be opened at all. The editor follows nothing: a click on a note there
    // scopes, selects or draws.
    const baseTextOpens =
        !editable &&
        !correspondingDesks
            .find((entry) => (entry.displayName ?? entry.aspect) === BASE_TEXT)
            ?.unavailable?.(documentFacts);

    const deskProps = {
        msm: deskEntry?.plotsCorrected && corrected ? corrected : alignment,
        mpm,
        found,
        chosen,
        residual,
        performanceXml: result.mpm,
        secondary,
        setSecondary,
    };

    return (
        <EditingContext value={editable}>
            <ZoomContext value={zoomContextValue}>
                <div style={{ maxWidth: '100vw' }}>
                    <WorkDocumentProvider history={workHistory} dispatch={edit}>
                        <ScoreDocumentProvider
                            mei={mei}
                            setMei={readMei}
                            recording={recording}
                            pristine={pristine}
                        >
                            <PerformancesProvider value={performancesValue}>
                            <TakeSoundsProvider value={takeSoundsValue}>
                            <PlaybackProvider
                                scoreMsm={scoreMsm}
                                performanceMpm={result.mpm}
                                dateByNoteId={dateByNoteId}
                                canPlay={getInstructions(mpm).length > 0}
                            >
                                <CallSelectionProvider
                                    calls={work.provenance}
                                    outcomes={result.outcomes}
                                    activeCallIds={activeCallIds}
                                    setActiveCallIds={setActiveCallIds}
                                    onRemoveCalls={removeCalls}
                                    focusCall={focusCall}
                                >
                                    <CallMenuProvider
                                        showInMarkup={deskEntry?.aspect === 'markup' ? undefined : showInMarkup}
                                    >
                                    <ScrollSyncProvider
                                        symbolicZoom={zoomContextValue.symbolic.stretchX}
                                        physicalZoom={zoomContextValue.physical.stretchX}
                                        tickToSeconds={tickToSeconds}
                                        secondsToTick={secondsToTick}
                                    >
                                        <EditorAppBar
                                            deskRowRef={setDeskRow}
                                            deskSettingsRef={setDeskSettings}
                                            deskName={deskName}
                                            help={deskEntry?.help}
                                            parts={parts}
                                            scope={scope}
                                            setScope={setScope}
                                            scopeLock={scopeLock}
                                            pending={pending}
                                            dirty={dirty}
                                            canSave={work.provenance.length > 0}
                                            onSave={saveWork}
                                            onOpen={openFilePicker}
                                        />

                                        <EditorHotkeys onSave={saveWork} onOpen={openFilePicker} />

                                        <SampleLoadingNotice />

                                        <FollowBackProvider
                                            follow={baseTextOpens ? followToBaseText : undefined}
                                            followed={followed}
                                        >
                                        {/* The desk, and the aspect menu that floats over it. This box
                                            is the menu's containing block: the menu is `position:
                                            absolute`, so without one `top: 0` resolves against the
                                            page. No desk reserves a gutter for it; the menu collapses
                                            to an icon when it is in the way. */}
                                        <Box sx={{ position: 'relative' }}>
                                            <DeskToolbarProvider target={deskRow} settings={deskSettings}>
                                                <NotesProvider notes={alignment.allNotes}>
                                                    {/* A desk that throws must not take the editor with it:
                                                    the work is unsaved and Save lives in the bar above.
                                                    The open desk is the reset key, so switching away
                                                    from a broken one clears it. */}
                                                    <DeskErrorBoundary resetKey={selectedDesk}>
                                                        <Suspense
                                                            fallback={
                                                                <LoadingScreen message="Opening the desk" />
                                                            }
                                                        >
                                                            {DeskComponent && (
                                                                <DeskComponent
                                                                    {...deskProps}
                                                                    addTransformer={addTransformer}
                                                                    part={scope}
                                                                />
                                                            )}
                                                            {DeskComponent && opened && (
                                                                <RevealCall
                                                                    key={selectedDesk}
                                                                    opened={opened}
                                                                    outcomes={result.outcomes}
                                                                />
                                                            )}
                                                            {DeskComponent && followed && (
                                                                <RevealNote
                                                                    key={selectedDesk}
                                                                    followed={followed}
                                                                />
                                                            )}
                                                        </Suspense>
                                                    </DeskErrorBoundary>
                                                </NotesProvider>
                                            </DeskToolbarProvider>
                                            {/* The remarks, along the foot of the window under
                                                whichever desk is open, and at its time scale; the
                                                describe desk writes them on its own roll. The
                                                editor's alone, as remarks are. */}
                                            {editable && deskEntry?.aspect !== 'describe' && (
                                                <RemarkLane
                                                    inHand={remarkInHand}
                                                    setInHand={setRemarkInHand}
                                                    desk={selectedDesk}
                                                    outcomes={result.outcomes}
                                                    alignment={alignment}
                                                    tickToSeconds={tickToSeconds}
                                                    secondsToTick={secondsToTick}
                                                />
                                            )}

                                            <AspectSelect
                                                selectedDesk={selectedDesk}
                                                setSelectedDesk={setSelectedDesk}
                                                documentFacts={documentFacts}
                                                marked={desksInHand}
                                            />
                                        </Box>
                                        </FollowBackProvider>

                                        <FollowPlayback
                                            mpm={mpm}
                                            signatures={alignment.timeSignatures}
                                        />
                                        <PinchZoomHandler />
                                        {!editable && <ViewerAddress />}
                                        <ViewHistory desk={selectedDesk} scope={scope} />
                                    </ScrollSyncProvider>
                                    </CallMenuProvider>
                                </CallSelectionProvider>
                            </PlaybackProvider>
                            </TakeSoundsProvider>
                            </PerformancesProvider>
                        </ScoreDocumentProvider>
                    </WorkDocumentProvider>

                    {/* Open reaches this through `fileInputRef`. It resets its own value on change,
                        or opening the same file twice in a row fires no `change` event at all. */}
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/xml,.mei,.zip,.json,.mid,.midi"
                        multiple
                        style={{ display: 'none' }}
                        onChange={(event) => {
                            // Copied out first: emptying the value empties the list.
                            const files = [...(event.target.files ?? [])];
                            event.target.value = '';
                            if (files.length > 0) void handleOpenFiles(files);
                        }}
                    />

                    {/* Keyed on what it says, so that a message raised while another is showing
                        gets its own four seconds: the timer starts when the bar opens, and a bar
                        already open would otherwise take the second down with the first. */}
                    <Snackbar
                        key={shownMessage?.text}
                        open={message !== undefined}
                        autoHideDuration={4000}
                        onClose={() => {
                            setMessage(undefined);
                        }}
                    >
                        <Alert
                            onClose={() => {
                                setMessage(undefined);
                            }}
                            severity={shownMessage?.severity}
                            variant="filled"
                            // A cap rather than a share: the snackbar takes its width from what
                            // it holds, so 40% of it squeezed a one-line notice into a column a
                            // word wide and cut it off. `pre-line` keeps a refused chain's
                            // problems one to a line, as they are joined.
                            sx={{ maxWidth: 560, whiteSpace: 'pre-line' }}
                        >
                            {shownMessage?.text}
                        </Alert>
                    </Snackbar>
                </div>
            </ZoomContext>
        </EditingContext>
    );
};
