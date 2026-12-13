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
     * arrives with notes on several readings, and mixing the two kinds into one number would make
     * the message it appears in unsayable.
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
    aligned > 0 ? undefined : 'No recording is aligned yet. Align one first.';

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
    tempos > 0 ? undefined : 'No tempo yet. Draw one on the tempo desk first.';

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
    unchosen === 0
        ? undefined
        : `${unchosen} notes are still on more than one reading. Choose a base text first.`;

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
            summary:
                'Title and author, set as a title page, over a count of what the document holds.',
            actions: [
                {
                    gesture: 'Click a line',
                    does: 'edit it in place. Leaving the field commits',
                    edits: true,
                },
                { gesture: 'Enter', does: 'commit and leave the field', edits: true },
                { gesture: 'Esc', does: 'discard the edit', edits: true },
            ],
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
            summary:
                'Which MEI voice goes into which MSM part: the engraved score coloured by part, ' +
                'with the parts listed beside it.',
            actions: [
                { gesture: 'Click a notehead', does: 'select that note', edits: true },
                {
                    gesture: '⌘-click a notehead',
                    does: 'add it to the selection, or drop it',
                    edits: true,
                },
                { gesture: 'Hover a part', does: 'fade every other part in the score' },
                { gesture: 'Click a part', does: 'select it alone', edits: true },
                {
                    gesture: '⌘-click a part',
                    does: 'add it. Two or more allow Combine',
                    edits: true,
                },
                {
                    gesture: 'Click a voice chip',
                    does: 'pick that voice whole, for Move to…',
                    edits: true,
                },
                { gesture: 'Esc', does: 'drop the notes, the voice and the parts', edits: true },
                {
                    gesture: 'Enter, Esc in a name field',
                    does: 'commit, revert the rename',
                    edits: true,
                },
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
            summary:
                'The score as it was played. A recording added here is put note against note ' +
                'with the score at once, and what was played differently is written into it: ' +
                'added notes green, notes left out red, changed notes violet. Each place can be ' +
                'heard where it is decided, and whatever is changed here goes into the score ' +
                'by itself.',
            actions: [
                {
                    gesture: 'Click a coloured note',
                    does: 'open its bar, and write it another way: as notes, as grace notes or as an ornament sign',
                },
                {
                    gesture: '← →, + −',
                    does: 'move the note along the bar; make it longer or shorter',
                },
                { gesture: 'Click elsewhere in the score', does: 'close it' },
                { gesture: 'Space, or ▶', does: 'play the recording, as far as the range slider reaches' },
                { gesture: 'Drag the range slider', does: 'narrow what Play plays of the recording' },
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
            summary:
                'Every reading on one roll: where it strikes and releases each note, each bar as ' +
                'tall as the note is loud, and the pedalling beneath. A note is in the colours of ' +
                'its readings only where they differ in time, and grey where they agree; beside ' +
                'it, by how many steps a reading strikes it louder or softer, the fainter the ' +
                'fewer. A reading is taken for the velocity, the timing or the pedalling, for the ' +
                'piece or for a narrower scope. The choices made are the marks over the roll, in ' +
                'the colour of the reading each prefers.',
            actions: [
                {
                    gesture: 'Click a choice over the roll',
                    does: 'select it, and mark the notes it was made for; ⌘-click adds it, a second click lets it go',
                },
                { gesture: '✕ on a selected choice', does: 'take it back', edits: true },
                {
                    gesture: '‹ ›',
                    does: 'go to the places where the readings differ in time',
                },
                { gesture: 'Click a note', does: 'scope the choice to it', edits: true },
                {
                    gesture: 'Click a press',
                    does: 'scope a choice of the pedalling to the stretch it is held over',
                    edits: true,
                },
                {
                    gesture: 'Click a reading',
                    does: 'open the symbol of the roll that sounds it',
                    viewOnly: true,
                },
                {
                    gesture: '⌘-click a note',
                    does: 'add it, where a note scope is already standing',
                    edits: true,
                },
                {
                    gesture: 'Shift-click a later note or press',
                    does: 'reach from the scope to it',
                    edits: true,
                },
                {
                    gesture: 'Make Choice',
                    does: 'take the velocity, the timing or the pedalling of a reading for what is scoped, or for the whole piece where nothing is',
                    edits: true,
                },
                {
                    gesture: 'Space, or ▶',
                    does: 'play the bars of the scope, or the whole piece, as the choices take it or as the reading chosen beside ▶ has it; Space stops whatever plays',
                },
                {
                    gesture: 'The menu beside ▶',
                    does: 'play the passage as the base text or a reading has it, or turn to it from where the music is',
                },
                {
                    gesture: '▶ beside a reading',
                    does: 'play the passage as that reading recorded it, or turn to it from where the music is',
                },
                { gesture: '1–9', does: 'turn to the reading of that number, or after the last to the base text' },
                { gesture: 'Loop', does: 'play the passage over and over, to switch readings while it repeats' },
            ],
            key: [
                {
                    mark: 'A mark over the plot',
                    means: 'a choice: the reading it prefers, by its colour, for what, and over the stretch it is as wide as',
                },
                {
                    mark: 'One thin grey bar',
                    means: `every reading times the note, or makes the press in the pedal lanes, alike, within ${String(AGREE_MS)} ms where it begins and ends`,
                },
                {
                    mark: 'Braced bars, in colour',
                    means: 'the readings time the note or make the press differently: a bar for each, whose tooltip says how far it begins and lasts apart from the reading taken, or else the first; a reading that does not press there leaves its place empty',
                },
                {
                    mark: 'The taller lines at the ends of a bar',
                    means: 'where its reading strikes and releases the note, or puts the pedal down and lifts it, to read down the braced bars which is first',
                },
                { mark: 'Grey band', means: 'a place where the readings differ, which ‹ › go to' },
                { mark: 'Solid bar', means: 'the reading whose timing or pedalling was taken' },
                { mark: 'Dashed edge', means: 'no reading of the note or the press has been taken yet' },
                { mark: 'In round brackets, pale', means: 'a reading a choice set aside, whose tooltip is struck through' },
                { mark: 'A dot edged in black', means: 'on the velocity plot, the reading whose velocity was taken' },
                { mark: 'A line between dots', means: 'joins the readings of one note on the velocity plot' },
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
                  ? 'The score has one recording, so there is no other reading to prefer.'
                  : 'No recording has been aligned into the score yet.',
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
            summary:
                'What the roll scan read wrong. A correction edits the recording itself, so it ' +
                'writes no instruction; a drag is a draft until Apply.',
            actions: [
                { gesture: 'Press a note or pedal', does: 'select it', edits: true },
                { gesture: '⌘-press', does: 'add it to the selection, or drop it', edits: true },
                { gesture: 'Shift-press', does: 'reach from the selection to it', edits: true },
                {
                    gesture: 'Drag up or down',
                    does: 'shift velocity by whole steps, on the Velocity plot',
                    edits: true,
                },
                {
                    gesture: 'Drag sideways',
                    does: 'shift the onset, on the Timing plot. Near the right edge, the release',
                    edits: true,
                },
                {
                    gesture: 'Drag a handle',
                    does: 'move that vertex of the pedal line',
                    edits: true,
                },
                {
                    gesture: 'Drag a flat run',
                    does: 'raise or lower the hold, both ends together',
                    edits: true,
                },
                {
                    gesture: '⌥-press the line',
                    does: 'add a vertex there, and drag it',
                    edits: true,
                },
                { gesture: '⇧⌥-press a handle', does: 'drop that vertex', edits: true },
                { gesture: '⇧⌥-press a pedal', does: 'drop the press', edits: true },
                { gesture: '⌥-press an empty lane', does: 'add a press there', edits: true },
                { gesture: 'Hover a dot', does: 'sound the chord there, on the Velocity plot' },
                {
                    gesture: 'Rest on a dot of several notes',
                    does: 'open it into its notes by name, each to press and drag on its own; its “all” slot is the whole dot',
                },
                {
                    gesture: 'Expand…',
                    does: 'map a range of recorded values onto another, for the selection or, with none, for everything',
                    edits: true,
                },
                {
                    gesture: 'Esc',
                    does: 'drop the selection and the drawn correction',
                    edits: true,
                },
                {
                    gesture: 'Click a correction in the list',
                    does: 'select it and ring what it changed',
                },
                {
                    gesture: 'Edit… beside a correction',
                    does: 'change its amount, or the points of an expansion',
                    edits: true,
                },
                {
                    gesture: 'Delete, or ✕ beside a correction',
                    does: 'take the selected correction back',
                    edits: true,
                },
                {
                    gesture: 'Space, or ▶',
                    does: 'play the bars of the selection, or of the line being drawn, or the whole piece',
                },
                {
                    gesture: 'The menu beside ▶, or 1–3',
                    does: 'hear the roll as scanned, as corrected, or with the drag not yet applied, from where the music is',
                },
                { gesture: 'Loop', does: 'play the passage over and over, to switch while it repeats' },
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
            summary:
                'The recording as a piano roll, its notes by their spelling: every note as the MPM so far ' +
                'renders it, over a gray shadow where it was played. What is said of it is ' +
                'written on the roll in words, and an expert turns each remark into calls of ' +
                'the other desks.',
            actions: [
                {
                    gesture: 'Drag along the roll',
                    does: 'hold a passage in a brace, to say something of it',
                    edits: true,
                },
                { gesture: 'Drag down the roll', does: 'box some of its notes', edits: true },
                {
                    gesture: 'Drag from one note to another',
                    does: 'draw an arrow: where the playing is going',
                    edits: true,
                },
                { gesture: 'Click a note', does: 'take it in hand', edits: true },
                {
                    gesture: 'Shift-click a note',
                    does: 'add it to what is in hand, or let it go',
                    edits: true,
                },
                {
                    gesture: 'Type',
                    does: 'write the remark. With nothing in hand it is about the whole piece',
                    edits: true,
                },
                { gesture: 'Enter', does: 'say the remark, and have it turned into steps', edits: true },
                { gesture: 'Esc', does: 'drop what is being written, or put a remark away' },
                {
                    gesture: 'Click a remark',
                    does: 'call it up: who answered, what each step became, and a link to every call',
                },
                {
                    gesture: 'Replace, or Keep',
                    does:
                        'say what becomes of what was drawn by hand where a remark would take ' +
                        'its place. Kept, the remark stands behind it',
                    edits: true,
                },
                {
                    gesture: 'Rest on a remark',
                    does: 'hear its passage with what it wrote brought out and the rest held back',
                },
                {
                    gesture: 'all / base text / interpretation',
                    does:
                        'show every remark, or only those on which reading is taken and what the roll ' +
                        'read wrong, or only those on what the pianist made of it',
                },
                { gesture: 'Click nothing, or the ruler', does: 'set the line to play from' },
                { gesture: 'Space, or ▶', does: 'play the roll from the line, or stop' },
                { gesture: 'The menu beside ▶', does: 'hear the roll as played, or as the MPM renders it, from where the music is' },
                {
                    gesture: 'Hover the match',
                    does: 'open the one figure into the four it is made of',
                },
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
            summary:
                'A few bars of the recording, hummed and tapped along with. VocalTractLab reads the ' +
                'voice back as breathing, effort and lips; where the effort grows, turns or breathes ' +
                'one tempo and one dynamics call ends and the next begins, the taps place the beat, ' +
                'and what the roll does within the beats is read as rubato and accents.',
            actions: [
                {
                    gesture: 'Space, or ▶',
                    does: "hear the bars chosen with the bar before them, or the take, or the model's copy of it, as chosen beside ▶",
                },
                {
                    gesture: 'Record',
                    does: 'play the bars and record the microphone: hum the leading voice, tap the beat on any key. Use headphones',
                },
                { gesture: 'Esc', does: 'stop playing, or recording' },
                {
                    gesture: 'Change a setting',
                    does: 'read the take again, without inverting the voice again',
                },
                {
                    gesture: 'Write into the document',
                    does: 'put the take in, with the calls it was read as; or, where it is in already, its calls anew',
                    edits: true,
                },
                {
                    gesture: 'Replace, or Keep',
                    does: 'say what becomes of the calls made by hand inside the bars',
                    edits: true,
                },
                { gesture: 'Click a take', does: 'call it up again, its voice read anew' },
                { gesture: 'Remove', does: 'take a take out, with its calls', edits: true },
                { gesture: 'Open a take', does: 'read a take saved by the prototype: its .wav and its .json' },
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
            summary:
                "Each chord's measured onset spread as a block, and each grace figure from " +
                'its first grace note to its principal in a colour of its own, over the local ' +
                'tempo variance, with the spreads already written in a strip below.',
            actions: [
                {
                    gesture: 'Hover a chord or a grace figure',
                    does: 'sound it, and read its frame in ms; a figure also names its grace notes',
                },
                { gesture: 'Click a chord', does: 'select it for Insert', edits: true },
                {
                    gesture: 'Click a grace figure',
                    does: 'select it for Insert, which writes it on its principal',
                    edits: true,
                },
                {
                    gesture: 'Click a grace figure that is written',
                    does: 'select the call that wrote it',
                },
                {
                    gesture: 'Insert Default',
                    does: "spread every chord in the scope whose roll is longer than the dialog's "
                        + 'Duration Threshold, in ms',
                    edits: true,
                },
                {
                    gesture: 'Insert All',
                    does: 'write every grace figure in the scope as an ornament on its principal',
                    edits: true,
                },
                {
                    gesture: 'Hover a written spread',
                    does: 'audition the roll or the figure as that ornament specifies it',
                },
                { gesture: 'Click a written spread', does: 'select the call that wrote it' },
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
            summary:
                "The recorded velocities over time: a hull joining each chord's softest and " +
                "loudest note to the next chord's, with the gradients already written over it.",
            actions: [
                {
                    gesture: 'Hover a chord',
                    does: 'sound it. A handle follows the pointer up and down',
                },
                {
                    gesture: 'Click the handle',
                    does: 'write a ramp with its zero at that height',
                    edits: true,
                },
                {
                    gesture: "Click the chord's line",
                    does: 'write a ramp over the measured extremes',
                    edits: true,
                },
                { gesture: 'Click a written gradient', does: 'select the call that wrote it' },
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
            summary:
                'One point per fitted ornament, frame offset against frame length as the fitters ' +
                'measured them, coloured by the definition the clustering puts it in.',
            actions: [
                {
                    gesture: 'Drag a tolerance',
                    does: 're-cluster the preview. Nothing is written until Stylize Ornaments',
                    edits: true,
                },
            ],
        },
        plotsInput: true,
    },
    {
        transformerName: 'InsertTempo',
        desk: lazy(() => import('./tempo/TempoDesk').then((m) => ({ default: m.TempoDesk }))),
        aspect: 'tempo',
        group: 'timing',
        help: {
            summary:
                "The recording's tempo as a skyline of boxes against seconds, with the tempo " +
                'curves already in the document drawn over it.',
            actions: [
                { gesture: 'Hover a box', does: 'sound the passage it covers' },
                { gesture: 'Click a box', does: 'select it alone', edits: true },
                {
                    gesture: 'Click a box',
                    does: 'open Base Text at the notes it begins with, to follow them back to the roll',
                    viewOnly: true,
                },
                { gesture: 'Shift-click a box', does: 'add it to the selection', edits: true },
                { gesture: 'Shift+Alt-click a box', does: 'remove it', edits: true },
                {
                    gesture: 'Drag in Draw mode',
                    does: 'draw a curve. The whole stroke is fitted, so its shape sets the bend',
                    edits: true,
                },
                {
                    gesture: "Drag from a curve's end",
                    does: "continue it at that curve's beat length",
                    edits: true,
                },
                {
                    gesture: 'Click a box in Split mode',
                    does: 'split it in the middle of its tick range',
                    edits: true,
                },
                {
                    gesture: 'Hover a written curve',
                    does: 'hear the passage re-timed by it, over a click',
                },
                { gesture: 'Click a written curve', does: 'select the call that wrote it' },
                { gesture: 'Esc', does: 'deselect, and cancel the stroke in hand', edits: true },
                { gesture: 'c', does: 'combine the selected boxes', edits: true },
                { gesture: 's', does: 'toggle Split mode', edits: true },
                {
                    gesture: 'Backspace',
                    does: 'delete the selected boxes, else remove the selected call',
                    edits: true,
                },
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
            summary:
                'Every chord hooked from its score date to where the recording put it, with ' +
                'rubato held out of the fit, so the displacement drawn is what a rubato would ' +
                'have to account for.',
            actions: [
                { gesture: 'Hover the row', does: 'sound the nearest date, and read its tick' },
                {
                    gesture: 'Click twice',
                    does: 'mark a frame between the two dates, either order',
                    edits: true,
                },
                {
                    gesture: 'Click again',
                    does: 'start a new frame, discarding the last',
                    edits: true,
                },
                { gesture: 'Click the frame', does: 'audition the passage it covers', edits: true },
                {
                    gesture: 'Click a written rubato',
                    does: 'hear its frame warped, and select the call that wrote it',
                },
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
            summary:
                'One dot per recorded velocity per chord, with the fitted dynamics curves over ' +
                'them and a grey ghost where a velocity was corrected by hand. A curve is fitted ' +
                'between two anchors: a chord onset, or a guide pencilled in on the ' +
                'grid where the recording sounds nothing.',
            actions: [
                { gesture: 'Hover a dot', does: 'sound the chord there' },
                { gesture: 'Click a dot', does: 'play from that date to the end' },
                {
                    gesture: 'Drag across the plot',
                    does: 'fit a curve between two anchors, in Insert mode',
                    edits: true,
                },
                {
                    gesture: 'Click a dot in Guide mode',
                    does: 'pencil in a guide there',
                    edits: true,
                },
                {
                    gesture: 'Click the plot in Guide mode',
                    does: 'pencil one in on the grid, over a rest or inside a held note',
                    edits: true,
                },
                { gesture: 'Click a guide', does: 'pick it for ↑ ↓', edits: true },
                { gesture: '↑ ↓', does: 'nudge the guide last picked by one', edits: true },
                { gesture: 'Shift+Alt-click a guide', does: 'remove it', edits: true },
                { gesture: 'Click a curve', does: 'select the call that wrote it' },
                {
                    gesture: 'Backspace',
                    does: 'remove the selected call, closer and all',
                    edits: true,
                },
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
            summary:
                'The velocity residual, recorded minus what the MPM already renders, one dot per ' +
                'chord, with the accentuation patterns written over it.',
            actions: [
                { gesture: 'Hover a dot', does: 'sound the chord there' },
                {
                    gesture: 'Click the plot',
                    does: 'start a candidate range at the nearest dot',
                    edits: true,
                },
                {
                    gesture: 'Move the pointer',
                    does: 'draw the range out to the dot under it',
                    edits: true,
                },
                { gesture: 'Click again', does: 'close the range there', edits: true },
                {
                    gesture: 'Shift-click',
                    does: "move the candidate's nearer end to that dot",
                    edits: true,
                },
                { gesture: 'Esc, Shift+Alt-click the candidate', does: 'clear it', edits: true },
                { gesture: 'Click a pattern', does: 'select the call that wrote it' },
                {
                    gesture: 'Shift-click a pattern',
                    does: 'add it to the merge selection',
                    edits: true,
                },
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
            summary:
                'Recorded release against notated release, one bar per note: pitch on the ' +
                'vertical, bar thickness by velocity residual, the notated release a dashed tick.',
            actions: [
                { gesture: 'Hover a note', does: 'sound it' },
                { gesture: 'Click a note', does: 'start a unit with it', edits: true },
                {
                    gesture: 'Shift-click a note',
                    does: 'add it to the unit, or drop it',
                    edits: true,
                },
                {
                    gesture: 'Click an articulated note',
                    does: 'select the call that wrote it. Such a note joins no unit',
                },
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
            summary:
                'One point per articulation in scope, relative duration against relative volume ' +
                'as it renders, coloured by cluster. Both axes are ratios against the notated ' +
                'value, so 1 is a place on each; an absolute duration is none, and is counted ' +
                'rather than drawn.',
            actions: [
                {
                    gesture: 'Drag a tolerance',
                    does: 're-cluster the preview. Nothing is written until Stylize Articulations',
                    edits: true,
                },
            ],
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
            summary:
                'The line each recorded press drew, on the tick grid, sustain over soft, with ' +
                'the movements already written below, one lane per controller.',
            actions: [
                {
                    gesture: 'Click a press',
                    does: 'write its line as movements, each traversal fitted as one',
                    edits: true,
                },
                { gesture: 'Hover a chord line', does: 'sound the chord' },
                { gesture: 'Click a movement', does: 'select the call that wrote it' },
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
            summary:
                'The document as text: the MPM every other desk has been writing, and the MSM it ' +
                'was fitted against. There is no find field; the browser already has one.',
            actions: [
                {
                    gesture: 'Click a line in the MPM',
                    does: 'open the desk that wrote that element, where a call claims it',
                },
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
