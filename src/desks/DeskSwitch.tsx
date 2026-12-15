import { lazy, type ComponentType } from 'react';
import type { ScopedTransformerViewProps } from './TransformerViewProps';
import type { Transformer } from '../fitting/transformers/Transformer';
import type { InstructionType } from '../fitting/instructions/index';
import { AGREE_MS } from './choice/differences';

/**
 * What a desk is, as far as the registry is concerned.
 *
 * Every desk is handed the same bag, so the registry can hold them all at one type. A desk
 * written against its own transformer (`ScopedTransformerViewProps<InsertTempo>`) is assignable
 * because props are checked contravariantly: one whose `addTransformer` accepts only an
 * `InsertTempo` can be handed the editor's, which accepts any `Transformer`. No `any` needed.
 */
type DeskComponent = ComponentType<ScopedTransformerViewProps<Transformer>>;

/**
 * What a desk is allowed to know about the document when it says whether it has work to do.
 *
 * Counts rather than the alignment itself. The aspect menu imports this module and is on screen
 * before any desk is open, so handing it a fitted document would make every desk's availability a
 * function of the whole chain's output. `App` reads each count and passes it here.
 */
export interface DocumentFacts {
    /**
     * How many readings of the score are in hand — `<recording>` elements, before any choice.
     *
     * Counted off the alignment as loaded, for the reason `Alignment.sources` records.
     */
    readings: number;
    /**
     * How many notes the recording placed, likewise off the alignment as loaded.
     *
     * `asMSM` keeps a note only where the MEI's `<performance>` timed it, so zero is a score
     * nothing has been played against yet. Distinct from {@link readings}, which counts the
     * `@source` those notes name: a `<when>` outside any `<recording>` names no reading while
     * placing its note perfectly well.
     */
    aligned: number;
    /**
     * How many `<tempo>` the performance carries, over every scope.
     *
     * The whole document rather than the scope the picker is on, since the menu is drawn before a
     * desk is open. It under-gates by design: a tempo in one part opens the desk for every part.
     */
    tempos: number;
    /**
     * How many score notes the alignment still holds more than one row of.
     *
     * Off the alignment **as the chain left it**, unlike {@link readings}, which counts what the
     * document arrived with and never changes. This clears exactly when a `MakeChoice` has
     * collapsed the readings, and a ranged choice leaves it standing for the notes outside that
     * range.
     *
     * A count of notes rather than of the rows they are spread over, so it says the same thing
     * whether the document holds two takes or three. Notes only: a pedal on several readings
     * arrives with notes on several readings.
     */
    unchosen: number;
}

/**
 * Why a desk has nothing to do for the document in hand, or undefined while it has.
 *
 * The menu greys the entry and puts this in a tooltip, as the toolbar does for a control the
 * selection cannot reach. It names the remedy as well as the lack, so the reader is not left to
 * guess what makes the desk come back.
 */
type Prerequisite = (facts: DocumentFacts) => string | undefined;

/**
 * One thing the reader can do on a desk.
 *
 * A key counts as a gesture here. Splitting the two would buy a heading on the five desks that
 * have both and an empty half on the rest, and the reader is looking for "how do I do X", not for
 * which input device X belongs to.
 */
export interface DeskAction {
    /** How it is performed — `Shift-click a box`, `Drag in Draw mode`, `Esc`. */
    gesture: string;
    /** What it does. A phrase, MPM assumed. */
    does: string;
    /**
     * The gesture edits the document, so the viewer does not offer it and its help leaves it
     * out. Absent on one that only reads: selecting, hearing, scrolling.
     */
    edits?: true;
    /**
     * The gesture is the viewer's alone, so the editor's help leaves it out: the editor gives the
     * same gesture work of its own, or none.
     */
    viewOnly?: true;
}

/**
 * What a desk is for, and what can be done on it.
 *
 * Here rather than in each desk, because the aspect menu and the app bar are what the reader asks
 * from and neither has loaded the desk yet (see `lazy` below). Required, so a new desk cannot ship
 * without it; `DeskSwitch.test.ts` checks the rows are filled in.
 */
export interface DeskHelp {
    /** What the desk shows, in a line. */
    summary: string;
    /** Pointer first, then keys. Absent on a desk that is only read. */
    actions?: readonly DeskAction[];
    /**
     * What the marks on the desk mean, where its own legend has room only for a word each. Absent
     * where the plot says it itself.
     */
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
    /**
     * The transformer whose calls this desk makes, **by name**.
     *
     * A name rather than the class: the editor only ever reads `.name` off it, to find the desk
     * that made a saved call, and importing fourteen classes for fourteen strings would pull the
     * whole fitting chain into the registry's chunk. The aspect menu imports the registry and is
     * on screen before any desk is open.
     *
     * Nothing checks these at compile time, and a type could not do it honestly, since the list
     * would be hand-maintained beside this one and drift the same way. `DeskSwitch.test.ts`
     * resolves every name against the real transformer registry, catching a typo, a rename and a
     * removal alike.
     */
    transformerName?: string;
    aspect: string;
    desk: DeskComponent;
    displayName?: string;
    group?: string;
    /** What this desk is for, and what can be done on it — the info button in the app bar. */
    help: DeskHelp;
    /**
     * The instruction types this desk's `residual` must be derived **without**.
     *
     * A correctness requirement rather than a presentation choice, which is why it is declared
     * here rather than left to each desk to remember.
     *
     * A desk plotting a residual plots *what its own dimension still has to account for*, which
     * is only that quantity if its own dimension is held out of the probe. Get it wrong and the
     * failure conceals itself: the accentuation desk's dots collapse toward zero the moment a
     * pattern is inserted, so the beat you drew a cell around is the one that disappears and the
     * desk looks like it is working.
     *
     * The transformer's own `deriveResidual` call is the authority and these match it.
     * `InsertRubato` holds out `rubato`, `InsertArticulation` `articulation`, `InsertPedal`
     * `movement`, `InsertMetricalAccentuation` `accentuationPattern`.
     *
     * Empty where a desk plots the recording raw: the dynamics desk draws recorded velocity, the
     * arpeggiation desks read recorded onsets, and neither wants anything subtracted.
     */
    holdOut?: readonly InstructionType[];

    /**
     * The desk plots what its own call is handed rather than what it leaves, and is given the
     * document as it stood just before that call ran, as `found`, beside the finished one.
     *
     * For the two style desks, whose call moves what the fitters measured into shared definitions
     * and takes it off the instructions — `StylizeOrnamentation` clears every ornament's draft,
     * `StylizeArticulation` repoints each articulation at its cluster's mean and drops the largest
     * cluster's instructions for a `defaultArticulation`. Plotted over the finished document, the
     * reconstruction's 97 fitted spreads drew as no ornament at all.
     *
     * A hold-out of a call, where {@link holdOut} is one of instruction types, and declared here
     * for the same reason: a desk left to remember it draws an empty plot that reads as nothing to
     * draw.
     */
    plotsInput?: true;

    /**
     * The desk is given the recording as the corrections left it, as `msm`, rather than as the
     * whole chain did.
     *
     * For the corrections desk, whose subject is what the roll recorded. Some fitters write back
     * into the recording once they have read it — `InsertDynamicsGradient` reduces a rolled chord
     * to the one velocity its ramp starts from, `InsertTemporalSpread` its onsets to one — and over
     * what they leave, a chord would show one velocity and one onset where the roll has several,
     * and a correction made there would be made to a value the roll never held.
     */
    plotsCorrected?: true;

    /**
     * The instruction types this desk writes **into whichever scope the picker is on**, where a
     * part may not hold its own map beside a global one.
     *
     * MPM does not merge the two: a part's own map of a type shadows the global one outright.
     * Declaring the type here greys out whichever scope is not the one already set; `scopeLock.ts`
     * has the rule and the reasoning.
     *
     * The emphasis is the condition for declaring anything at all. Three desks that do write
     * instructions are absent, because for them the picker decides nothing: `InsertPedal` writes
     * `requireMap(mpm, 'movement', 'global')` whatever the picker says, and both style
     * transformers loop over `scopesOf(mpm)`. A lock there would describe a choice the reader
     * does not have.
     */
    writes?: readonly InstructionType[];

    /**
     * The desk is the editor's alone, and the viewer's aspect menu leaves it out.
     *
     * For a desk whose subject is work on the document rather than what the reconstruction says,
     * and which has nothing to show a reader that another desk does not show better.
     */
    editOnly?: true;

    /**
     * What this desk needs before it can do anything, or nothing where it always can.
     *
     * An unmet prerequisite greys the entry and says why; see {@link Prerequisite}.
     *
     * Only for a desk whose *input* is missing, never for one that starts empty and fills as it is
     * worked on. The tempo desk opens onto a blank skyline and that is where a tempo comes from.
     * The rubato desk opens onto a blank row because there is no tempo to be rubato against, and
     * nothing done on it can change that.
     */
    unavailable?: Prerequisite;
}

/**
 * The first prerequisite the document does not meet, in the order they are named.
 *
 * So a desk that wants a tempo names the recording first: with nothing aligned there is no tempo
 * to draw either, and being sent to the tempo desk to fit one would be a second dead end.
 */
const allOf =
    (...checks: readonly Prerequisite[]): Prerequisite =>
    (facts) =>
        checks.map((check) => check(facts)).find((reason) => reason !== undefined);

/**
 * Every desk that draws or reads the recording wants one in hand.
 *
 * Zero aligned notes is a blank surface with no gesture on it that can write anything: the plots
 * are `msm.end` wide, which is 0, and the chords they draw from are empty. The desks that read
 * the MPM or the score instead are not gated, since the markup and metadata desks both have
 * something to do before a note has been played.
 *
 * The voices desk is the one gated over a surface that is not blank; its entry says why.
 */
const needsRecording: Prerequisite = ({ aligned }) =>
    aligned > 0 ? undefined : 'Align a recording first.';

/**
 * The two desks whose subject is where the recording falls on the *tick* grid.
 *
 * Only a `<tempo>` puts it there. Without one `residual.of(note)?.tickDate` is undefined for every
 * note, so the rubato desk draws no hooks and `InsertRubato` returns having logged, while the
 * pedal desk draws no presses and `InsertPedal` writes no `<movement>`.
 *
 * The articulation desk reads the same domain and is deliberately not gated. Three of its four
 * aspects go unmeasured without a tempo, but `relativeVelocity` comes off the rendered velocity
 * and still measures, and its unit dialog disables the other three meanwhile.
 */
const needsTempo: Prerequisite = ({ tempos }) =>
    tempos > 0 ? undefined : 'Draw a tempo first.';

/**
 * Every desk that fits *from* the recording wants to know which recording it is fitting.
 *
 * A desk measures one row of the alignment at a time, and while the readings stand side by side a
 * score note has a row per take, each with its own velocity and onset under the one `xml:id`.
 * Nothing says which is on screen. `Alignment.build` keeps the first row of an id, so a plot may
 * be read against another take's rendering, and the arpeggiation desks frame a chord from the
 * earliest onset in any take to the latest, a spread no performance played.
 *
 * There is no residual to plot either: `deriveResidual` refuses an alignment on more than one
 * reading rather than answering off whichever row it kept.
 *
 * Three desks are not gated, the takes being their subject rather than their input: the alignment
 * desk is where a further recording comes from, Base Text is the remedy this points at, and the
 * corrections desk edits the recording itself.
 */
const needsChoice: Prerequisite = ({ unchosen }) =>
    unchosen === 0 ? undefined : 'Choose a base text first.';

/**
 * Which desk edits which aspect of the performance.
 *
 * Grouping calls and saying what a group claims is a step of its own, so it has a desk of its own
 * here beside the desks that edit a single dimension.
 *
 * Three transformers appear in no call of the reconstruction and are kept all the same, because
 * these desks put controls on them: the rubato Combine button, the ornamentation Style desk, and
 * `MakeDefaultArticulation`. `Order.ts` records that reasoning.
 *
 * Desks are `lazy`, so one arrives when it is opened. This module holds only what the aspect menu
 * needs to list a desk: its aspect, its group, the name it shows. The menu is built from this
 * list, so the list must stay readable without loading anything.
 */
export const correspondingDesks: DeskEntry[] = [
    // The document itself. A group of its own, so the menu sets it apart.
    //
    // It claims `InsertMetadata` as the voices desk claims `ProcessVoices`: the title and author
    // are the options of the chain's one call of that name, which this desk edits in place
    // (`workReducer`), so a link to that call opens here. It writes no instruction and declares no
    // `writes`, and the call names no scope, so opening it leaves the picker where it was.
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
    // Beside metadata, in the document's own group: which MEI voice goes into which MSM part is a
    // statement about the score's encoding rather than about a dimension of the sound, and it is
    // upstream of everything — it decides what the scope picker offers every other desk.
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
        // No hold-out: this desk plots no residual. It draws the score verovio engraves, coloured
        // by the part the chain resolved, and there is nothing for the MPM to explain away when
        // the subject is which staff a note is written on.
        //
        // Gated even though the engraving draws in full without a recording, which is the one
        // place this list makes that call. Everything the reader can do here comes out of `msm`:
        // the parts the score is coloured by, the voices the picker offers, and the bars
        // `tickRange` takes a range from. Ungated it is a whole score that answers no click,
        // reachable over any MEI whose `<performance>` times some notes but not all.
        unavailable: needsRecording,
    },
    // General: the three desks whose subject is the recording rather than the performance, in the
    // order they are used. This one is first because nothing else can say anything until the
    // score and the recording have been put note against note, and the takes it writes are what
    // Base Text then chooses between.
    //
    // No `transformerName`: the `AlignSource` call it writes is one the chain does not run (see
    // `chain.ts`), and the registry tests resolve every name here against the chain's. An `AlignSource`
    // writes no instruction either, so the markup desk never offers one, and a link to one, which
    // only the editor's document can hold, selects it where the reader is.
    //
    // The editor's alone: aligning needs the takes as MIDI, which the published reconstruction
    // does not carry, and what it settles is in the score every other desk draws.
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
        // A choice needs something to choose between. With one take every preference the dialog
        // offers names the same recording, so a `MakeChoice` can only restate the document while
        // still discarding a note wherever two parts sound the same pitch at the same moment,
        // which is what its equivalence groups are keyed on.
        unavailable: ({ readings }) =>
            readings > 1
                ? undefined
                : readings === 1
                  ? 'Align a second recording first.'
                  : 'Align a recording first.',
    },
    // Beside Base Text: these two edit the *recording* rather than the performance, the one
    // distinction the menu's groups can make that the aspect names cannot.
    //
    // Its place in the array is load-bearing. `AspectSelect` draws a divider wherever `group`
    // changes from one entry to the next, so an entry written away from its group splits that
    // group in two on screen.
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
        // No hold-out: like the dynamics desk, this one plots the recording raw. There is nothing
        // for the MPM to explain away when the subject is what the roll scan read.
        unavailable: needsRecording,
        plotsCorrected: true,
    },
    // The describe desk, between the desks that settle the recording and the desks that each
    // describe one dimension of it: it describes all of them at once, in the reader's words, and
    // what it writes are calls of the desks below. A group of its own, so the menu sets it apart.
    //
    // It claims `Describe`, the remark. The calls a remark resolves to are plain calls of the
    // other desks and open there; a link to the remark itself opens here.
    //
    // No hold-out, and nothing of what the fit hands a desk: it runs the document itself, with
    // what is assumed where nothing is described (`src/fitting/description`). No `writes` either:
    // a remark's steps name their own scopes, and the picker decides nothing here.
    //
    // The editor's alone: a remark is work on the document, and what it comes to are calls of
    // the desks below, which the viewer offers. The reconstruction's remarks are read on
    // welte225.org, over their passages.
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
        // The roll is the recording, and a remark is fitted to it: with the readings still side
        // by side there is no one recording to read, and the run refuses the document.
        unavailable: allOf(needsRecording, needsChoice),
    },
    // The take desk, beside the describe desk and for the same reason: it describes every
    // dimension at once, in a voice rather than in words, and what it writes are calls of the
    // desks below.
    //
    // It claims `Take`. The calls a take is read as are plain calls of the tempo, dynamics,
    // rubato, accentuation and arpeggiation desks and open there; a link to the take itself opens
    // here. No hold-out and no `writes`: it reads the recording as played, its own way
    // (`src/fitting/take`), and writes into the global scope whatever the picker says.
    //
    // The editor's alone: a take is a voice recorded at the microphone, and what it is for is
    // the calls it is read as, which only the editor can write.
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
        // The roll is the recording as played: one reading of it, aligned.
        unavailable: allOf(needsRecording, needsChoice),
    },
    // Timing, top to bottom in the order the work is done. Arpeggiation before tempo, because
    // that is where the chain puts it: `InsertDynamicsGradient` and `InsertTemporalSpread` run
    // before `InsertTempo` in `Order.ts`, reading onsets in the recording's own domain, which a
    // fitted tempo has rewritten by the time the tempo desk is done.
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
        // Both arpeggiation desks write the same `<ornamentMap>`, so either one of them having
        // filled a scope locks the other's picker the same way. That is the document's doing, not
        // a coupling between the desks: it is one map per scope either way.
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
        // The recording, and only the recording: the skyline is the recording's own inter-onset
        // intervals, so this desk is where a tempo comes from and cannot want one.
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
        // No tempo: the residual this plots is the velocity half, which espressivo renders
        // whether or not anything has placed the notes on the tick grid.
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
        // Recording only — see the note on `needsTempo` for why this desk is left open without one.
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
            summary: 'Each recorded press, with the movements written below.',
            actions: [
                { gesture: 'Click a press', does: 'write it as movements', edits: true },
                { gesture: 'g', does: 'switch between Trace and Guide', edits: true },
                { gesture: 'Backspace', does: 'remove the selected call', edits: true },
            ],
        },
        // A recorded pedal has no symbolic date of its own; the residual is the only thing that
        // can put one on the tick grid at all.
        holdOut: ['movement'],
        unavailable: allOf(needsRecording, needsChoice, needsTempo),
    },
    // The artefact itself. Last, and a group of its own, because it is what every desk above it
    // has been writing rather than another aspect of the performance. Named for what it shows:
    // MPM is Music Performance Markup.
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

/**
 * The transformers whose input some desk plots, for every fit to keep — see `plotsInput`.
 *
 * All of them on every fit rather than the open desk's alone: asking for another one when the desk
 * changes would cost a fold of seconds per switch, where keeping each costs a serialization.
 */
export const PLOTTED_INPUTS: readonly string[] = correspondingDesks.flatMap(
    ({ plotsInput, transformerName }) => (plotsInput && transformerName ? [transformerName] : []),
);
