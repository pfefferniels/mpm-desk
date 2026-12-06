/**
 * The desk registry as *data*, checked where the compiler cannot check it.
 *
 * `correspondingDesks` is a table of bare strings, and three separate lookups are built on those
 * strings without a single one of them being typed:
 *
 *  - `transformerName` is a name rather than the transformer class, because importing fourteen
 *    classes to read fourteen `.name`s would pull the whole fitting chain into the registry's
 *    chunk, and the aspect menu imports the registry before any desk is open. The string costs
 *    nothing to import and buys no compile-time check, so a typo, a rename or a retired
 *    transformer would show only as a desk that never opens for a saved call: no error, no
 *    warning, a click that does nothing. Resolving every name against the real transformer
 *    registry is that check, put back as a test.
 *  - `App.tsx` finds the open desk by `displayName ?? aspect`, and the desk that made a saved
 *    call by `transformerName`. Both are `.find()`, which returns the first of two matches
 *    silently and leaves the later desk unreachable.
 *  - `App.tsx` also redirects some transformer names onto another desk's before that lookup,
 *    through `TRANSFORMER_ALIASES` and by name again, so an alias outliving the desk it points at
 *    fails the same quiet way.
 *
 * What this file must never touch is `entry.desk`. Those are `lazy()` components, so rendering
 * one, or merely awaiting its loader, would import every desk module and undo the code splitting
 * the registry exists to provide. That the field is there is the assertion.
 */
import { describe, it, expect } from 'vitest';
import { correspondingDesks, PLOTTED_INPUTS, type DeskAction, type DocumentFacts } from './DeskSwitch';
import { deskOfCall, TRANSFORMER_ALIASES } from './transformerAliases';
import { getTransformerOrder, isRegistered } from '../fitting/transformers/TransformerRegistry';

// The transformer registry is module-level state that `Order.ts` fills in as a side effect of
// being imported. Without this line it would be empty here — and then every name below would fail
// to resolve at once, which is why `the transformer registry is populated` runs first: it says
// "the registry never loaded" instead of letting fourteen good names look broken.
import '../fitting/transformers/Order';

/** The keys that appear more than once, so a failure can name them rather than just a count. */
const duplicates = (keys: readonly string[]): string[] => {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const key of keys) {
        if (seen.has(key)) twice.add(key);
        seen.add(key);
    }
    return [...twice];
};

/**
 * The registry grouped the way `AspectSelect` groups it, which is by aspect.
 *
 * Written out rather than reached for through `Map.groupBy` as the menu does: the menu runs in a
 * browser and this runs in whatever Node the suite is on, and the grouping is four lines.
 */
const byAspect = (): Map<string, typeof correspondingDesks> => {
    const groups = new Map<string, typeof correspondingDesks>();
    for (const entry of correspondingDesks) {
        const group = groups.get(entry.aspect) ?? [];
        group.push(entry);
        groups.set(entry.aspect, group);
    }
    return groups;
};

/** The desk `App` opens for a key the aspect menu emits, by the lookup `App` itself uses. */
const deskNamed = (key: string) =>
    correspondingDesks.find((entry) => entry.displayName === key || entry.aspect === key);

/**
 * A document every desk has work to do for: two takes with a base text chosen between them, the
 * shipped transcription's note count, and a tempo drawn over it. The figures are the shipped
 * reconstruction's; only their being above zero is load-bearing.
 *
 * `unchosen: 0` is what the chosen base text amounts to here — `readings` counts what the document
 * arrived with and stays at two for good, so it is the unchosen count that says a choice has been
 * made. A fixture that left it standing would grey out eight of the desks below.
 */
const FITTED: DocumentFacts = { readings: 2, aligned: 476, tempos: 9, unchosen: 0 };

/**
 * The desks whose subject is what the recording did, by the key the menu emits for each.
 *
 * Written out rather than derived from `unavailable` being present, which would make the test say
 * "the desks that are gated are gated". Adding a desk to this list is the assertion.
 */
const PLOTS_THE_RECORDING = [
    'corrections',
    'describe',
    'take',
    'Temporal Spread',
    'Dynamics Gradient',
    'tempo',
    'rubato',
    'dynamics',
    'Metrical Accentuation',
    'Articulation',
    'pedalling',
];

/**
 * The desks that fit *from* the recording, which is the narrower thing: they measure one row of the
 * alignment at a time, so a note carrying a row per take gives them two answers under one id and no
 * way to say which is on screen.
 *
 * The corrections desk plots the recording and is deliberately not here. It edits the takes rather
 * than fitting from them, as the alignment desk and Base Text do, and a document with a choice
 * still to make is the document those three are for.
 */
const FITS_THE_RECORDING = PLOTS_THE_RECORDING.filter((aspect) => aspect !== 'corrections');

/**
 * The transformers the chain registers that no desk opens for, and why: none of them is ever a
 * call in a saved document, so no link and no line of the markup can name one.
 */
const NAMES_NO_CALL: ReadonlyMap<string, string> = new Map([
    [
        'RoundNumbers',
        'the run makes one for itself and drops a saved one (`chain.ts`), and it is answerable ' +
            'for no element of the markup',
    ],
]);

/**
 * The calls a saved document can carry that the viewer has no desk for, and why. A link to one in
 * the viewer selects it where the reader is, as one to an `AlignSource` does; the editor opens the
 * desk that made it.
 */
const EDITOR_SHOWS_ONLY: ReadonlyMap<string, string> = new Map([
    [
        'Describe',
        'a remark is work on the document and writes nothing of its own: what its steps came to ' +
            'are calls of the other desks, which the viewer offers, and the remarks themselves are ' +
            'read on welte225.org',
    ],
    [
        'Take',
        'a take is a voice, which the published files do not carry, and writes nothing of its own: ' +
            'what it was read as are calls of the tempo, dynamics, rubato, accentuation and ' +
            'arpeggiation desks, which the viewer offers',
    ],
]);

describe('the desk registry', () => {
    it('holds desks at all', () => {
        // Every assertion below quantifies over this list, so an empty one would make the whole
        // file pass without reading anything.
        expect(correspondingDesks.length).toBeGreaterThan(0);
    });

    it('gives every entry an aspect and a desk', () => {
        for (const entry of correspondingDesks) {
            // The aspect is the menu's row label and, for a desk that shares its aspect with
            // nobody, the key it is selected by — an empty one is a row that cannot be read or
            // clicked, which the `string` type is perfectly happy with.
            expect(entry.aspect, `an entry has no aspect: ${JSON.stringify(entry.aspect)}`)
                .toBeTruthy();
            // Present, not resolved: see the note at the top about `lazy()`.
            expect(entry.desk, `the ${entry.aspect} entry has no desk`).toBeDefined();
        }
    });

    describe('the transformer each desk claims', () => {
        it('is a registry that actually loaded', () => {
            // Guards the side-effect import above, so that a missing `Order` import reads as one
            // failure with a plain cause rather than as every name in the table having rotted.
            expect(getTransformerOrder().length).toBeGreaterThan(0);
        });

        it('is a registered transformer, for every desk that claims one', () => {
            const claimed = correspondingDesks.flatMap((entry) =>
                entry.transformerName === undefined
                    ? []
                    : [{ aspect: entry.aspect, name: entry.transformerName }],
            );

            // Several desks carry no transformer — metadata, alignment, markup — so the list is a
            // subset of the registry, but it is not supposed to be an empty one.
            expect(claimed.length).toBeGreaterThan(0);

            for (const { aspect, name } of claimed)
                expect(
                    isRegistered(name),
                    `the ${aspect} desk claims "${name}", which no transformer is registered under`,
                ).toBe(true);
        });

        it('opens a desk the viewer offers, for every call the chain can run', () => {
            // A link to a call, and a click on what it wrote in the markup desk, open the desk
            // `deskOfCall` names. Where it names none, the call is selected and the reader stays on
            // whatever desk was open, with nothing on screen to say why: `MergeMetricalAccentuations`
            // and `InsertMetadata` did exactly that. So every name the chain registers resolves,
            // through an alias where another desk serves it, or is left out here with the reason.
            const named = getTransformerOrder().filter(
                (name) => !NAMES_NO_CALL.has(name) && !EDITOR_SHOWS_ONLY.has(name),
            );
            expect(named.length).toBeGreaterThan(0);

            for (const name of named) {
                const key = deskOfCall(name, false);
                expect(key, `a link to a ${name} call opens no desk in the viewer`).toBeDefined();
                expect(
                    deskNamed(key ?? '')?.editOnly,
                    `a link to a ${name} call opens the ${String(key)} desk, which the viewer does not offer`,
                ).toBeUndefined();
            }
        });

        it('opens a desk in the editor for a call only the editor can show', () => {
            for (const [name, reason] of EDITOR_SHOWS_ONLY) {
                expect(isRegistered(name), `${name} is shown in the editor only, but not registered`).toBe(true);
                expect(deskOfCall(name, false), `${name} is shown in the editor only (${reason}), but the viewer opens a desk for it`)
                    .toBeUndefined();
                expect(deskOfCall(name, true), `a link to a ${name} call opens no desk in the editor`).toBeDefined();
            }
        });

        it('leaves out only names the chain registers and no saved call carries', () => {
            // So that the exclusions above cannot outlive their reason: a name that comes to
            // resolve, or is no longer registered at all, belongs off the list.
            for (const [name, reason] of NAMES_NO_CALL) {
                expect(isRegistered(name), `${name} is excluded, but not registered`).toBe(true);
                expect(deskOfCall(name, true), `${name} is excluded (${reason}), but opens a desk`)
                    .toBeUndefined();
            }
        });

        it('is claimed by only one desk', () => {
            // `focusCall` finds the desk for a saved call by this name. Two desks claiming one
            // transformer makes "jump to the desk that made this call" answer whichever of them
            // happens to be written first here.
            expect(
                duplicates(
                    correspondingDesks.flatMap((entry) =>
                        entry.transformerName === undefined ? [] : [entry.transformerName],
                    ),
                ),
            ).toEqual([]);
        });
    });

    describe('a desk that plots what its call is handed', () => {
        it('claims the call, whose input every fit then keeps', () => {
            // The fit keeps a document by transformer name, and `App` hands the desk the one kept
            // under its own `transformerName`: a desk declaring `plotsInput` without a name would
            // be handed nothing, and plot the finished document it declared it could not use.
            const plotting = correspondingDesks.filter((entry) => entry.plotsInput);
            for (const entry of plotting)
                expect(
                    entry.transformerName,
                    `the ${entry.aspect} desk plots its call's input and claims no call`,
                ).toBeDefined();
            expect(PLOTTED_INPUTS).toEqual(plotting.map((entry) => entry.transformerName));
        });

        it('is each style desk, whose call takes away what it clustered', () => {
            expect([...PLOTTED_INPUTS].sort()).toEqual([
                'StylizeArticulation',
                'StylizeOrnamentation',
            ]);
        });
    });

    describe('the key a desk is selected by', () => {
        it('is unique across the registry', () => {
            // `displayName ?? aspect` is what `focusCall` puts into `selectedDesk`, and the same
            // expression is what has to come back out of the `.find()` that reads it.
            expect(duplicates(correspondingDesks.map((entry) => entry.displayName ?? entry.aspect)))
                .toEqual([]);
        });

        it('picks exactly one desk, for every key the aspect menu can emit', () => {
            // The lookup in `App.tsx` is a disjunction — `displayName === key || aspect === key` —
            // so uniqueness of `displayName ?? aspect` is not on its own enough: a display name
            // that collides with some *other* entry's aspect is ambiguous too, and only this
            // reading of the two fields together catches it.
            //
            // What the menu can emit is likewise read off `AspectSelect`: an aspect with one desk
            // is a row that sends that desk's `displayName ?? aspect`, as the app bar names it, and
            // an aspect with several is a row that expands into one child per display name.
            const emitted = [...byAspect()].flatMap(([aspect, entries]) =>
                entries.length === 1
                    ? [entries[0].displayName ?? aspect]
                    : entries.flatMap((entry) =>
                          entry.displayName === undefined ? [] : [entry.displayName],
                      ),
            );

            expect(emitted.length).toBeGreaterThan(0);

            for (const key of emitted) {
                const matched = correspondingDesks.filter(
                    (entry) => entry.displayName === key || entry.aspect === key,
                );
                expect(
                    matched.length,
                    `the menu offers "${key}", which App resolves to ${String(matched.length)} desks`,
                ).toBe(1);
            }
        });

        it('exists for every desk that shares its aspect with another', () => {
            // `AspectSelect` renders a shared aspect as an expandable row and skips any child
            // without a `displayName`, so such a desk is in the registry and unreachable from the
            // menu — present in the list, absent from the UI, no error either way.
            for (const [aspect, entries] of byAspect()) {
                if (entries.length === 1) continue;
                for (const entry of entries)
                    expect(
                        entry.displayName,
                        `${String(entries.length)} desks share the ${aspect} aspect, so each needs a displayName to be listed`,
                    ).toBeDefined();
            }
        });
    });

    describe('the help a desk offers', () => {
        it('says what every desk shows', () => {
            // `help` is required, so the compiler already refuses a desk without the field. What it
            // cannot refuse is an empty string, which is the same desk saying nothing.
            for (const entry of correspondingDesks)
                expect(
                    entry.help.summary.trim(),
                    `the ${entry.aspect} desk has no help summary`,
                ).toBeTruthy();
        });

        it('gives every row a gesture and an effect', () => {
            // A row is two columns and both are filled, or it is a row that reads as a gesture
            // doing nothing — worse than the gesture being absent from the list.
            for (const entry of correspondingDesks)
                for (const { gesture, does } of entry.help.actions ?? []) {
                    expect(
                        gesture.trim(),
                        `a help row of the ${entry.aspect} desk names no gesture`,
                    ).toBeTruthy();
                    expect(
                        does.trim(),
                        `"${gesture}" on the ${entry.aspect} desk says nothing`,
                    ).toBeTruthy();
                }
        });

        it('names a gesture once per desk, in each mode', () => {
            // The popover keys its rows on the gesture, so a second row under the same gesture is
            // a React duplicate-key warning and one of the two rows losing its identity. A gesture
            // the editor and the viewer each give work of their own is listed once for either, and
            // the popover shows one of the two (`DeskHelpButton`).
            for (const entry of correspondingDesks)
                for (const [mode, shown] of [
                    ['editor', (action: DeskAction) => !action.viewOnly],
                    ['viewer', (action: DeskAction) => !action.edits],
                ] as const)
                    expect(
                        duplicates((entry.help.actions ?? []).filter(shown).map(({ gesture }) => gesture)),
                        `the ${entry.aspect} desk lists a gesture twice in the ${mode}`,
                    ).toEqual([]);
        });
    });

    describe('a desk that says it has nothing to do', () => {
        it('takes Base Text away only while the document holds fewer than two readings', () => {
            // The rule the whole desk turns on: a choice needs something to choose between. Below
            // two readings the desk is greyed out and `App` moves off it, so getting the boundary
            // wrong either hides a desk that is needed or leaves one drawing a bracket around a
            // single take.
            const entry = correspondingDesks.find(
                ({ transformerName }) => transformerName === 'MakeChoice',
            );
            expect(entry?.unavailable).toBeDefined();

            expect(entry?.unavailable?.({ ...FITTED, readings: 0 })).toBeTruthy();
            expect(entry?.unavailable?.({ ...FITTED, readings: 1 })).toBeTruthy();
            expect(entry?.unavailable?.({ ...FITTED, readings: 2 })).toBeUndefined();
        });

        it('takes the desks that plot the recording away until one is aligned', () => {
            // Every one of these draws `msm.end` wide over `msm.in(part).chords()`, and both
            // are empty before a recording is in: a blank surface with no gesture on it that
            // writes anything. The gate is `aligned` and not `readings`, because a `<when>`
            // outside a `<recording>` places its note while naming no reading.
            const nothingPlayed = { ...FITTED, readings: 0, aligned: 0 };

            for (const aspect of PLOTS_THE_RECORDING) {
                const entry = deskNamed(aspect);
                expect(
                    entry?.unavailable?.(nothingPlayed),
                    `the ${aspect} desk stays open over a score with no recording`,
                ).toBeTruthy();
                expect(
                    entry?.unavailable?.(FITTED),
                    `the ${aspect} desk stays shut over a fitted document`,
                ).toBeUndefined();
            }
        });

        it('takes the desks that fit from the recording away until a base text is chosen', () => {
            // While the readings stand side by side a score note has a row per take, and a desk
            // that measures one row at a time is handed a recorded velocity and an onset per take
            // under the one id. `Alignment.build` keeps the first row, so a plot read against a
            // rendering compares one take with another, and there is no residual to plot at all:
            // `deriveResidual` refuses an alignment on more than one reading.
            const noChoiceYet = { ...FITTED, unchosen: 450 };

            for (const aspect of FITS_THE_RECORDING) {
                const entry = deskNamed(aspect);
                expect(
                    entry?.unavailable?.(noChoiceYet),
                    `the ${aspect} desk stays open while every note is on two readings`,
                ).toBeTruthy();
                expect(
                    entry?.unavailable?.(FITTED),
                    `the ${aspect} desk stays shut once a base text has been chosen`,
                ).toBeUndefined();
            }
        });

        it('names the choice as the remedy, and the recording before it', () => {
            // The gate has to point at the desk that lifts it, and the order matters for the same
            // reason `needsTempo` comes last: with nothing aligned there is nothing to choose
            // between either, so naming the choice first would be a dead end.
            const entry = deskNamed('Articulation');
            expect(entry?.unavailable?.({ ...FITTED, unchosen: 450 })).toMatch(/base text/i);
            expect(entry?.unavailable?.({ ...FITTED, aligned: 0, unchosen: 450 })).toMatch(
                /recording/i,
            );
        });

        it('leaves the three desks whose subject is the takes open on an unchosen document', () => {
            // Where the reader has to be able to go while the readings still stand: Base Text is
            // the remedy the gate names, the alignment desk is where a second recording comes
            // from, and the corrections desk edits the recording itself. Gating these would grey
            // out the only desks that can clear the gate.
            for (const aspect of ['alignment', 'Base Text', 'corrections'])
                expect(
                    deskNamed(aspect)?.unavailable?.({ ...FITTED, unchosen: 450 }),
                    `the ${aspect} desk is greyed out over a document with a choice still to make`,
                ).toBeUndefined();
        });

        it('takes the two tick-domain desks away until a tempo is fitted', () => {
            // `residual.of(note)?.tickDate` is undefined for every note while no `<tempo>` covers
            // it, and these two have nothing else to draw or write from: the rubato desk shows no
            // hooks and `InsertRubato` returns having logged, the pedal desk shows no presses and
            // `InsertPedal` writes no `<movement>`.
            for (const aspect of ['rubato', 'pedalling']) {
                const entry = deskNamed(aspect);
                expect(
                    entry?.unavailable?.({ ...FITTED, tempos: 0 }),
                    `the ${aspect} desk stays open over a document with no tempo`,
                ).toBeTruthy();
                expect(entry?.unavailable?.(FITTED)).toBeUndefined();

                // The recording comes first: with nothing aligned there is no tempo to draw
                // either, so pointing the reader at the tempo desk would be a second dead end.
                expect(entry?.unavailable?.({ ...FITTED, aligned: 0, tempos: 0 })).toMatch(
                    /recording/i,
                );
            }
        });

        it('takes the voices desk away until a recording is aligned', () => {
            // The one desk gated over a surface that is not blank. Verovio engraves the MEI
            // whether or not a note has been played, while the parts the score is coloured by, the
            // voices the picker offers and the bars `tickRange` takes a range from all come out of
            // `msm` — so ungated it is a whole score that answers no click.
            const entry = deskNamed('voices');
            expect(entry?.unavailable?.({ ...FITTED, aligned: 0 })).toBeTruthy();
            expect(entry?.unavailable?.(FITTED)).toBeUndefined();
        });

        it('leaves the desks that read the document alone', () => {
            // The counter-examples, and the reason `unavailable` is not simply "is anything
            // loaded": all three have something to show and something to do before a note has been
            // played. Gating one would lock the reader out of the desk that starts the work.
            for (const aspect of ['metadata', 'alignment', 'markup'])
                expect(
                    deskNamed(aspect)?.unavailable?.({ readings: 0, aligned: 0, tempos: 0, unchosen: 0 }),
                    `the ${aspect} desk is greyed out over a score with nothing in it`,
                ).toBeUndefined();
        });

        it('leaves a desk the whole editor falls back to always available', () => {
            // `App` sends the reader to the alignment desk when the open one becomes unavailable,
            // adjusting `selectedDesk` during render. A fallback that could itself be unavailable
            // would make that adjustment set the same state on every render.
            const fallback = correspondingDesks.find(({ aspect }) => aspect === 'alignment');
            expect(fallback).toBeDefined();
            expect(fallback?.unavailable).toBeUndefined();
        });
    });

    describe('the names App.tsx redirects', () => {
        const aliases = TRANSFORMER_ALIASES;

        it('are a table with entries', () => {
            // An empty table would let the two tests below pass having checked no alias at all.
            expect(aliases.size).toBeGreaterThan(0);
        });

        it('each point at a transformer some desk claims', () => {
            for (const [former, current] of aliases) {
                const entry = correspondingDesks.find(
                    ({ transformerName }) => transformerName === current,
                );
                expect(
                    entry,
                    `"${former}" is redirected to "${current}", which no desk claims — a saved ` +
                        'call under the old name would open nothing',
                ).toBeDefined();
            }
        });

        it('are not names a desk still claims', () => {
            // App maps the name *before* it looks for a desk, so an aliased name that some desk
            // had taken up would be redirected away from its own desk every time — the one
            // failure here that would survive a green run of every other test in this file.
            const claimed = correspondingDesks.flatMap((entry) =>
                entry.transformerName === undefined ? [] : [entry.transformerName],
            );
            for (const former of aliases.keys())
                expect(
                    claimed,
                    `"${former}" is aliased away, but a desk claims it`,
                ).not.toContain(former);
        });
    });
});
