/**
 * The recording on the app bar's transport, before there are samples.
 *
 * The piano sends for its samples only once something asks to be heard, and Play is one of the
 * ways to ask. It used to wait for the samples before it would take a press at all, which
 * would now be a wait for ever. A press it takes while they load waits for them in turn, and
 * starts by itself once they are here; pressing again meanwhile cancels it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { PianoProvider } from '../../performance/PianoProvider';
import type { PlayableNote } from '../../performance/buildMidiFile';
import { TransportProvider, useTransportOptions } from '../../hooks/Transport';
import { TestTransport } from '../../test/transport';
import { PlaybackBar } from './PlaybackBar';
import { recordingOption, useRecordingPlayback } from './useRecordingPlayback';

let status: 'loading' | 'done' = 'loading';
const statusListeners = new Set<() => void>();
/** The download finishing, as the library's provider reports it. */
const samplesArrive = () =>
    act(() => {
        status = 'done';
        statusListeners.forEach((listener) => listener());
    });

const play = vi.fn(() => ({}));

vi.mock('react-pianosound', () => ({
    PianoContextProvider: ({ children }: { children: ReactNode }) => children,
    usePiano: () => ({
        status: useSyncExternalStore(
            (listener) => {
                statusListeners.add(listener);
                return () => {
                    statusListeners.delete(listener);
                };
            },
            () => status,
        ),
        play,
        stop: vi.fn(),
    }),
}));

const notes: PlayableNote[] = [
    { id: 'a', pitch: 60, onsetMs: 0, offsetMs: 500, velocity: 64 },
    { id: 'b', pitch: 64, onsetMs: 500, offsetMs: 1500, velocity: 64 },
];

/** The desk's part: the recording offered to the transport, and the range it plays. */
const Bar = () => {
    const playback = useRecordingPlayback({ notes });
    useTransportOptions([recordingOption(playback)]);
    return <PlaybackBar playback={playback} />;
};

let transport: HTMLElement;

const mount = () => {
    transport = document.createElement('div');
    document.body.appendChild(transport);
    return render(
        <PianoProvider>
            <TransportProvider>
                <Bar />
                <TestTransport target={transport} deskName="alignment" />
            </TransportProvider>
        </PianoProvider>,
    );
};

/** The app bar's Play, whatever it says now. */
const button = () => within(transport).getByRole('button', { name: /^(Play|Stop)$/ });
/** Its tooltip, which the wrapper the tooltip needs carries while it is closed. */
const hint = () => button().parentElement;

beforeEach(() => {
    status = 'loading';
    play.mockClear();
});

describe('the recording, on the transport', () => {
    it('takes a press before the samples are there, and starts it once they are', () => {
        mount();
        expect(button()).toBeEnabled();
        expect(hint()).toHaveAttribute('title', 'Play the recording (Space)');
        expect(within(transport).getByRole('button', { name: 'What plays: The recording' })).toBeInTheDocument();

        fireEvent.click(button());

        expect(play).not.toHaveBeenCalled();
        expect(button()).toBeEnabled();
        expect(hint()).toHaveAttribute('title', expect.stringMatching(/Loading piano samples.*then playing/));

        samplesArrive();

        expect(play).toHaveBeenCalledTimes(1);
        expect(button()).toHaveAccessibleName('Stop');
        expect(hint()).toHaveAttribute('title', 'Stop (Space)');
    });

    it('cancels the waiting press when pressed again', () => {
        mount();
        fireEvent.click(button());
        fireEvent.click(button());

        samplesArrive();

        expect(play).not.toHaveBeenCalled();
        expect(hint()).toHaveAttribute('title', 'Play the recording (Space)');
    });
});

describe('the range', () => {
    it('is what the transport says it plays', () => {
        mount();
        fireEvent.click(within(transport).getByRole('button', { name: 'What plays: The recording' }));
        expect(screen.getByRole('menuitem', { name: /The recording/ })).toHaveTextContent('The whole performance · 0:02');
    });
});
