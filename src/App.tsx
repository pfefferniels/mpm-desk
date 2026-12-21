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
// [knowledge] Keep this registry import at the root: a chain rebuilt before the registry is
// populated silently drops every call it cannot name. The fitting worker imports it too.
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

/** Whether `state` is a view `ViewHistory` wrote. */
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

/** The desk the viewer opens on and falls back to. */
const VIEWER_DESK = 'tempo';

/** The registry key of the desk the viewer follows a note back to. */
const BASE_TEXT = 'Base Text';

/** Returns a dispatch that forwards only `load` actions. */
const opensOnly =
    (dispatch: (action: WorkHistoryAction) => void) =>
    (action: WorkHistoryAction): void => {
        if (action.type === 'load') dispatch(action);
    };

interface AppProps {
    /** `edit` for the editor at `/editor`, `view` for the read-only viewer at every other path. */
    mode?: 'edit' | 'view';
}

/** The editor, and the read-only viewer. */
export const App = ({ mode = 'edit' }: AppProps) => {
    const editable = mode === 'edit';

    // [knowledge] Not named `history`: that would shadow the global `pushState` is called on.
    const [workHistory, dispatch] = useReducer(workHistoryReducer, undefined, () =>
        initialHistory(),
    );
    const work = workHistory.present;

    /** The document's dispatch: `dispatch` in the editor, `load` only in the viewer. */
    const edit = useMemo(() => (editable ? dispatch : opensOnly(dispatch)), [editable]);

    const [pristine, setPristine] = useState<Alignment | null>(null);
    const [mei, setMEI] = useState<string>();
    const [performances, setPerformances] = useState<readonly Performance[]>([]);
    /** The voices of the take desk's takes, by the file name their `Take` calls give them. */
    const [takeSounds, setTakeSounds] = useState<ReadonlyMap<string, Uint8Array>>(() => new Map());
    /** What the snackbar says, and how gravely. */
    const [message, setMessage] = useState<{ text: string; severity: 'error' | 'info' }>();

    const [selectedDesk, setSelectedDesk] = useState<string>(editable ? 'metadata' : VIEWER_DESK);
    /** Why the viewer has nothing to show, where fetching the published reconstruction failed. */
    const [loadError, setLoadError] = useState<string>();
    /** The call last opened, for `RevealCall` to scroll to. */
    const [opened, setOpened] = useState<{ id: string } | null>(null);
    /** The notes last followed back to Base Text, for `RevealNote` to scroll to and mark. */
    const [followed, setFollowed] = useState<Followed | null>(null);
    const [scope, setScope] = useState<'global' | number>('global');
    const [activeCallIds, setActiveCallIds] = useState<Set<string>>(new Set());
    const [stretchX, setStretchX] = useState<number>(20);

    /** The desk row's node, which desks portal their controls into (`DeskToolbar`). */
    // [knowledge] State, not a ref: a ref is still null on the commit that first renders a desk.
    // Render nothing into the node itself: it would land after the portaled controls.
    const [deskRow, setDeskRow] = useState<HTMLDivElement | null>(null);
    const [deskSettings, setDeskSettings] = useState<HTMLSpanElement | null>(null);

    /** The document as last saved; the document is dirty while `work !== savedWork`. */
    // [knowledge] Dirtiness compares references: the reducer must return its input for a no-op
    // edit, and `load`, undo and redo must hand back objects the history already holds.
    const [savedWork, setSavedWork] = useState<WorkFile>(() => workHistory.present);
    const fileInputRef = useRef<HTMLInputElement>(null);

    /** The registry entry of the open desk. */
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

    /** What a desk's `unavailable` is answered against. */
    // [knowledge] Count readings off `pristine`, never the fitted alignment: once `MakeChoice` has
    // collapsed the readings, Base Text would disable itself.
    const documentFacts = useMemo<DocumentFacts>(
        () => ({
            readings: pristine?.sources().size ?? 0,
            aligned: pristine?.allNotes.length ?? 0,
            tempos: mpm ? getInstructions(mpm, 'tempo').length : 0,
            unchosen: alignment?.unchosenNotes() ?? 0,
        }),
        [pristine, mpm, alignment],
    );

    /** The last fit's problems, each once, raised as a message when they change. */
    const fitMessage = problems ? [...new Set(problems)].join('\n') : (error ?? undefined);
    const [reportedFitMessage, setReportedFitMessage] = useState(fitMessage);
    if (fitMessage !== reportedFitMessage) {
        setReportedFitMessage(fitMessage);
        if (fitMessage) setMessage({ text: fitMessage, severity: 'error' });
    }

    /** The message last raised, kept through the snackbar's exit so it fades out unchanged. */
    const [shownMessage, setShownMessage] = useState(message);
    if (message !== undefined && message !== shownMessage) setShownMessage(message);

    /** Reads the MEI and its alignment; the alignment desk calls it again on each commit. */
    const readMei = useCallback((content: string) => {
        setMEI(content);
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
            // The scope picker is a `Select`: a part the new score lacks renders blank.
            setScope('global');
            setPerformances([]);
            setTakeSounds(new Map());
            // Without a `<when>`, no other desk has anything to plot.
            if (editable && !content.includes('<when')) setSelectedDesk('alignment');
        },
        [readMei, editable],
    );

    /** Reports that `address` names no call, and resets the hash to the selected call, if one. */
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

    /** Selects a call, opening the desk and scope it was made on where there is one. */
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

            // A link into a call opens it here, while the URL still names it.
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

    /** In the viewer, opens the published MEI and chain and fits the chain again. */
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
     * Reads a MIDI take, keeping its bytes for the archive, or reports why it cannot.
     *
     * Its `@source` is the one the file names, else `#take-` and the file's stem.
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
            // By file name, which the archive stores takes under: a second would replace the first.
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
            // Added after the MEI below, because `loadMei` empties the takes.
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
     * Opens a project zip, or a score, work JSON and recordings in any combination `planOpen`
     * accepts.
     *
     * A JSON that is not a work refuses the whole set before the score is loaded.
     */
    const handleOpenFiles = useCallback(
        async (files: readonly File[]) => {
            setMessage(undefined);

            const plan = planOpen(files, mei !== undefined);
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

    /** Adds a desk's transformer to the document as a call, and selects it in the editor. */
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
            // The bag is opaque to the document and typed per desk; this cast is that boundary.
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

    /** Per-desk working state, defaulted; memoised so that `{}` keeps one identity. */
    const secondary = useMemo(() => (work.secondary ?? {}) as SecondaryData, [work.secondary]);

    /** Title and author, from the chain's `InsertMetadata` call. */
    const metadata = useMemo(() => metadataOf(work), [work]);

    /** The preferred reading's `@source`, as `MakeChoice` names it and `<recording>` carries it. */
    const recording = useMemo(() => sourcesOf(work.provenance)[0] ?? '', [work.provenance]);

    /** Part names, from the chain's `ProcessVoices` call. */
    const partNames = useMemo(() => partNamesOf(work), [work]);

    // [knowledge] Never the raw conversion: its parts can be numbered unlike the MPM's, and it
    // lacks the `<programChangeMap>` that stops espressivo guessing a program from `@name`.
    // the `<programChangeMap>` that stops espressivo guessing a program from a part's `@name`.
    const scoreMsm = useMemo(
        () => alignment?.serializeScore(partNames) ?? '',
        [alignment, partNames],
    );

    const dirty = work !== savedWork;

    /**
    /** The archive's file name. */
    const archiveName = useMemo(() => `${documentSlug(metadata.title)}.zip`, [metadata.title]);

    /** Downloads the archive Open reads back, and marks the document saved. */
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
            secondary: secondary as WorkFile['secondary'],
            recordings: performances.map(({ name, bytes }) => ({ name, bytes })),
            // Only the voices of takes still in the document.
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
     * Opens the desk and scope a call was made on, selects it, and names it in the hash.
     *
     * Pushes a history entry when that moves the reader to another call or desk.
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

    /** Opens Base Text at notes clicked on another desk and marks them, in a new history entry. */
    const followToBaseText = useCallback((notes: Followed) => {
        setFollowed({ notes: notes.notes, date: notes.date });
        setSelectedDesk(BASE_TEXT);
        window.history.pushState(null, '');
    }, []);

    /** Opens the markup desk with a call selected, in a new history entry. */
    const showInMarkup = useCallback((id: string) => {
        setActiveCallIds(new Set([id]));
        setSelectedDesk('markup');
        window.history.pushState(null, '');
    }, []);

    /**
     * Restores the desk, scope and selection `ViewHistory` recorded in the entry reached, dropping
     * calls the document no longer holds. An entry without a view is left to `onHashChange`.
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
        // Back and Forward also fire `popstate`, which has restored this entry's view.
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
        // The selected call is not reopened, which would move the reader off their desk.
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

    /** Warns on reload while there are unsaved changes. */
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

    /** The parts the scope picker offers, ascending. */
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

    /** The scopes the open desk may not write into, and why; the viewer locks none. */
    const scopeLock = useMemo(
        () =>
            editable && mpm ? lockedScopes(mpm, deskEntry?.writes ?? [], parts) : NO_SCOPE_LOCK,
        [editable, mpm, deskEntry, parts],
    );

    /**
     * Note `xml:id` ⇒ symbolic date, off the score the performance is rendered against.
     *
     * Includes tied principals and omits notes `MakeChoice` discarded.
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
    // No `residual` check: a document whose readings still stand side by side has none, and Base
    // Text, where the choice is made, must open it. A failed first fit is a failed load.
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

    // A layout that empties a part can leave the scope on a part no note is in.
    if (scope !== 'global' && !parts.some((part) => part.scope === scope)) {
        setScope('global');
    }

    // Greying an option guards only the move onto it, so a newly locked scope is left here.
    if (scopeLock.locked.has(scope)) {
        setScope(scopeLock.holding[0] ?? 'global');
    }

    // A desk the menu greys out or does not list must not stay on screen.
    if (deskEntry?.unavailable?.(documentFacts) || (!editable && deskEntry?.editOnly)) {
        setSelectedDesk(editable ? 'alignment' : VIEWER_DESK);
    }

    // Followed notes stay marked only while Base Text is open.
    if (followed && selectedDesk !== BASE_TEXT) setFollowed(null);

    // The viewer follows clicked notes to Base Text; the editor follows nothing.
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
                                        {/* The containing block of the floating aspect menu. */}
                                        <Box sx={{ position: 'relative' }}>
                                            <DeskToolbarProvider target={deskRow} settings={deskSettings}>
                                                <NotesProvider notes={alignment.allNotes}>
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
                                            <AspectSelect
                                                selectedDesk={selectedDesk}
                                                setSelectedDesk={setSelectedDesk}
                                                documentFacts={documentFacts}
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

                    {/* Emptied on change, so reopening the same file fires `change` again. */}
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

                    {/* Keyed on its text, so a new message gets its own timer. */}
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
                            // `pre-line` keeps a refused chain's problems one per line.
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
