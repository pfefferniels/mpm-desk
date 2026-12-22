import { Suspense, useMemo, useRef, useState } from 'react';
import { Box } from '@mui/material';
import type { DeskProps } from './desks/DeskProps';
import { lockedScopes, NO_SCOPE_LOCK } from './desks/scopeLock';
import { deskAt } from './desks/DeskSwitch';
import { getInstructions } from './fitting/instructions/index';
import { NotesProvider } from './hooks/NotesProvider';
import { PerformancesProvider } from './hooks/Performances';
import { TakeSoundsProvider } from './hooks/TakeSounds';
import { ZoomContext } from './hooks/ZoomProvider';
import { CallSelectionProvider } from './hooks/CallSelection';
import { CallMenuProvider } from './components/CallMenu';
import { WorkDocumentProvider } from './hooks/WorkDocument';
import { ScoreDocumentProvider } from './hooks/ScoreDocument';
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
import { useResidual } from './hooks/useEditorFit';
import { EditingContext } from './hooks/Editing';
import { ViewerAddress } from './components/ViewerAddress';
import { ViewHistory } from './components/ViewHistory';
import { RevealCall } from './components/RevealCall';
import { RevealNote } from './components/RevealNote';
import { FollowBackProvider } from './hooks/FollowBack';
import { Notice, type Message } from './app/Notice';
import { useDocument } from './app/useDocument';
import { useProject } from './app/useProject';
import { BASE_TEXT, useView, VIEWER_DESK } from './app/useView';

interface AppProps {
    /** `edit` for the editor at `/editor`, `view` for the read-only viewer at every other path. */
    mode?: 'edit' | 'view';
}

/** The editor, and the read-only viewer. */
export const App = ({ mode = 'edit' }: AppProps) => {
    const editable = mode === 'edit';

    const [message, notify] = useState<Message>();
    const doc = useDocument(editable);
    const view = useView(editable, doc.work.provenance, notify);
    const project = useProject({
        editable,
        doc,
        notify,
        onOpenScore: view.scoreOpened,
        onOpenWork: view.workOpened,
    });
    const { work, addCall: addToWork } = doc;
    const { desk, scope, setScope, select } = view;
    const { fit, parts, facts } = project;
    const { result, mpm, alignment } = fit;

    /** The registry entry of the open desk. */
    const deskEntry = deskAt(desk);
    const residual = useResidual(alignment, mpm, deskEntry?.holdOut);

    /** The scopes the open desk may not write into, and why; the viewer locks none. */
    // [knowledge] Memoised by hand: the compiler takes the `locked.has` below for a mutation, and
    // would build it again on every render.
    const scopeLock = useMemo(
        () => (editable && mpm ? lockedScopes(mpm, deskEntry?.writes ?? [], parts) : NO_SCOPE_LOCK),
        [editable, mpm, deskEntry, parts],
    );
    const { tickToSeconds, secondsToTick } = useTimeMapping(alignment);

    const [stretchX, setStretchX] = useState<number>(20);

    /** The desk row's node, which desks portal their controls into (`DeskToolbar`). */
    // [knowledge] State, not a ref: a ref is still null on the commit that first renders a desk.
    // Render nothing into the node itself: it would land after the portaled controls.
    const [deskRow, setDeskRow] = useState<HTMLDivElement | null>(null);
    const [deskSettings, setDeskSettings] = useState<HTMLSpanElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    /** The last fit's problem, raised as a message each time it changes. */
    const [reported, setReported] = useState(fit.problem);
    if (fit.problem !== reported) {
        setReported(fit.problem);
        if (fit.problem) notify({ text: fit.problem, severity: 'error' });
    }

    if (!project.score.mei) {
        if (!editable) return <LoadingScreen error={project.loadError} />;
        return (
            <StartScreen
                onOpen={project.open}
                problem={message?.severity === 'error' ? message.text : undefined}
                onDismiss={() => notify(undefined)}
            />
        );
    }
    // No `residual` check: a document whose readings still stand side by side has none, and Base
    // Text, where the choice is made, must open it. A failed first fit is a failed load.
    if (!alignment || !mpm || !result) {
        return (
            <LoadingScreen
                message={fit.pending ? 'Running the chain' : undefined}
                error={
                    fit.pending || fit.problem === undefined
                        ? undefined
                        : `The chain could not be run.\n${fit.problem}`
                }
            />
        );
    }

    // A layout that empties a part can leave the scope on a part no note is in.
    if (scope !== 'global' && !parts.some((part) => part.scope === scope)) {
        setScope('global');
    }

    // Greying an option guards only the move onto it, so a newly locked scope is left here.
    if (scopeLock.locked.has(scope)) {
        setScope(scopeLock.holding[0] ?? 'global');
    }

    // A desk the menu greys out or does not list must not stay on screen.
    if (deskEntry?.unavailable?.(facts) || (!editable && deskEntry?.editOnly)) {
        view.setDesk(editable ? 'alignment' : VIEWER_DESK);
    }

    // The viewer follows clicked notes to Base Text; the editor follows nothing.
    const baseTextOpens = !editable && !deskAt(BASE_TEXT)?.unavailable?.(facts);

    /** The call whose input the open desk plots, where it plots one. */
    const input = deskEntry?.plotsInput ? deskEntry.transformerName : undefined;

    /** Adds a desk's call to the document and, in the editor, selects it. */
    const addCall: DeskProps['addCall'] = (call, replacing) => {
        addToWork(call, replacing);
        if (editable) select(new Set([call.id]));
    };

    const openFilePicker = () => fileInputRef.current?.click();

    /**
     * Note `xml:id` ⇒ symbolic date, off the score the performance is rendered against.
     *
     * Includes tied principals and omits notes `MakeChoice` discarded.
     */
    const dateByNoteId = new Map(
        [...alignment.allNotes, ...alignment.tiedPrincipals].map((note) => [note['xml:id'], note.date]),
    );

    const DeskComponent = deskEntry?.desk;

    return (
        <EditingContext value={editable}>
            <ZoomContext value={{ stretchX, setStretchX }}>
                <div style={{ maxWidth: '100vw' }}>
                    <WorkDocumentProvider history={doc.history} dispatch={doc.edit}>
                        <ScoreDocumentProvider {...project.score}>
                            <PerformancesProvider value={project.performances}>
                            <TakeSoundsProvider value={project.takeSounds}>
                            <PlaybackProvider
                                scoreMsm={project.scoreMsm}
                                performanceMpm={result.mpm}
                                dateByNoteId={dateByNoteId}
                                canPlay={getInstructions(mpm).length > 0}
                            >
                                <CallSelectionProvider
                                    calls={work.provenance}
                                    outcomes={result.outcomes}
                                    activeCallIds={view.selected}
                                    setActiveCallIds={select}
                                    onRemoveCalls={doc.removeCalls}
                                    focusCall={view.focusCall}
                                >
                                    <CallMenuProvider
                                        showInMarkup={deskEntry?.aspect === 'markup' ? undefined : view.showInMarkup}
                                    >
                                    <ScrollSyncProvider
                                        symbolicZoom={stretchX / 200}
                                        physicalZoom={stretchX}
                                        tickToSeconds={tickToSeconds}
                                        secondsToTick={secondsToTick}
                                    >
                                        <EditorAppBar
                                            deskRowRef={setDeskRow}
                                            deskSettingsRef={setDeskSettings}
                                            deskName={desk}
                                            help={deskEntry?.help}
                                            parts={parts}
                                            scope={scope}
                                            setScope={setScope}
                                            scopeLock={scopeLock}
                                            pending={fit.pending}
                                            dirty={doc.dirty}
                                            canSave={work.provenance.length > 0}
                                            onSave={project.save}
                                            onOpen={openFilePicker}
                                        />

                                        <EditorHotkeys onSave={project.save} onOpen={openFilePicker} />

                                        <SampleLoadingNotice />

                                        <FollowBackProvider
                                            follow={baseTextOpens ? view.followToBaseText : undefined}
                                            followed={view.followed}
                                        >
                                        {/* The containing block of the floating aspect menu. */}
                                        <Box sx={{ position: 'relative' }}>
                                            <DeskToolbarProvider target={deskRow} settings={deskSettings}>
                                                <NotesProvider notes={alignment.allNotes}>
                                                    <DeskErrorBoundary resetKey={desk}>
                                                        <Suspense
                                                            fallback={
                                                                <LoadingScreen message="Opening the desk" />
                                                            }
                                                        >
                                                            {DeskComponent && (
                                                                <DeskComponent
                                                                    msm={deskEntry?.plotsCorrected && fit.corrected ? fit.corrected : alignment}
                                                                    mpm={mpm}
                                                                    found={input === undefined ? null : (result.before[input] ?? null)}
                                                                    chosen={fit.chosen}
                                                                    corrected={fit.corrected}
                                                                    residual={residual}
                                                                    performanceXml={result.mpm}
                                                                    secondary={doc.secondary}
                                                                    setSecondary={doc.setSecondary}
                                                                    addCall={addCall}
                                                                    part={scope}
                                                                />
                                                            )}
                                                            {DeskComponent && view.opened && (
                                                                <RevealCall
                                                                    key={desk}
                                                                    opened={view.opened}
                                                                    outcomes={result.outcomes}
                                                                />
                                                            )}
                                                            {DeskComponent && view.followed && (
                                                                <RevealNote
                                                                    key={desk}
                                                                    followed={view.followed}
                                                                />
                                                            )}
                                                        </Suspense>
                                                    </DeskErrorBoundary>
                                                </NotesProvider>
                                            </DeskToolbarProvider>
                                            <AspectSelect
                                                selectedDesk={desk}
                                                setSelectedDesk={view.setDesk}
                                                documentFacts={facts}
                                            />
                                        </Box>
                                        </FollowBackProvider>

                                        <FollowPlayback
                                            mpm={mpm}
                                            signatures={alignment.timeSignatures}
                                        />
                                        <PinchZoomHandler />
                                        {!editable && <ViewerAddress />}
                                        <ViewHistory desk={desk} scope={scope} />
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
                            if (files.length > 0) project.open(files);
                        }}
                    />

                    <Notice message={message} onClose={() => notify(undefined)} />
                </div>
            </ZoomContext>
        </EditingContext>
    );
};
