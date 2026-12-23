import { afterEach, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useEffect, useReducer, useState, type ComponentType, type SetStateAction } from 'react';
import { createRoot } from 'react-dom/client';
import { Alignment, type AlignedNote } from '../fitting/alignment';
import type { CallOutcome } from '../fitting/fit';
import { createMpm } from '../fitting/instructions/index';
import type { Residual } from '../fitting/residual';
import type { Call } from '../model/Work';
import {
    EMPTY_WORK,
    initialHistory,
    workHistoryReducer,
    type WorkHistoryAction,
} from '../model/workReducer';
import { DeskToolbarProvider } from '../components/DeskToolbar';
import { CallSelectionProvider } from '../hooks/CallSelection';
import { EditingContext } from '../hooks/Editing';
import { FollowBackProvider, type Followed } from '../hooks/FollowBack';
import { NotesProvider } from '../hooks/NotesProvider';
import { PerformancesProvider } from '../hooks/Performances';
import { ScoreDocumentProvider } from '../hooks/ScoreDocument';
import { ScrollSyncProvider } from '../hooks/ScrollSyncProvider';
import { TransportProvider } from '../hooks/Transport';
import { WorkDocumentProvider } from '../hooks/WorkDocument';
import { useZoom } from '../hooks/ZoomProvider';
import type { DeskProps } from '../desks/DeskProps';
import { TestTransport } from './transport';

/**
 * A quarter-note middle C of part 1 at `date`, as far as `over` does not say otherwise: struck at
 * 64, `date` ms into the recording, and held 500 ms from wherever it is struck.
 */
export const alignedNote = (id: string, date: number, over: Partial<AlignedNote> = {}): AlignedNote => {
    const onset = over['milliseconds.date'] ?? date;
    return {
        'xml:id': id,
        part: 1,
        staff: '1',
        layer: '1',
        date,
        duration: 720,
        pitchname: 'c',
        accidentals: 0,
        octave: 4,
        'milliseconds.date': onset,
        'milliseconds.date.end': onset + 500,
        'midi.pitch': 60,
        velocity: 64,
        ...over,
    };
};

/**
 * A residual that finds every note exactly where and for as long as the score has it, rendered
 * at `rendered`, or as loud as it was recorded where none is given. It places no press.
 */
export const residualOnScore = (rendered?: number): Residual => ({
    of: (note) => ({
        note,
        tickDate: note.date,
        tickDuration: note.duration,
        velocity: note.velocity - (rendered ?? note.velocity),
        renderedVelocity: rendered ?? note.velocity,
    }),
    ofPedal: () => undefined,
    notes: [],
    pedals: [],
});

/**
 * Gives every `<svg>` the identity screen matrix, which jsdom lacks, so that a client point is
 * the user point; without one `svgPoint` is null. For `beforeAll`.
 */
export const identityScreenMatrix = (): void => {
    const identity = { a: 1, inverse: () => identity };
    const proto = SVGSVGElement.prototype as unknown as {
        getScreenCTM: () => unknown;
        createSVGPoint: () => unknown;
    };
    proto.getScreenCTM = () => identity;
    proto.createSVGPoint = () => {
        const point = { x: 0, y: 0, matrixTransform: () => ({ x: point.x, y: point.y }) };
        return point;
    };
};

/** The dot a velocity plot draws for a chord, found by the date it is stamped with. */
export const dotAt = (date: number): Element => {
    const dot = document.querySelector(`circle[data-date="${String(date)}"]`);
    if (!dot) throw new Error(`no dot at date ${String(date)}`);
    return dot;
};

/** The velocities a velocity plot's scale labels, and how far down the plot it puts each one. */
export const velocityScale = (): Map<number, number> =>
    new Map(
        [...document.querySelectorAll('svg text')]
            .filter((label) => /^\d+$/.test(label.textContent))
            .map((label) => [Number(label.textContent), Number(label.getAttribute('y'))]),
    );

/** A desk's props, every one defaulted, and what the editor around it holds. */
export interface DeskOptions extends Partial<Omit<DeskProps, 'addCall' | 'setSecondary'>> {
    /** False for the viewer. */
    editable?: boolean;
    /** The chain. */
    calls?: readonly Call[];
    /** What the last fit reported per call. */
    outcomes?: readonly CallOutcome[];
    /** The calls selected. */
    active?: Iterable<string>;
    /**
     * True to hold the chain and the selection as the editor does: a call sent, removed or
     * edited changes the chain, and a selection holds. Otherwise both stay as given and only the
     * spies hear of a change.
     */
    live?: boolean;
    /** The alignment as loaded, which corrections are measured against. */
    pristine?: Alignment | null;
    /** Following a note back to Base Text, in the viewer. */
    follow?: (followed: Followed) => void;
    followed?: Followed | null;
    /** The desk's name on the app bar's transport, which is mounted only where one is named. */
    transport?: string;
}

/** The elements put on the page beside the desk, taken off after each test as `render`'s are. */
const placed: HTMLElement[] = [];

afterEach(() => {
    for (const element of placed.splice(0)) element.remove();
});

const place = () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    placed.push(element);
    return element;
};

const ignore = () => {};

/**
 * Mounts `Desk` as the editor shows it: under the contexts it reads, with the app bar's row for
 * its toolbar (`bar`) and, where `transport` names the desk, the bar's transport (`transport`).
 *
 * Returns `render`'s result, a spy for each way the desk changes the editor, and what the editor
 * holds; `rerender` lands the next fit, changing the props and keeping what the editor holds.
 */
export const renderDesk = (Desk: ComponentType<DeskProps>, options: DeskOptions = {}) => {
    const spies = {
        addCall: vi.fn<DeskProps['addCall']>(),
        setActiveCallIds: vi.fn<(ids: SetStateAction<Set<string>>) => void>(),
        onRemoveCalls: vi.fn<(ids: readonly string[]) => void>(),
        focusCall: vi.fn<(id: string) => void>(),
    };
    const bar = place();
    const transport = place();
    /** What the editor holds, as the harness last rendered it. */
    const held = { calls: options.calls ?? [], secondary: options.secondary ?? {} };

    const Harness = ({ options }: { options: DeskOptions & Pick<DeskProps, 'msm' | 'mpm'> }) => {
        const {
            editable = true,
            calls: chain = [],
            outcomes = [],
            active = [],
            live = false,
            pristine = null,
            follow,
            followed = null,
            transport: deskName,
            secondary: initial = {},
            part = 'global',
            residual = null,
            performanceXml = '',
            ...view
        } = options;
        const [history, dispatch] = useReducer(workHistoryReducer, chain, (provenance) =>
            initialHistory({ ...EMPTY_WORK, provenance: [...provenance] }),
        );
        const [selection, select] = useState(() => new Set(active));
        const [secondary, setSecondary] = useState(initial);
        const { stretchX } = useZoom();
        const calls = history.present.provenance;

        useEffect(() => {
            held.calls = calls;
            held.secondary = secondary;
        });

        const desk = (
            <DeskToolbarProvider target={bar}>
                <Desk
                    {...view}
                    part={part}
                    residual={residual}
                    performanceXml={performanceXml}
                    secondary={secondary}
                    setSecondary={setSecondary}
                    addCall={(...sent) => {
                        spies.addCall(...sent);
                        const [call, replacing = []] = sent;
                        if (!live) return;
                        dispatch(
                            replacing.length > 0
                                ? { type: 'replace-calls', remove: replacing, add: [call] }
                                : { type: 'add-call', call },
                        );
                    }}
                />
            </DeskToolbarProvider>
        );

        return (
            <EditingContext value={editable}>
                <WorkDocumentProvider history={history} dispatch={live ? dispatch : ignore}>
                    <ScoreDocumentProvider mei={undefined} setMei={ignore} recording="" pristine={pristine}>
                        <FollowBackProvider follow={follow} followed={followed}>
                            <NotesProvider notes={view.msm.allNotes}>
                                <ScrollSyncProvider symbolicZoom={stretchX / 200} physicalZoom={stretchX}>
                                    <CallSelectionProvider
                                        calls={calls}
                                        outcomes={outcomes}
                                        activeCallIds={selection}
                                        setActiveCallIds={(ids) => {
                                            spies.setActiveCallIds(ids);
                                            if (live) select(ids);
                                        }}
                                        onRemoveCalls={(ids) => {
                                            spies.onRemoveCalls(ids);
                                            if (live) dispatch({ type: 'remove-calls', ids });
                                        }}
                                        focusCall={spies.focusCall}
                                    >
                                        {deskName === undefined ? (
                                            desk
                                        ) : (
                                            <TransportProvider>
                                                <TestTransport target={transport} deskName={deskName} />
                                                {desk}
                                            </TransportProvider>
                                        )}
                                    </CallSelectionProvider>
                                </ScrollSyncProvider>
                            </NotesProvider>
                        </FollowBackProvider>
                    </ScoreDocumentProvider>
                </WorkDocumentProvider>
            </EditingContext>
        );
    };

    // The score and the document are settled once, so that a rerender keeps what it does not replace.
    let current = { msm: new Alignment([]), mpm: createMpm(), ...options };
    const view = render(<Harness options={current} />);

    return {
        ...view,
        ...spies,
        bar,
        transport,
        calls: () => held.calls,
        secondary: () => held.secondary,
        rerender: (next: Partial<DeskOptions>) => {
            current = { ...current, ...next };
            view.rerender(<Harness options={current} />);
        },
    };
};

/** Lets `ms` pass under `act`. */
export const wait = (ms: number) =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
    });

/** Waits under `act` until `until` holds, `step` ms at a time and 400 times at most. */
export const settle = async (until: () => boolean, step = 25) => {
    for (let attempt = 0; attempt < 400 && !until(); attempt++) await wait(step);
};

/** Clicks `element`, which must be there, under `act`. */
export const click = async (element: Element | null | undefined) => {
    expect(element).toBeTruthy();
    await act(async () => {
        element!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
};

/**
 * Mounts `Desk` once for a whole file, over the score `mei` and an empty document: unlike
 * `renderDesk`'s, the mount outlives each test, for a desk that engraves, which is slow under
 * jsdom. With `live`, the desk reads back what it writes, as in the editor; otherwise only the
 * spies hear of it.
 */
export const mountOnce = async (Desk: ComponentType, mei: string, { live = false }: { live?: boolean } = {}) => {
    const desk = document.createElement('div');
    const bar = document.createElement('div');
    document.body.append(desk, bar);
    const setMei = vi.fn<(mei: string) => void>();
    const dispatch = vi.fn<(action: WorkHistoryAction) => void>();

    const Harness = () => {
        const [score, rewrite] = useState(mei);
        const [history, apply] = useReducer(workHistoryReducer, initialHistory());
        return (
            <WorkDocumentProvider
                history={history}
                dispatch={(action) => {
                    dispatch(action);
                    if (live) apply(action);
                }}
            >
                <ScoreDocumentProvider
                    mei={score}
                    setMei={(next) => {
                        setMei(next);
                        if (live) rewrite(next);
                    }}
                    recording=""
                    pristine={null}
                >
                    <PerformancesProvider
                        value={{ performances: [], openPerformance: () => Promise.resolve(undefined) }}
                    >
                        <DeskToolbarProvider target={bar}>
                            <Desk />
                        </DeskToolbarProvider>
                    </PerformancesProvider>
                </ScoreDocumentProvider>
            </WorkDocumentProvider>
        );
    };

    await act(async () => {
        createRoot(desk).render(<Harness />);
    });
    return { desk, bar, setMei, dispatch };
};
