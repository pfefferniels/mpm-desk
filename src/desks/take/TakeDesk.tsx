import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { Close, FiberManualRecord, FolderOpen, Stop } from '@mui/icons-material';
import { DeskToolbar } from '../../components/DeskToolbar';
import { ToolField } from '../../components/toolbar/ToolField';
import { ToolGroup, ToolLabel } from '../../components/toolbar/ToolGroup';
import { ToolbarButton, ToolbarToggle } from '../../components/toolbar/ToolbarButton';
import { createTakeClient, type TakeResult, type TakeSettings } from '../../fitting/take/client';
import type { TakeTiming } from '../../fitting/take/reading';
import { GROUND, playedOf } from '../../fitting/take/played';
import { rollOf, sectionOf, timeAt, type Roll, type Section } from '../../fitting/take/roll';
import { SAMPLE_RATE, type Seconds } from '../../fitting/take/units';
import { decodeWav, encodeWav, resample } from '../../fitting/take/wav';
import { useCallSelection } from '../../hooks/CallSelection';
import { usePlayback } from '../../hooks/PlaybackProvider';
import { useScoreDocument } from '../../hooks/ScoreDocument';
import { useTransportOptions } from '../../hooks/Transport';
import { useTakeSounds } from '../../hooks/TakeSounds';
import { useWorkDocument } from '../../hooks/WorkDocument';
import { useLatest } from '../../hooks/useLatest';
import { parseWorkFile, serializeWorkFile, type Call } from '../../model/Work';
import { heldNotes, TakeAudio, type Playing } from './audio';
import { removed, standingIn, standingOf, takesOf, written, type HeldTake, type Standing } from './document';
import { report } from './report';
import { TakeView } from './TakeView';

/**
 * The take desk: a few bars of the recording hummed and tapped along with, and the calls the
 * voice is read as against them.
 *
 * The reader chooses the bars and listens, then records: while the bars play, they hum the
 * leading voice and tap the beat on any key. The worker reads the voice back into a body with
 * VocalTractLab (`src/fitting/take`); where its effort grows, turns or breathes, one tempo and one
 * dynamics call ends and the next begins, the taps place the beat, and what the roll does within
 * the beats is read as rubato and accents. Written into the document, the take is a `Take` call
 * with those calls after it, and its voice goes into the project.
 *
 * One worker and one audio context for as long as the page is open: the worker holds
 * VocalTractLab once loaded and the inversions of the last takes, so that a take called up again
 * is read again without being inverted again.
 */
const client = createTakeClient();
const audio = new TakeAudio();

/** Heard before the bars: the bar before them, or this much silence before the first. */
const LEAD_IN: Seconds = 1.5;
/** Heard, and recorded, after the bars. */
const TAIL: Seconds = 1;

/** The pulses that can be tapped. */
const PULSES = [
    { ticks: 360, name: 'eighths' },
    { ticks: 720, name: 'quarters' },
    { ticks: 1440, name: 'halves' },
] as const;

/** What the reader types, as typed. */
interface Fields {
    first: string;
    last: string;
    smoothing: string;
    prominence: string;
    between: string;
}

const FIELDS: Fields = { first: '1', last: '4', smoothing: '0.6', prominence: '2', between: '1' };

/** The take on the desk. */
interface OnDesk {
    /** Its id: that of its `Take` call, once it is written. Its calls are named after it. */
    key: string;
    /** Whether the document holds it. */
    held: boolean;
    /** The name its voice goes into the project under. */
    sound: string;
    /** When it was made, ISO 8601. */
    date: string;
    timing: TakeTiming;
    /** The voice: mono, 44.1 kHz. */
    samples: Float32Array;
    result: TakeResult | null;
    /** The tapper's lead it is read with where it cannot tell its own: an earlier take's. */
    tapLead?: Seconds;
}

const numberIn = (text: string, otherwise: number, lo: number, hi: number): number => {
    const x = Number(text);
    return text.trim() !== '' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : otherwise;
};

const settingsOf = (fields: Fields, tapLead?: Seconds) => ({
    movements: {
        smoothing: numberIn(fields.smoothing, 0.6, 0.1, 3),
        prominence: numberIn(fields.prominence, 2, 0.5, 12),
    },
    reading: { between: numberIn(fields.between, 1, 0, 4), ...(tapLead !== undefined && { tapLead }) },
}) satisfies TakeSettings;

/** The stretch of the roll's time played and shown for a section. */
const spanOf = (roll: Roll, section: Section): { from: Seconds; to: Seconds } => {
    const begin = timeAt(roll, section.from);
    const before = roll.bars.findLast((b) => b.date < section.from && b.number > 0);
    return { from: before ? timeAt(roll, before.date) : begin - LEAD_IN, to: timeAt(roll, section.to) + TAIL };
};

const voiceOf = (bytes: Uint8Array): Float32Array => {
    const { samples, sampleRate } = decodeWav(bytes);
    return resample(samples, sampleRate, SAMPLE_RATE);
};

/**
 * How far into the window the list of aspects reaches from its right edge, in pixels. It floats
 * over the desk's top right corner, and the drawing stops short of it; folded away, it takes
 * next to nothing.
 */
const cardOf = () => document.querySelector('[data-aspect-select]');
const subscribeToCard = (notify: () => void) => {
    const observer = new ResizeObserver(notify);
    const card = cardOf();
    if (card) observer.observe(card);
    window.addEventListener('resize', notify);
    return () => {
        observer.disconnect();
        window.removeEventListener('resize', notify);
    };
};
const cardReach = (): number => {
    const card = cardOf();
    return card ? Math.max(0, Math.ceil(window.innerWidth - card.getBoundingClientRect().left)) : 0;
};

const newKey = (): string => `t-${crypto.randomUUID().slice(0, 8)}`;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const barsOf = ({ firstBar, lastBar }: Pick<Section, 'firstBar' | 'lastBar'>): string =>
    firstBar === lastBar ? `bar ${String(firstBar)}` : `bars ${String(firstBar)}–${String(lastBar)}`;

/** `bars 3–5` as it begins the name of what plays: `Bars 3–5`. */
const capitalised = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

const dateOf = (iso: string | null): string => {
    if (!iso) return '';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

/** A take of the document put on the desk, its voice from the project. */
const calledUp = (take: HeldTake, bytes: Uint8Array): { desk: OnDesk; fields: Fields } => ({
    desk: {
        key: take.id,
        held: true,
        sound: take.sound,
        date: take.date ?? '',
        timing: { section: take.section, start: take.start, taps: take.taps, pulse: take.pulse },
        samples: voiceOf(bytes),
        result: null,
        ...(take.tapLead !== null && { tapLead: take.tapLead }),
    },
    fields: {
        first: String(take.section.firstBar),
        last: String(take.section.lastBar),
        smoothing: String(take.smoothing),
        prominence: String(take.prominence),
        between: String(take.between),
    },
});

/** A take saved by the prototype at welte225.org/take: its timing, beside its .wav. */
const savedTiming = (json: unknown): { firstBar: number; lastBar: number; start: number; taps: number[]; pulse: number } => {
    const o = (json ?? {}) as Record<string, unknown>;
    const n = (key: string): number => {
        const value = o[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`The take's .json has no ${key}.`);
        return value;
    };
    const taps = Array.isArray(o['taps']) ? o['taps'].filter((t): t is number => typeof t === 'number') : [];
    return { firstBar: n('firstBar'), lastBar: n('lastBar'), start: n('start'), taps, pulse: n('pulse') };
};

export const TakeDesk = () => {
    const { calls, replaceCalls } = useWorkDocument();
    const { pristine } = useScoreDocument();
    const { sounds, putSound } = useTakeSounds();
    const { activeCallIds, setActiveCallIds } = useCallSelection();
    const { stop: silenceDesk } = usePlayback();

    const [fields, setFields] = useState<Fields>(FIELDS);
    const [pulse, setPulse] = useState(720);
    const [take, setTake] = useState<OnDesk | null>(null);
    const [status, setStatus] = useState('');
    /** What the desk sounds: the bars, the bars recorded over, or the take or its copy over them. */
    const [sounding, setSounding] = useState<'listening' | 'recording' | 'take' | 'copy' | null>(null);
    const [withRoll, setWithRoll] = useState(true);
    /** What stands where a take is about to be written, while the reader is asked about it. */
    const [asking, setAsking] = useState<Standing | null>(null);
    /** The tapper's lead, from the last take that could tell. */
    const [tapLead, setTapLead] = useState<Seconds | undefined>(undefined);
    /** The take of the document last called up by being selected, to follow the selection. */
    const [followed, setFollowed] = useState<string | null>(null);
    /** Asks for a take again whose inversion the worker no longer holds. */
    const [retry, setRetry] = useState(0);
    const opener = useRef<HTMLInputElement>(null);

    // The roll is the recording as played: a function of the calls that edit it, and of nothing
    // else the document holds, so a tempo drawn elsewhere does not read it again.
    const groundKey = useMemo(
        () => serializeWorkFile({ name: '', mei: '', mpm: '', provenance: calls.filter((call) => GROUND.has(call.name)) }),
        [calls],
    );
    const rolled = useMemo((): { roll: Roll | null; problem: string | null } => {
        if (!pristine) return { roll: null, problem: 'Open a score first.' };
        try {
            return { roll: rollOf(playedOf(pristine, parseWorkFile(groundKey).provenance)), problem: null };
        } catch (error) {
            return { roll: null, problem: messageOf(error) };
        }
    }, [pristine, groundKey]);
    const { roll, problem } = rolled;
    const piano = useMemo(() => (roll ? heldNotes(roll) : []), [roll]);
    const notesIn = (from: Seconds, to: Seconds) => piano.filter((n) => n.on >= from && n.on < to);
    const bars = roll ? roll.bars.filter((b) => b.number > 0).length : 0;

    const chosen = useMemo(() => {
        if (!roll) return null;
        try {
            return sectionOf(roll, Math.round(Number(fields.first)), Math.round(Number(fields.last)));
        } catch {
            return null;
        }
    }, [roll, fields.first, fields.last]);
    const section = take?.timing.section ?? chosen;

    const takes = useMemo(() => takesOf(calls), [calls]);

    // A take of the document selected elsewhere, by a link or by the markup desk, is called up.
    const selected = useMemo(() => {
        const ids = [...activeCallIds];
        return ids.length === 1 ? (takes.find((t) => t.id === ids[0]) ?? null) : null;
    }, [activeCallIds, takes]);
    if ((selected?.id ?? null) !== followed) {
        setFollowed(selected?.id ?? null);
        if (selected && take?.key !== selected.id) {
            const bytes = sounds.get(selected.sound);
            if (bytes) {
                const up = calledUp(selected, bytes);
                setTake(up.desk);
                setFields(up.fields);
                setPulse(selected.pulse);
                setAsking(null);
                setStatus('Reading the take …');
            } else {
                setStatus(`The voice of the take over ${barsOf(selected.section)} is not in the project.`);
            }
        }
    }

    const settings = useMemo(() => settingsOf(fields, take?.tapLead), [fields, take?.tapLead]);

    // The take on the desk is read whenever it, its settings or the roll change: inverted the
    // first time, and read again from the inversion the worker holds after that.
    const inverted = useRef(new Set<string>());
    const sent = useRef('');
    useEffect(() => {
        if (!take || !roll) return;
        const signature = JSON.stringify([take.key, settings, groundKey, retry]);
        if (sent.current === signature) return;
        sent.current = signature;
        const { key, timing } = take;
        if (inverted.current.has(key)) {
            client.send({ type: 'reread', key, timing, roll, settings });
        } else {
            inverted.current.add(key);
            client.send({ type: 'analyse', key, samples: take.samples, timing, roll, settings });
        }
    }, [take, roll, settings, groundKey, retry]);

    const latest = useLatest(take);
    useEffect(
        () =>
            client.subscribe((response) => {
                const on = latest.current;
                if (response.type === 'failed') {
                    inverted.current.delete(response.key);
                    if (!response.key || response.key === on?.key) setStatus(response.message);
                    return;
                }
                if (response.key !== on?.key) return;
                switch (response.type) {
                    case 'round':
                        setStatus(
                            `Analysing: round ${String(response.pass + 1)} of ${String(response.passes + 1)}, ` +
                                `${response.misfit.level.toFixed(1)} dB off in level`,
                        );
                        return;
                    case 'unknown':
                        inverted.current.delete(response.key);
                        setRetry((n) => n + 1);
                        return;
                    case 'done':
                        setTake((t) => (t?.key === response.key ? { ...t, result: response.result } : t));
                        if (response.result.reading.tapLeadFrom === 'take') setTapLead(response.result.reading.tapLead);
                        setStatus('');
                        return;
                    case 'reread':
                        setTake((t) =>
                            t?.key === response.key && t.result
                                ? { ...t, result: { ...t.result, movements: response.movements, reading: response.reading } }
                                : t,
                        );
                        setStatus('');
                        return;
                }
            }),
        [latest],
    );

    useEffect(() => () => audio.stop(), []);

    const stop = () => {
        audio.stop();
        setSounding(null);
    };

    // While anything sounds, Esc stops it; while recording, every other key is a tap and is
    // the desk's alone, so that no shortcut of the editor goes off under a tapping hand.
    useEffect(() => {
        if (!sounding) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                audio.stop();
                setSounding(null);
                return;
            }
            if (sounding !== 'recording' || !audio.recording) return;
            if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
            event.preventDefault();
            event.stopPropagation();
            audio.tap(event);
        };
        window.addEventListener('keydown', onKey, { capture: true });
        return () => window.removeEventListener('keydown', onKey, { capture: true });
    }, [sounding]);

    const play = (kind: 'listening' | 'take' | 'copy', playing: Omit<Playing, 'ended'>) => {
        silenceDesk();
        setSounding(kind);
        audio
            .play({ ...playing, ended: () => setSounding(null) }, () => setStatus('Loading the piano …'))
            .then(
                () => setStatus(''),
                (error: unknown) => {
                    setSounding(null);
                    setStatus(messageOf(error));
                },
            );
    };

    const listen = () => {
        if (!roll || !chosen) return;
        const { from, to } = spanOf(roll, chosen);
        play('listening', { from, to, piano: notesIn(from, to) });
    };

    const record = async () => {
        if (!roll || !chosen) return;
        silenceDesk();
        const bars = chosen;
        const { from, to } = spanOf(roll, bars);
        setTake(null);
        setAsking(null);
        setSounding('recording');
        // so that a tap does not press the focused control
        (document.activeElement as HTMLElement | null)?.blur();
        try {
            const recorded = await audio.record(
                { from, to, piano: notesIn(from, to) },
                {
                    loading: () => setStatus('Loading the piano …'),
                    started: () => setStatus('Recording: hum along, and tap the beat on any key. Esc stops.'),
                },
            );
            setSounding(null);
            if (!recorded) {
                setStatus('Nothing was recorded.');
                return;
            }
            const key = newKey();
            setTake({
                key,
                held: false,
                sound: `${key}.wav`,
                date: new Date().toISOString(),
                timing: { section: bars, start: recorded.start, taps: recorded.taps, pulse },
                samples: recorded.samples,
                result: null,
                ...(tapLead !== undefined && { tapLead }),
            });
            setStatus('Analysing the take …');
        } catch (error) {
            setSounding(null);
            setStatus(messageOf(error));
        }
    };

    const hear = (copy: boolean) => {
        if (!roll || !take?.result) return;
        const { from, to } = spanOf(roll, take.timing.section);
        play(copy ? 'copy' : 'take', {
            from,
            to,
            piano: withRoll ? notesIn(from, to) : [],
            voice: { samples: copy ? take.result.copy : take.samples, start: take.timing.start },
        });
    };

    const open = async (files: FileList) => {
        if (!roll) return;
        const all = [...files];
        const wav = all.find((file) => file.name.toLowerCase().endsWith('.wav'));
        const json = all.find((file) => file.name.toLowerCase().endsWith('.json'));
        if (!wav || !json) throw new Error('A take is two files: its .wav and its .json.');
        const saved = savedTiming(JSON.parse(await json.text()));
        const bars = sectionOf(roll, saved.firstBar, saved.lastBar);
        const samples = voiceOf(new Uint8Array(await wav.arrayBuffer()));
        const key = newKey();
        setFields((f) => ({ ...f, first: String(saved.firstBar), last: String(saved.lastBar) }));
        setPulse(saved.pulse);
        setAsking(null);
        setTake({
            key,
            held: false,
            sound: `${key}.wav`,
            date: new Date().toISOString(),
            timing: { section: bars, start: saved.start, taps: saved.taps, pulse: saved.pulse },
            samples,
            result: null,
            ...(tapLead !== undefined && { tapLead }),
        });
        setStatus('Analysing the take …');
    };

    const standing = take?.result ? standingIn(calls, take.timing.section, take.held ? take.key : undefined) : null;

    const write = (replace: boolean) => {
        if (!take?.result) return;
        if (!take.held) putSound(take.sound, encodeWav(take.samples, SAMPLE_RATE));
        const { reading } = take.result;
        const { movements, reading: read } = settingsOf(fields);
        const held: HeldTake = {
            id: take.key,
            section: { ...take.timing.section },
            start: take.timing.start,
            taps: [...take.timing.taps],
            pulse: take.timing.pulse,
            sound: take.sound,
            smoothing: movements.smoothing,
            prominence: movements.prominence,
            between: read.between,
            tapLead: reading.tapLeadFrom === 'earlier' ? reading.tapLead : null,
            date: take.date,
            calls: [],
        };
        const replaced = replace ? (standing?.within ?? []).map((call) => call.id) : [];
        const edit = written(calls, held, reading.calls as readonly Call[], replaced);
        replaceCalls(edit.remove, edit.add);
        setTake({ ...take, held: true });
        setAsking(null);
        setFollowed(take.key);
        setActiveCallIds(new Set([take.key]));
    };

    const askToWrite = () => {
        if (!standing) return;
        if (standing.within.length > 0) setAsking(standing);
        else write(false);
    };

    const remove = (id: string) => {
        const edit = removed(calls, id);
        replaceCalls(edit.remove, edit.add);
        if (take?.key === id) setTake(null);
    };

    const callUp = (held: HeldTake) => {
        setFollowed(null);
        setActiveCallIds(new Set([held.id]));
    };

    const setField = (name: keyof Fields) => (value: string) => {
        setFields((f) => ({ ...f, [name]: value }));
        if ((name === 'first' || name === 'last') && take) {
            setTake(null);
            setAsking(null);
        }
    };

    // What the desk has to hear, on the app bar's transport: the bars, to learn them before
    // recording over them, and a take's voice over them, or the model's copy of it. Recording is
    // not among them: it is what the desk is for, and has its own button and its own Stop.
    const recording = sounding === 'recording';
    const reading = !take ? 'Record a take, or open one, first' : !take.result ? 'The take is being read' : undefined;
    const underVoice = withRoll ? ', with the roll under it' : '';
    useTransportOptions([
        {
            key: 'bars',
            label: chosen ? capitalised(barsOf(chosen)) : 'The bars',
            detail: 'With the bar before them',
            ...((recording || !chosen) && {
                unavailable: recording ? 'Stop the recording first' : 'Choose bars the roll has first',
            }),
            sounding: sounding === 'listening',
            play: listen,
            stop,
        },
        {
            key: 'take',
            label: 'The take',
            detail: `The voice over the bars${underVoice}`,
            ...((recording || reading) && { unavailable: recording ? 'Stop the recording first' : reading }),
            sounding: sounding === 'take',
            play: () => hear(false),
            stop,
        },
        {
            key: 'copy',
            label: "The model's copy",
            detail: `The model's copy of the voice over the bars${underVoice}`,
            ...((recording || reading) && { unavailable: recording ? 'Stop the recording first' : reading }),
            sounding: sounding === 'copy',
            play: () => hear(true),
            stop,
        },
    ]);

    const covered = useSyncExternalStore(subscribeToCard, cardReach, () => 0);
    const idle = sounding === null;
    const busy = take !== null && take.result === null;
    const view = roll && section ? { roll, section, ...spanOf(roll, section) } : null;
    const playhead = () => audio.playhead();

    return (
        <Box sx={{ p: 2, pr: `${String(covered + 16)}px` }} data-take-desk>
            <DeskToolbar>
                <ToolGroup label='Bars'>
                    <ToolField label='from' type='number' width={64} value={fields.first} onChange={setField('first')} />
                    <ToolField label='to' type='number' width={64} value={fields.last} onChange={setField('last')} />
                </ToolGroup>
                <ToolGroup label='Tapping'>
                    {PULSES.map(({ ticks, name }) => (
                        <ToolbarToggle
                            key={ticks}
                            tooltip={`Tap ${name}`}
                            selected={pulse === ticks}
                            disabled={!idle}
                            onChange={() => setPulse(ticks)}
                        >
                            {name}
                        </ToolbarToggle>
                    ))}
                </ToolGroup>
                {/* Listening to the bars, and hearing a take, are the app bar's Play: see the
                    options offered above. */}
                <ToolGroup label='Take'>
                    <ToolbarButton
                        primary
                        icon={<FiberManualRecord />}
                        tooltip={
                            chosen
                                ? 'Play the bars and record: hum the leading voice, tap the beat on any key. Use headphones'
                                : 'Choose bars the roll has first'
                        }
                        label='Record'
                        disabled={!chosen || !idle}
                        onClick={() => void record()}
                    >
                        Record
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<Stop />}
                        tooltip='Stop recording (Esc)'
                        label='Stop recording'
                        disabled={!recording}
                        onClick={stop}
                    />
                    <ToolbarButton
                        icon={<FolderOpen />}
                        tooltip='Open a take saved by the prototype: its .wav and its .json'
                        label='Open a take'
                        disabled={!roll || !idle}
                        onClick={() => opener.current?.click()}
                    />
                </ToolGroup>
                <ToolGroup>
                    <ToolbarButton
                        tooltip={
                            take?.result
                                ? take.held
                                    ? 'Write the calls the take is read as now in place of those it was read as'
                                    : 'Put the take into the document, with the calls it is read as'
                                : 'Record a take first'
                        }
                        label={take?.held ? 'Write its calls anew' : 'Write into the document'}
                        disabled={!take?.result || asking !== null}
                        onClick={askToWrite}
                    >
                        {take?.held ? 'Write anew' : 'Write'}
                    </ToolbarButton>
                </ToolGroup>
            </DeskToolbar>

            <input
                ref={opener}
                type='file'
                multiple
                accept='.wav,.json'
                hidden
                onChange={(event) => {
                    const { files } = event.target;
                    if (files) open(files).catch((error: unknown) => setStatus(messageOf(error)));
                    event.target.value = '';
                }}
            />

            {problem ? (
                <Alert severity='info'>{problem}</Alert>
            ) : (
                <Typography variant='body2' sx={{ maxWidth: '72ch', mb: 1 }}>
                    Choose a few bars of the roll and listen to them. Then record: while they play, hum the leading
                    voice and tap the beat on any key. Pitch does not matter; what counts is where the voice swells,
                    turns and breathes. Use headphones, so that the microphone hears only you. The roll has{' '}
                    {String(bars)} bars.
                </Typography>
            )}

            <Typography role='status' variant='body2' color='error' sx={{ minHeight: '1.5em', mb: 1 }}>
                {status || (busy ? 'Analysing the take …' : '')}
            </Typography>

            {asking && take && (
                <Alert
                    severity='warning'
                    sx={{ mb: 1 }}
                    action={
                        <Stack direction='row' spacing={1}>
                            <Button color='inherit' size='small' onClick={() => write(true)}>
                                Replace
                            </Button>
                            <Button color='inherit' size='small' onClick={() => write(false)}>
                                Keep
                            </Button>
                            <Button color='inherit' size='small' onClick={() => setAsking(null)}>
                                Cancel
                            </Button>
                        </Stack>
                    }
                >
                    {String(asking.within.length)} {asking.within.length === 1 ? 'call' : 'calls'} of the other desks
                    stand inside {barsOf(take.timing.section)}. Replaced, the take's calls take their place; kept, they
                    stand beside them, and where they say the same thing the chain decides which is heard.
                    {asking.across.length > 0 &&
                        ` ${String(asking.across.length)} more reach into the bars from outside them and stay either way.`}
                </Alert>
            )}

            {take && (
                <Stack direction='row' alignItems='center' useFlexGap flexWrap='wrap' spacing={2} sx={{ mb: 1 }}>
                    <Stack direction='row' alignItems='center' spacing={1}>
                        <ToolLabel>Hear</ToolLabel>
                        <ToolbarToggle tooltip='Play the roll under the voice' selected={withRoll} onChange={setWithRoll}>
                            with the roll
                        </ToolbarToggle>
                    </Stack>
                    <Stack direction='row' alignItems='center' spacing={1}>
                        <ToolLabel>Reading</ToolLabel>
                        <ToolField label='effort smoothing, s' type='number' width={64} value={fields.smoothing} onChange={setField('smoothing')} />
                        <ToolField label='turn threshold, dB' type='number' width={64} value={fields.prominence} onChange={setField('prominence')} />
                        <ToolField label='voice between notes ×' type='number' width={64} value={fields.between} onChange={setField('between')} />
                    </Stack>
                </Stack>
            )}

            {view && (
                <TakeView
                    {...view}
                    timing={take?.timing ?? null}
                    result={take?.result ?? null}
                    playing={!idle}
                    playhead={playhead}
                />
            )}

            {takes.length > 0 && (
                <Box sx={{ mt: 2 }}>
                    <Typography variant='overline'>In the document</Typography>
                    <Stack direction='row' spacing={1} useFlexGap flexWrap='wrap'>
                        {takes.map((held) => {
                            const has = sounds.has(held.sound);
                            const count = standingOf(calls, held).length;
                            const label = `${barsOf(held.section)}${held.date ? ` · ${dateOf(held.date)}` : ''} · ${String(count)} ${count === 1 ? 'call' : 'calls'}`;
                            return (
                                <Stack key={held.id} direction='row' alignItems='center'>
                                    <Tooltip title={has ? 'Call it up: its voice is read anew' : 'Its voice is not in the project'}>
                                        <span>
                                            <Button
                                                size='small'
                                                variant={take?.key === held.id ? 'contained' : 'outlined'}
                                                disableElevation
                                                disabled={!has || !idle}
                                                onClick={() => callUp(held)}
                                            >
                                                {label}
                                            </Button>
                                        </span>
                                    </Tooltip>
                                    <Tooltip title='Take it out, with its calls'>
                                        <IconButton size='small' aria-label={`Remove the take over ${barsOf(held.section)}`} onClick={() => remove(held.id)}>
                                            <Close fontSize='small' />
                                        </IconButton>
                                    </Tooltip>
                                </Stack>
                            );
                        })}
                    </Stack>
                </Box>
            )}

            {take?.result && (
                <Box
                    component='pre'
                    sx={{
                        fontFamily: 'Menlo, Consolas, monospace',
                        fontSize: '0.8rem',
                        whiteSpace: 'pre-wrap',
                        bgcolor: 'action.hover',
                        p: 1.5,
                        borderRadius: 1,
                        mt: 2,
                    }}
                >
                    {report(take.result)}
                </Box>
            )}

            <Typography variant='body2' color='text.secondary' sx={{ maxWidth: '72ch', mt: 2 }}>
                How it works: VocalTractLab sings the take over and over, adjusting its lung pressure, vocal folds
                and lips each round until its copy matches the recording. Where the modelled effort grows, turns or
                pauses for breath, one tempo and one dynamics call ends and the next begins; the effort also gives
                the dynamics between the notes. The taps place the beat where no note sounds and within spread
                chords. Everything else is fitted to the roll, and what the tempo and the dynamics leave is read as
                rubato and accents. Written into the document, these are calls of the tempo, dynamics, rubato,
                accentuation and arpeggiation desks, and can be edited there.
            </Typography>
        </Box>
    );
};
