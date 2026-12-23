import { lazy, type ComponentType } from 'react';
import type { DeskProps } from './DeskProps';
import type { InstructionType } from '../fitting/instructions/index';
import { AGREE_MS } from './choice/differences';

/** A desk; one that reads only some of these props is assignable, since props are contravariant. */
type DeskComponent = ComponentType<DeskProps>;

// [knowledge] Counts, not the alignment: the aspect menu imports this module before any desk opens.
/** Counts off the document that say whether a desk has work to do. */
export interface DocumentFacts {
    /** How many readings (`<recording>` elements) the alignment held as loaded. */
    readings: number;
    /**
     * How many notes the recording placed, off the alignment as loaded; zero means nothing has
     * been played against the score yet.
     */
    aligned: number;
    /** How many `<tempo>` the performance carries, over every scope. */
    tempos: number;
    /** How many score notes the chain's alignment still holds more than one row of. */
    unchosen: number;
}

/** Why a desk has nothing to do for the document, naming the remedy, or undefined while it has. */
type Prerequisite = (facts: DocumentFacts) => string | undefined;

/** One thing the reader can do on a desk; a key counts as a gesture. */
export interface DeskAction {
    /** How it is performed: `Shift-click a box`, `Drag in Draw mode`, `Esc`. */
    gesture: string;
    /** What it does, as a phrase. */
    does: string;
    /** The gesture edits the document, so the viewer's help leaves it out. */
    edits?: true;
    /** The gesture is the viewer's alone, so the editor's help leaves it out. */
    viewOnly?: true;
}

// [knowledge] Kept in the registry: the menu and app bar show it before the lazy desk loads.
/** What a desk is for, and what can be done on it. */
export interface DeskHelp {
    /** What the desk shows, in a line. */
    summary: string;
    /** Pointer gestures first, then keys; absent on a desk that is only read. */
    actions?: readonly DeskAction[];
    /** What the desk's marks mean, where its own legend has room only for a word each. */
    key?: readonly DeskMark[];
}

/** One mark of a desk's key, and what it means. */
interface DeskMark {
    /** The mark, as it looks: `One grey bar`, `Struck through`. */
    mark: string;
    /** What it says. A phrase. */
    means: string;
}

interface DeskEntry {
    // [knowledge] A name, not the transformer, to keep the fitting chain out of the registry's
    // chunk; `DeskSwitch.test.ts` resolves every name against `TRANSFORMERS`.
    /** The name of the transformer whose calls this desk makes. */
    transformerName?: string;
    aspect: string;
    desk: DeskComponent;
    displayName?: string;
    group?: string;
    /** What this desk is for, and what can be done on it (the app bar's info button). */
    help: DeskHelp;
    /**
     * The instruction types this desk's `residual` is derived without.
     *
     * Must match what the transformer's own `deriveResidual` call holds out; a mismatch makes the
     * plot collapse without any error. Empty where the desk plots the recording raw.
     */
    holdOut?: readonly InstructionType[];

    /**
     * The desk plots what its own call is handed, and is given the document as it stood just
     * before that call as `found`, beside the finished one.
     */
    plotsInput?: true;

    /**
     * The desk is given the recording as the corrections left it, as `msm`, rather than as the
     * whole chain left it, since later fitters write back into the recording.
     */
    plotsCorrected?: true;

    /**
     * The instruction types this desk writes into the picker's scope, where a part may not hold
     * its own map beside a global one (see `scopeLock.ts`).
     *
     * Leave out a desk whose transformer writes the same scope whatever the picker says.
     */
    writes?: readonly InstructionType[];

    /** The desk is the editor's alone, and the viewer's aspect menu leaves it out. */
    editOnly?: true;

    /**
     * What this desk needs before it can do anything; absent where it always can.
     *
     * Only for missing input, never for a desk that starts empty and fills as it is worked on.
     */
    unavailable?: Prerequisite;
}

/** The first prerequisite the document does not meet, in the order they are named. */
const allOf =
    (...checks: readonly Prerequisite[]): Prerequisite =>
    (facts) =>
        checks.map((check) => check(facts)).find((reason) => reason !== undefined);

/** A desk that draws or reads the recording wants one aligned. */
const needsRecording: Prerequisite = ({ aligned }) =>
    aligned > 0 ? undefined : 'Align a recording first.';

/** A desk whose subject is where the recording falls on the tick grid wants a `<tempo>`. */
const needsTempo: Prerequisite = ({ tempos }) =>
    tempos > 0 ? undefined : 'Draw a tempo first.';

/**
 * A desk that fits from the recording wants one reading chosen, since `deriveResidual` refuses
 * an alignment on more than one reading.
 */
const needsChoice: Prerequisite = ({ unchosen }) =>
    unchosen === 0 ? undefined : 'Choose a base text first.';

/** Which desk edits which aspect of the performance, in menu order. */
export const correspondingDesks: DeskEntry[] = [
    // [knowledge] Keep each group's entries adjacent: `AspectSelect` draws a divider wherever
    // `group` changes. The menu reads this list, so it must load nothing (desks are `lazy`).
    // The document itself.
    {
        transformerName: 'InsertMetadata',
        aspect: 'metadata',
        desk: lazy(() =>
            import('./metadata/MetadataDesk').then((m) => ({ default: m.MetadataDeskEntry })),
        ),
        group: 'document',
        help: {
            summary: 'Title and author, and what the document holds.',
        },
    },
    {
        transformerName: 'ProcessVoices',
        aspect: 'voices',
        desk: lazy(() => import('./voices/VoicesDesk').then((m) => ({ default: m.VoicesDesk }))),
        group: 'document',
        help: {
            summary: 'Which voice goes into which part.',
            actions: [
                { gesture: '⌘-click a notehead', does: 'add it to the selection, or drop it', edits: true },
                { gesture: '⌘-click a part', does: 'add it to the selection, to Combine', edits: true },
            ],
        },
        // Gated although the engraving draws without a recording: everything the desk does
        // comes from `msm`.
        unavailable: needsRecording,
    },
    // General: the desks whose subject is the recording rather than the performance.
    //
    // [knowledge] No `transformerName`: the chain does not run `AlignSource`, and the registry
    // test resolves every name against the chain's.
    {
        aspect: 'alignment',
        desk: lazy(() =>
            import('./alignment/AlignmentDesk').then((m) => ({ default: m.AlignmentDesk })),
        ),
        group: 'general',
        editOnly: true,
        help: {
            summary: 'The score as it was played.',
            actions: [
                { gesture: 'Click a coloured note', does: 'write it another way' },
                { gesture: '← →, + −', does: 'move the open note; make it longer or shorter' },
                { gesture: '[ ]', does: 'go to the previous or next alteration' },
            ],
        },
    },
    {
        aspect: 'source choice',
        displayName: 'Base Text',
        desk: lazy(() => import('./choice/ChoiceDesk').then((m) => ({ default: m.ChoiceDesk }))),
        transformerName: 'MakeChoice',
        group: 'general',
        help: {
            summary: 'Every reading on one roll, to take one from.',
            actions: [
                { gesture: '⌘-click a choice', does: 'add it to the selection' },
                { gesture: 'Shift-click a later note or press', does: 'reach the scope to it', edits: true },
                { gesture: 'Click a reading', does: 'open the roll symbol that sounds it', viewOnly: true },
                { gesture: '1–9', does: 'turn to that reading; after the last, to the base text' },
                { gesture: '[ ]', does: 'go to the previous or next difference' },
            ],
            key: [
                { mark: 'Thin grey bar', means: `the readings agree, within ${AGREE_MS} ms` },
                { mark: 'Braced bars', means: 'the readings differ' },
                { mark: 'Solid', means: 'the reading taken' },
                { mark: 'Dashed edge', means: 'no reading taken yet' },
                { mark: 'Pale, in brackets', means: 'set aside by a choice' },
                { mark: 'Height', means: 'how loud' },
                { mark: 'Figure beside a note', means: 'steps louder or softer than the reading taken' },
            ],
        },
        unavailable: ({ readings }) =>
            readings > 1
                ? undefined
                : readings === 1
                  ? 'Align a second recording first.'
                  : 'Align a recording first.',
    },
    {
        transformerName: 'Modify',
        aspect: 'corrections',
        desk: lazy(() =>
            import('./corrections/CorrectionsDesk').then((m) => ({ default: m.CorrectionsDesk })),
        ),
        group: 'general',
        help: {
            summary: 'What the roll scan read wrong. A drag is a draft until Apply.',
            actions: [
                { gesture: '⌘-press', does: 'add to the selection, or drop', edits: true },
                { gesture: 'Shift-press', does: 'reach the selection to it', edits: true },
                { gesture: 'Drag near a note’s right edge', does: 'move its release', edits: true },
                { gesture: '⌥-press a pedal line', does: 'add a vertex', edits: true },
                { gesture: '⇧⌥-press a handle', does: 'drop the vertex', edits: true },
                { gesture: '⇧⌥-press a pedal', does: 'drop the press', edits: true },
                { gesture: '⌥-press an empty lane', does: 'add a press', edits: true },
                { gesture: 'Rest on a dot of several notes', does: 'open it into its notes' },
                { gesture: 'Delete', does: 'take back the selected correction', edits: true },
                { gesture: '1–3', does: 'hear the roll as scanned, as corrected, or as drafted' },
            ],
        },
        unavailable: needsRecording,
        plotsCorrected: true,
    },
    // Description: desks that describe every dimension at once and write calls of the desks below.
    {
        transformerName: 'Describe',
        aspect: 'describe',
        desk: lazy(() =>
            import('./describe/DescribeDesk').then((m) => ({ default: m.DescribeDesk })),
        ),
        group: 'description',
        editOnly: true,
        help: {
            summary: 'The recording described in words. An expert turns each remark into calls.',
            actions: [
                { gesture: 'Drag along the roll', does: 'bracket a passage', edits: true },
                { gesture: 'Drag down the roll', does: 'box some notes', edits: true },
                { gesture: 'Drag from note to note', does: 'draw an arrow', edits: true },
                { gesture: 'Shift-click a note', does: 'add it to what is in hand, or let it go', edits: true },
                { gesture: 'Type', does: 'start a remark', edits: true },
                { gesture: 'Rest on a remark', does: 'hear what it wrote brought out' },
                { gesture: 'Backspace', does: 'delete the remark called up', edits: true },
                { gesture: 'Board: drag a call into a box', does: 'move it into that remark', edits: true },
                { gesture: 'Board: drag a call out of its box', does: 'leave it in no remark', edits: true },
                { gesture: 'Board: drop calls on “new remark”', does: 'say something new of them', edits: true },
                { gesture: 'Board: double-click a remark’s words', does: 'change them', edits: true },
                { gesture: 'Board: rest on a call', does: 'hear it alone' },
                { gesture: 'Board: click a box, then Play', does: 'hear that remark alone, everything else held back' },
            ],
        },
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'Take',
        aspect: 'take',
        desk: lazy(() => import('./take/TakeDesk').then((m) => ({ default: m.TakeDesk }))),
        group: 'description',
        editOnly: true,
        help: {
            summary: 'A few bars hummed and tapped along with, read as tempo and dynamics.',
            actions: [
                { gesture: 'Record', does: 'hum the leading voice, tap the beat on any key' },
            ],
        },
        unavailable: allOf(needsRecording, needsChoice),
    },
    // Timing, in chain order: arpeggiation fits before tempo (see `Order.ts`).
    {
        transformerName: 'InsertTemporalSpread',
        desk: lazy(() =>
            import('./arpeggiation/TemporalSpreadDesk').then((m) => ({
                default: m.TemporalSpreadDesk,
            })),
        ),
        displayName: 'Temporal Spread',
        aspect: 'arpeggiation',
        group: 'timing',
        help: {
            summary: 'Each chord’s spread and each grace figure.',
            actions: [
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        writes: ['ornament'],
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'InsertDynamicsGradient',
        desk: lazy(() =>
            import('./arpeggiation/DynamicsGradientDesk').then((m) => ({
                default: m.DynamicsGradientDesk,
            })),
        ),
        displayName: 'Dynamics Gradient',
        aspect: 'arpeggiation',
        group: 'timing',
        help: {
            summary: 'Each chord’s softest to loudest note, with the gradients over them.',
            actions: [
                { gesture: 'Click the handle', does: 'ramp from that height', edits: true },
                { gesture: 'Click the chord’s line', does: 'ramp over the measured extremes', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        writes: ['ornament'],
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'StylizeOrnamentation',
        desk: lazy(() =>
            import('./styles/OrnamentationStyles').then((m) => ({
                default: m.OrnamentationStyles,
            })),
        ),
        aspect: 'arpeggiation',
        displayName: 'Styles',
        group: 'timing',
        help: {
            summary: 'The fitted ornaments, clustered into shared definitions.',
        },
        plotsInput: true,
    },
    {
        transformerName: 'InsertTempo',
        desk: lazy(() => import('./tempo/TempoDesk').then((m) => ({ default: m.TempoDesk }))),
        aspect: 'tempo',
        group: 'timing',
        help: {
            summary: 'The recording’s tempo, with the tempo curves over it.',
            actions: [
                { gesture: 'Shift-click a box', does: 'add it to the selection', edits: true },
                { gesture: 'Shift+Alt-click a box', does: 'remove it', edits: true },
                { gesture: 'Drag in Draw mode', does: 'draw a curve; its shape sets the bend', edits: true },
                { gesture: 'Drag from a curve’s end', does: 'continue it', edits: true },
                { gesture: 'Click a box', does: 'open Base Text at its notes', viewOnly: true },
                { gesture: 'c', does: 'combine the selected boxes', edits: true },
                { gesture: 's', does: 'Split mode', edits: true },
                { gesture: 'Backspace', does: 'delete the selected boxes, else the selected call', edits: true },
            ],
        },
        writes: ['tempo'],
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'InsertRubato',
        desk: lazy(() => import('./rubato/RubatoDesk').then((m) => ({ default: m.RubatoDesk }))),
        aspect: 'rubato',
        group: 'timing',
        help: {
            summary: 'Each chord from its score date to where it was played.',
            actions: [
                { gesture: 'Click twice', does: 'mark a frame', edits: true },
                { gesture: 'c', does: 'combine similar neighbours', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        holdOut: ['rubato'],
        writes: ['rubato'],
        unavailable: allOf(needsRecording, needsChoice, needsTempo),
    },
    // Dynamics
    {
        transformerName: 'InsertDynamics',
        aspect: 'dynamics',
        desk: lazy(() =>
            import('./dynamics/DynamicsDesk').then((m) => ({ default: m.DynamicsDesk })),
        ),
        group: 'dynamics',
        help: {
            summary: 'The recorded velocities, with the dynamics curves over them.',
            actions: [
                { gesture: 'Click a dot', does: 'play from there' },
                { gesture: 'Drag across the plot', does: 'fit a curve between two anchors', edits: true },
                { gesture: 'Click in Guide mode', does: 'pencil in a guide', edits: true },
                { gesture: '↑ ↓', does: 'nudge the guide last picked', edits: true },
                { gesture: 'g', does: 'switch between Insert and Guide', edits: true },
                { gesture: 'Shift+Alt-click a guide', does: 'remove it', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        writes: ['dynamics'],
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'InsertMetricalAccentuation',
        desk: lazy(() =>
            import('./accentuation/AccentuationDesk').then((m) => ({
                default: m.AccentuationDesk,
            })),
        ),
        displayName: 'Metrical Accentuation',
        aspect: 'accentuation',
        group: 'dynamics',
        help: {
            summary: 'The velocity residual per chord, with the accentuation patterns over it.',
            actions: [
                { gesture: 'Click, then click again', does: 'mark a candidate range', edits: true },
                { gesture: 'Shift-click', does: 'move the candidate’s nearer end there', edits: true },
                { gesture: 'Shift+Alt-click the candidate', does: 'clear it', edits: true },
                { gesture: 'Shift-click a pattern', does: 'add it to the merge', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        holdOut: ['accentuationPattern'],
        writes: ['accentuationPattern'],
        // No tempo needed: the velocity residual renders without one.
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'InsertArticulation',
        aspect: 'articulation',
        desk: lazy(() =>
            import('./articulation/ArticulationDesk').then((m) => ({
                default: m.ArticulationDesk,
            })),
        ),
        displayName: 'Articulation',
        group: 'dynamics',
        help: {
            summary: 'Recorded against notated release, one bar per note.',
            actions: [
                { gesture: 'Shift-click a note', does: 'add it to the unit, or drop it', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        holdOut: ['articulation'],
        writes: ['articulation'],
        // No tempo needed: `relativeVelocity` measures without one.
        unavailable: allOf(needsRecording, needsChoice),
    },
    {
        transformerName: 'StylizeArticulation',
        aspect: 'articulation',
        displayName: 'Style',
        desk: lazy(() =>
            import('./styles/ArticulationStyles').then((m) => ({ default: m.ArticulationStyles })),
        ),
        group: 'dynamics',
        help: {
            summary: 'The articulations, clustered into shared definitions.',
        },
        plotsInput: true,
    },
    // Pedalling
    {
        transformerName: 'InsertPedal',
        aspect: 'pedalling',
        desk: lazy(() => import('./pedal/PedalDesk').then((m) => ({ default: m.PedalDesk }))),
        group: 'pedalling',
        help: {
            summary: 'Each recorded press, with the movements written for it, one lane per pedal.',
            actions: [
                { gesture: 'Click a press', does: 'write it as movements', edits: true },
                { gesture: 'Click the line of a written press', does: 'write it afresh', edits: true },
                { gesture: 'g', does: 'switch between Trace and Guide', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        holdOut: ['movement'],
        unavailable: allOf(needsRecording, needsChoice, needsTempo),
    },
    // The MPM itself.
    {
        aspect: 'markup',
        desk: lazy(() => import('./markup/MarkupDesk').then((m) => ({ default: m.MarkupDesk }))),
        group: 'markup',
        help: {
            summary: 'The MPM and the MSM as text.',
            actions: [
                { gesture: 'Click a line in the MPM', does: 'open the desk that wrote it' },
            ],
        },
    },
];

/** The transformers whose input some desk plots (see `plotsInput`), kept on every fit. */
export const PLOTTED_INPUTS: readonly string[] = correspondingDesks.flatMap(
    ({ plotsInput, transformerName }) => (plotsInput && transformerName ? [transformerName] : []),
);

/** The registry entry under a desk key, `displayName ?? aspect`. */
export const deskAt = (key: string): DeskEntry | undefined =>
    correspondingDesks.find((entry) => (entry.displayName ?? entry.aspect) === key);
