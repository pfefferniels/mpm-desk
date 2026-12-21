/** The desk registry's string keys, checked where the compiler cannot check them. */
// [knowledge] Never render or await `entry.desk`: loading a lazy desk here imports every desk
// module and defeats the registry's code splitting.
import { describe, it, expect } from 'vitest';
import { correspondingDesks, PLOTTED_INPUTS, type DeskAction, type DocumentFacts } from './DeskSwitch';
import { deskOfCall, TRANSFORMER_ALIASES } from './transformerAliases';
import { getTransformerOrder, isRegistered } from '../fitting/transformers/TransformerRegistry';

// Fills the transformer registry as a side effect.
import '../fitting/transformers/Order';

/** The keys that appear more than once. */
const duplicates = (keys: readonly string[]): string[] => {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const key of keys) {
        if (seen.has(key)) twice.add(key);
        seen.add(key);
    }
    return [...twice];
};

/** The registry grouped by aspect, as `AspectSelect` groups it. */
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

/** A document every desk has work to do for: two readings, a base text chosen, a tempo. */
const FITTED: DocumentFacts = { readings: 2, aligned: 476, tempos: 9, unchosen: 0 };

/** The desks whose subject is what the recording did, by the key the menu emits for each. */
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

/** The desks that fit from the recording; the corrections desk edits the takes instead. */
const FITS_THE_RECORDING = PLOTS_THE_RECORDING.filter((aspect) => aspect !== 'corrections');

/** The registered transformers no desk opens for, since no saved call can carry them. */
const NAMES_NO_CALL: ReadonlyMap<string, string> = new Map([
    [
        'RoundNumbers',
        'the run makes one for itself and drops a saved one (`chain.ts`), and it is answerable ' +
            'for no element of the markup',
    ],
]);

/** The calls a saved document can carry that only the editor has a desk for. */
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
        expect(correspondingDesks.length).toBeGreaterThan(0);
    });

    it('gives every entry an aspect and a desk', () => {
        for (const entry of correspondingDesks) {
            expect(entry.aspect, `an entry has no aspect: ${JSON.stringify(entry.aspect)}`)
                .toBeTruthy();
            // Present, not resolved: see the note at the top.
            expect(entry.desk, `the ${entry.aspect} entry has no desk`).toBeDefined();
        }
    });

    describe('the transformer each desk claims', () => {
        it('is a registry that actually loaded', () => {
            expect(getTransformerOrder().length).toBeGreaterThan(0);
        });

        it('is a registered transformer, for every desk that claims one', () => {
            const claimed = correspondingDesks.flatMap((entry) =>
                entry.transformerName === undefined
                    ? []
                    : [{ aspect: entry.aspect, name: entry.transformerName }],
            );

            expect(claimed.length).toBeGreaterThan(0);

            for (const { aspect, name } of claimed)
                expect(
                    isRegistered(name),
                    `the ${aspect} desk claims "${name}", which no transformer is registered under`,
                ).toBe(true);
        });

        it('opens a desk the viewer offers, for every call the chain can run', () => {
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
            for (const [name, reason] of NAMES_NO_CALL) {
                expect(isRegistered(name), `${name} is excluded, but not registered`).toBe(true);
                expect(deskOfCall(name, true), `${name} is excluded (${reason}), but opens a desk`)
                    .toBeUndefined();
            }
        });

        it('is claimed by only one desk', () => {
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
            expect(duplicates(correspondingDesks.map((entry) => entry.displayName ?? entry.aspect)))
                .toEqual([]);
        });

        it('picks exactly one desk, for every key the aspect menu can emit', () => {
            // App matches either field, so a display name may collide with another entry's aspect.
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
            for (const entry of correspondingDesks)
                expect(
                    entry.help.summary.trim(),
                    `the ${entry.aspect} desk has no help summary`,
                ).toBeTruthy();
        });

        it('gives every row a gesture and an effect', () => {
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
            const entry = correspondingDesks.find(
                ({ transformerName }) => transformerName === 'MakeChoice',
            );
            expect(entry?.unavailable).toBeDefined();

            expect(entry?.unavailable?.({ ...FITTED, readings: 0 })).toBeTruthy();
            expect(entry?.unavailable?.({ ...FITTED, readings: 1 })).toBeTruthy();
            expect(entry?.unavailable?.({ ...FITTED, readings: 2 })).toBeUndefined();
        });

        it('takes the desks that plot the recording away until one is aligned', () => {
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
            const entry = deskNamed('Articulation');
            expect(entry?.unavailable?.({ ...FITTED, unchosen: 450 })).toMatch(/base text/i);
            expect(entry?.unavailable?.({ ...FITTED, aligned: 0, unchosen: 450 })).toMatch(
                /recording/i,
            );
        });

        it('leaves the three desks whose subject is the takes open on an unchosen document', () => {
            for (const aspect of ['alignment', 'Base Text', 'corrections'])
                expect(
                    deskNamed(aspect)?.unavailable?.({ ...FITTED, unchosen: 450 }),
                    `the ${aspect} desk is greyed out over a document with a choice still to make`,
                ).toBeUndefined();
        });

        it('takes the two tick-domain desks away until a tempo is fitted', () => {
            for (const aspect of ['rubato', 'pedalling']) {
                const entry = deskNamed(aspect);
                expect(
                    entry?.unavailable?.({ ...FITTED, tempos: 0 }),
                    `the ${aspect} desk stays open over a document with no tempo`,
                ).toBeTruthy();
                expect(entry?.unavailable?.(FITTED)).toBeUndefined();

                expect(entry?.unavailable?.({ ...FITTED, aligned: 0, tempos: 0 })).toMatch(
                    /recording/i,
                );
            }
        });

        it('takes the voices desk away until a recording is aligned', () => {
            const entry = deskNamed('voices');
            expect(entry?.unavailable?.({ ...FITTED, aligned: 0 })).toBeTruthy();
            expect(entry?.unavailable?.(FITTED)).toBeUndefined();
        });

        it('leaves the desks that read the document alone', () => {
            for (const aspect of ['metadata', 'alignment', 'markup'])
                expect(
                    deskNamed(aspect)?.unavailable?.({ readings: 0, aligned: 0, tempos: 0, unchosen: 0 }),
                    `the ${aspect} desk is greyed out over a score with nothing in it`,
                ).toBeUndefined();
        });

        it('leaves a desk the whole editor falls back to always available', () => {
            const fallback = correspondingDesks.find(({ aspect }) => aspect === 'alignment');
            expect(fallback).toBeDefined();
            expect(fallback?.unavailable).toBeUndefined();
        });
    });

    describe('the names App.tsx redirects', () => {
        const aliases = TRANSFORMER_ALIASES;

        it('are a table with entries', () => {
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
