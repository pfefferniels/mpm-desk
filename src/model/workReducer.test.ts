/**
 * What the document does when it is edited.
 *
 * The rules under test are the ones about the calls — metadata, voices and alignments edited in
 * place on their one call, nothing a UI does not reach being lost on the way — plus the two
 * smaller promises the reducer makes so that undo can work at all: it never touches what it was
 * given, and it says so by reference when an edit changed nothing.
 */
import { describe, expect, it } from 'vitest';
import {
    alignmentsOf,
    canRedo,
    canUndo,
    describesPerformance,
    EMPTY_WORK,
    initialHistory,
    MAX_HISTORY,
    metadataOf,
    partNamesOf,
    voicesOf,
    workHistoryReducer,
    workReducer,
    type WorkAction,
} from './workReducer';
import type { Call, WorkFile } from './Work';
import type { Resolution } from '../alignment/readings';

/** A `Set`-valued option, held so the tests can ask for it by identity. */
const aspects = new Set(['relativeDuration']);
/** A `Map`-valued option, likewise — `InsertDynamics`' guides. */
const guides = new Map([['note_12', 64]]);

/**
 * Four calls, one of each envelope-bearing option.
 *
 * Frozen all the way down, so that a reducer reaching for anything reachable from the state
 * throws rather than passing — module code is strict, and a strict-mode write to a frozen object
 * is a `TypeError`.
 */
const base = (): WorkFile =>
    deepFrozen({
        name: 'Träumerei',
        mei: 'transcription.mei',
        mpm: 'performance.mpm',
        provenance: [
            { id: 'a', name: 'InsertTempo', options: { from: 0 } },
            { id: 'b', name: 'InsertRubato', options: { date: 720 } },
            {
                id: 'c',
                name: 'InsertArticulation',
                options: { aspects },
                elements: ['articulation_0'],
            },
            { id: 'd', name: 'InsertDynamics', options: { guides } },
        ],
    });

const deepFreeze = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
};

const deepFrozen = (work: WorkFile): WorkFile => {
    deepFreeze(work);
    return work;
};

const byId = (work: WorkFile, id: string): Call => {
    const call = work.provenance.find((entry) => entry.id === id);
    expect(call).toBeDefined();
    return call!;
};

describe('what a desk’s gesture becomes', () => {
    it('lands at the end of the chain, as it was handed over', () => {
        const call: Call = { id: 'e', name: 'InsertPedal', options: { from: 100 } };
        const next = workReducer(base(), { type: 'add-call', call });

        expect(next.provenance.at(-1)).toBe(call);
    });

    it('leaves the document it was handed alone', () => {
        const before = base();
        const next = workReducer(before, {
            type: 'add-call',
            call: { id: 'e', name: 'InsertPedal', options: {} },
        });
        expect(before.provenance).toHaveLength(4);
        expect(next.provenance).toHaveLength(5);
        expect(next.provenance[0]).toBe(before.provenance[0]);
    });
});

describe('removing calls', () => {
    it('takes exactly the calls named', () => {
        const next = workReducer(base(), { type: 'remove-calls', ids: ['a', 'c'] });
        expect(next.provenance.map(({ id }) => id)).toEqual(['b', 'd']);
    });

    it('says nothing happened when it removed nothing', () => {
        const before = base();
        expect(workReducer(before, { type: 'remove-calls', ids: [] })).toBe(before);
        expect(workReducer(before, { type: 'remove-calls', ids: ['nobody'] })).toBe(before);
    });
});

describe('title and author', () => {
    const insertMetadata: Call = {
        id: 'm',
        name: 'InsertMetadata',
        options: {
            authors: [{ number: 0, text: 'Clara Schumann' }],
            comments: [{ text: 'Träumerei' }],
            relatedResources: [{ uri: 'recording.wav', type: 'audio' }],
        },
        elements: ['metadata_0'],
    };

    const withMetadata = (): WorkFile =>
        deepFrozen({ ...base(), provenance: [...base().provenance, insertMetadata] });

    it('is read off the chain’s InsertMetadata call, and off nothing else', () => {
        expect(metadataOf(withMetadata())).toEqual({
            author: 'Clara Schumann',
            title: 'Träumerei',
        });
        expect(metadataOf(base())).toEqual({ author: '', title: '' });
    });

    it('reads nothing out of options that say something else entirely', () => {
        const odd: Call = {
            id: 'm',
            name: 'InsertMetadata',
            options: { authors: 7, comments: [{}] },
        };
        expect(metadataOf({ ...base(), provenance: [odd] })).toEqual({ author: '', title: '' });
    });

    it('writes back through that call, and round-trips', () => {
        const next = workReducer(withMetadata(), {
            type: 'set-metadata',
            update: (previous) => ({ ...previous, title: 'Träumerei, op. 15/7' }),
            newCallId: 'unused',
        });

        expect(metadataOf(next)).toEqual({
            author: 'Clara Schumann',
            title: 'Träumerei, op. 15/7',
        });
        expect(next.provenance.filter(({ name }) => name === 'InsertMetadata')).toHaveLength(1);
    });

    it('keeps what has no UI: the other options, and the rest of the call', () => {
        const next = workReducer(withMetadata(), {
            type: 'set-metadata',
            update: { author: 'Robert Schumann', title: 'Träumerei' },
            newCallId: 'unused',
        });

        const call = byId(next, 'm');
        expect(call.options['relatedResources']).toBe(insertMetadata.options['relatedResources']);
        expect(call.elements).toBe(insertMetadata.elements);
    });

    it('adds the call, with the id the action carried, when the chain has none', () => {
        const next = workReducer(base(), {
            type: 'set-metadata',
            update: { author: 'Clara Schumann', title: '' },
            newCallId: 'fresh-id',
        });

        expect(next.provenance.at(-1)).toEqual({
            id: 'fresh-id',
            name: 'InsertMetadata',
            options: { authors: [{ number: 0, text: 'Clara Schumann' }], comments: [] },
        });
    });

    it('says nothing happened when the fields come back unchanged', () => {
        // Which is what tabbing out of an untouched field looks like: the desk syncs on blur.
        const before = withMetadata();
        expect(
            workReducer(before, {
                type: 'set-metadata',
                update: (previous) => previous,
                newCallId: 'unused',
            }),
        ).toBe(before);
        // Including the file that has no `InsertMetadata` at all: an empty title and an empty
        // author say nothing, and a call that writes nothing is not worth adding to the chain.
        const withNone = base();
        expect(
            workReducer(withNone, {
                type: 'set-metadata',
                update: { author: '', title: '' },
                newCallId: 'unused',
            }),
        ).toBe(withNone);
    });
});

describe('what counts as a call about the performance', () => {
    it('counts every call except the one that writes <metadata>', () => {
        const titled = workReducer(base(), {
            type: 'set-metadata',
            update: { author: 'Clara Schumann', title: 'Träumerei' },
            newCallId: 'm',
        });

        expect(titled.provenance).toHaveLength(5);
        expect(titled.provenance.filter(describesPerformance).map(({ id }) => id)).toEqual([
            'a',
            'b',
            'c',
            'd',
        ]);
    });

    it('leaves a document that has only been given a title reporting nothing at all', () => {
        // The case that makes this worth having: naming a reconstruction is not saying anything
        // about the performance, and the metadata desk should not say it is.
        const named = workReducer(EMPTY_WORK, {
            type: 'set-metadata',
            update: { author: '', title: 'Träumerei' },
            newCallId: 'm',
        });

        expect(named.provenance).toHaveLength(1);
        expect(named.provenance.filter(describesPerformance)).toEqual([]);
    });

    it('counts the calls that reshape rather than add, and the one made a moment ago', () => {
        // `Modify` corrects the recording and `MakeChoice` picks between readings: both say
        // something about the performance, by reshaping rather than by adding. And none of the
        // three has `elements` yet — a run records those — which is why the count is taken off
        // the name.
        const calls: Call[] = [
            { id: 'x', name: 'Modify', options: { velocity: 0.9 } },
            { id: 'y', name: 'MakeChoice', options: { prefer: 'recording_1' } },
            { id: 'z', name: 'InsertPedal', options: {} },
        ];

        expect(calls.every(describesPerformance)).toBe(true);
        expect(calls.some((call) => call.elements !== undefined)).toBe(false);
    });
});

describe('the desk bag', () => {
    it('takes a value or an updater, and keeps out of the document’s way', () => {
        const before = base();
        const set = workReducer(before, { type: 'set-secondary', update: { tempo: { boxes: 2 } } });
        expect(set.secondary).toEqual({ tempo: { boxes: 2 } });
        expect(set.provenance).toBe(before.provenance);

        const updated = workReducer(set, {
            type: 'set-secondary',
            update: (previous) => ({ ...previous, marked: ['note_3'] }),
        });
        expect(updated.secondary).toEqual({ tempo: { boxes: 2 }, marked: ['note_3'] });
    });

    it('says nothing happened when the updater hands its argument back', () => {
        const before = base();
        expect(
            workReducer(before, { type: 'set-secondary', update: (previous) => previous }),
        ).toBe(before);
    });
});

describe('the option envelopes', () => {
    it('carries Map and Set values through every edit, by reference', () => {
        // Not "equal to": the same objects. Anything that parsed and re-encoded them would turn
        // the shipped file's 87 envelopes into `{}`, and `{}` has no `.get`.
        const actions: WorkAction[] = [
            { type: 'add-call', call: { id: 'e', name: 'InsertPedal', options: {} } },
            { type: 'remove-calls', ids: ['a'] },
            { type: 'set-metadata', update: { author: 'C. S.', title: '' }, newCallId: 'm' },
            { type: 'set-secondary', update: { tempo: {} } },
        ];
        const after = actions.reduce(workReducer, base());

        expect(byId(after, 'c').options['aspects']).toBe(aspects);
        expect(byId(after, 'd').options['guides']).toBe(guides);
    });

    it('never writes to the state it was handed', () => {
        // The fixture is frozen all the way down; a reducer that mutated would throw here.
        const actions: WorkAction[] = [
            { type: 'add-call', call: { id: 'e', name: 'InsertPedal', options: {} } },
            { type: 'remove-calls', ids: ['c'] },
            { type: 'set-secondary', update: { tempo: {} } },
            { type: 'set-metadata', update: { author: 'C. S.', title: 'T.' }, newCallId: 'm' },
            { type: 'load', work: base() },
        ];
        for (const action of actions) expect(() => workReducer(base(), action)).not.toThrow();
    });
});

describe('replacing calls', () => {
    const tempo = (id: string, bpm: number): Call => ({ id, name: 'InsertTempo', options: { from: 0, bpm } });

    it('takes the calls named out and puts the new ones at the end, in the order given', () => {
        const [x, y] = [tempo('x', 60), tempo('y', 72)];
        const before = base();
        const next = workReducer(before, { type: 'replace-calls', remove: ['a', 'c'], add: [x, y] });

        expect(next.provenance.map(({ id }) => id)).toEqual(['b', 'd', 'x', 'y']);
        expect(next.provenance.at(-2)).toBe(x);
        expect(next.provenance.at(-1)).toBe(y);
        // What stays is carried over, envelopes and all, and the document handed in is left alone.
        expect(byId(next, 'd')).toBe(byId(before, 'd'));
        expect(byId(next, 'd').options.guides).toBe(guides);
        expect(before.provenance.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('puts a call back at the end under the id it was taken out by', () => {
        const next = workReducer(base(), { type: 'replace-calls', remove: ['a'], add: [tempo('a', 60)] });
        expect(next.provenance.map(({ id }) => id)).toEqual(['b', 'c', 'd', 'a']);
        expect(byId(next, 'a').options).toEqual({ from: 0, bpm: 60 });
    });

    it('only adds where it is given nothing to remove, and only removes where nothing to add', () => {
        const added = workReducer(base(), { type: 'replace-calls', remove: [], add: [tempo('x', 60)] });
        expect(added.provenance.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd', 'x']);

        const removed = workReducer(base(), { type: 'replace-calls', remove: ['b', 'nobody'], add: [] });
        expect(removed.provenance.map(({ id }) => id)).toEqual(['a', 'c', 'd']);
    });

    it('is one edit, and one step of undo', () => {
        const opened = initialHistory(base());
        const replaced = workHistoryReducer(opened, {
            type: 'replace-calls',
            remove: ['a', 'b'],
            add: [tempo('x', 60), tempo('y', 72)],
        });
        expect(replaced.past).toHaveLength(1);
        expect(replaced.present.provenance.map(({ id }) => id)).toEqual(['c', 'd', 'x', 'y']);

        const undone = workHistoryReducer(replaced, { type: 'undo' });
        expect(undone.present).toBe(opened.present);
        expect(workHistoryReducer(undone, { type: 'redo' }).present).toBe(replaced.present);
    });

    it('says nothing happened when it removes nothing and adds nothing', () => {
        const before = base();
        expect(workReducer(before, { type: 'replace-calls', remove: [], add: [] })).toBe(before);
        expect(workReducer(before, { type: 'replace-calls', remove: ['nobody'], add: [] })).toBe(before);
    });

    it('says nothing happened when the calls put in are the calls taken out, in their place', () => {
        const before = base();
        // Made anew, as a run makes them: equal, envelope for envelope, and no object shared.
        const again: Call[] = [
            { id: 'c', name: 'InsertArticulation', options: { aspects: new Set(aspects) }, elements: ['articulation_0'] },
            { id: 'd', name: 'InsertDynamics', options: { guides: new Map(guides) } },
        ];
        expect(workReducer(before, { type: 'replace-calls', remove: ['c', 'd'], add: again })).toBe(before);

        const history = workHistoryReducer(initialHistory(before), { type: 'replace-calls', remove: ['c', 'd'], add: again });
        expect(canUndo(history)).toBe(false);

        // A run hands a call over without the elements a save recorded on it. It is the same call,
        // and what was recorded stays.
        const bare: Call[] = again.map(({ id, name, options }) => ({ id, name, options }));
        const kept = workReducer(before, { type: 'replace-calls', remove: ['c', 'd'], add: bare });
        expect(kept).toBe(before);
        expect(byId(kept, 'c').elements).toEqual(['articulation_0']);

        // In another order, or with another guide, it is an edit, and the call that says what it
        // said is still the one the document held.
        const reordered = workReducer(before, { type: 'replace-calls', remove: ['c', 'd'], add: [...bare].reverse() });
        expect(reordered.provenance.map(({ id }) => id)).toEqual(['a', 'b', 'd', 'c']);
        expect(byId(reordered, 'c')).toBe(byId(before, 'c'));
        const guided: Call = { id: 'd', name: 'InsertDynamics', options: { guides: new Map([['note_12', 65]]) } };
        const changed = workReducer(before, { type: 'replace-calls', remove: ['c', 'd'], add: [bare[0]!, guided] });
        expect(changed).not.toBe(before);
        expect(byId(changed, 'c')).toBe(byId(before, 'c'));
        expect(byId(changed, 'd')).toBe(guided);
    });

    it('moves the guides of the calls that stay with an expansion that comes or goes, as adding one does', () => {
        const curve = (id: string, value: number): Call => ({
            id,
            name: 'InsertDynamics',
            options: { scope: 'global', from: 0, to: 2880, guides: new Map([[720, value]]) },
        });
        const expansion: Call = {
            id: 'e',
            name: 'Modify',
            options: { scope: 'global', aspect: 'velocity', points: [[35, 20], [54, 46]] },
        };
        const guideOf = (work: WorkFile, id: string) => [...(byId(work, id).options.guides as Map<number, number>)];
        const before: WorkFile = deepFrozen({ ...EMPTY_WORK, provenance: [curve('stays', 35), curve('goes', 35)] });

        // The curve that stays goes onto the expanded scale; the one handed in arrives on it.
        const expanded = workReducer(before, {
            type: 'replace-calls',
            remove: ['goes'],
            add: [expansion, curve('comes', 46)],
        });
        expect(expanded.provenance.map(({ id }) => id)).toEqual(['stays', 'e', 'comes']);
        expect(guideOf(expanded, 'stays')).toEqual([[720, 20]]);
        expect(guideOf(expanded, 'comes')).toEqual([[720, 46]]);
        expect(guideOf(before, 'stays')).toEqual([[720, 35]]);

        // And back, when the expansion is taken out again.
        const back = workReducer(expanded, { type: 'replace-calls', remove: ['e'], add: [] });
        expect(guideOf(back, 'stays')).toEqual([[720, 35]]);
        expect(guideOf(back, 'comes')).toEqual([[720, 54]]);
    });
});

describe('editing a call where it stands', () => {
    const expansion = (points: number[][]): Call => ({
        id: 'e',
        name: 'Modify',
        options: { scope: 'global', aspect: 'velocity', points },
    });
    const curve: Call = {
        id: 'curve',
        name: 'InsertDynamics',
        options: { scope: 'global', from: 0, to: 2880, guides: new Map([[720, 20]]) },
    };
    const remark: Call = { id: 'r', name: 'Describe', options: { pointsTo: ['e'] } };
    const shift: Call = {
        id: 's',
        name: 'Modify',
        options: { scope: 'global', aspect: 'velocity', change: -6, noteIDs: ['n1'] },
    };
    const work = () =>
        deepFrozen({ ...EMPTY_WORK, provenance: [expansion([[35, 20], [54, 46]]), shift, curve, remark] });

    it('keeps its id and its place in the chain, and says the new thing', () => {
        const next = workReducer(work(), {
            type: 'edit-call',
            id: 's',
            options: { ...shift.options, change: -4 },
        });

        expect(next.provenance.map(({ id }) => id)).toEqual(['e', 's', 'curve', 'r']);
        expect(byId(next, 's').options.change).toBe(-4);
    });

    it('says nothing happened for the options it already has, or for a call the chain lacks', () => {
        const before = work();

        expect(workReducer(before, { type: 'edit-call', id: 's', options: { ...shift.options } })).toBe(before);
        expect(workReducer(before, { type: 'edit-call', id: 'gone', options: {} })).toBe(before);
    });

    it('moves the guides from the scale the expansion drew to the one it draws now', () => {
        // 20 is where 35 lands on the old scale, and 35 lands on 25 on the new one.
        const next = workReducer(work(), {
            type: 'edit-call',
            id: 'e',
            options: { scope: 'global', aspect: 'velocity', points: [[35, 25], [54, 46]] },
        });

        expect([...(byId(next, 'curve').options.guides as Map<number, number>)]).toEqual([[720, 25]]);
    });

    it('keeps the remarks that point to it pointing to it', () => {
        const next = workReducer(work(), {
            type: 'edit-call',
            id: 'e',
            options: { scope: 'global', aspect: 'velocity', points: [[35, 25], [54, 46]] },
        });

        expect(byId(next, 'r').options.pointsTo).toEqual(['e']);
    });
});

describe('a remark pointing to calls made by hand', () => {
    const remark = (pointsTo: string[]): Call => ({
        id: 'r',
        name: 'Describe',
        options: { text: 'drawn steady', model: null, date: null, steps: [], calls: [], pointsTo },
    });
    const pointing = (): WorkFile => deepFrozen({ ...base(), provenance: [...base().provenance, remark(['a', 'b'])] });
    const pointsOf = (work: WorkFile) => byId(work, 'r').options['pointsTo'];

    it('loses the pointer to a call that is taken out, and keeps the others', () => {
        const before = pointing();
        const next = workReducer(before, { type: 'remove-calls', ids: ['a'] });
        expect(pointsOf(next)).toEqual(['b']);
        expect(byId(next, 'r').options['text']).toBe('drawn steady');
        expect(pointsOf(before)).toEqual(['a', 'b']);
    });

    it('loses the pointer to a call replaced by another, and keeps it to one put back under its id', () => {
        const next = workReducer(pointing(), {
            type: 'replace-calls',
            remove: ['a', 'b'],
            add: [{ id: 'a', name: 'InsertTempo', options: { from: 720 } }, { id: 'x', name: 'InsertRubato', options: { date: 720 } }],
        });
        expect(pointsOf(next)).toEqual(['a']);
    });

    it('leaves the remark as it was where every call it points to stays', () => {
        const before = pointing();
        const next = workReducer(before, { type: 'remove-calls', ids: ['c'] });
        expect(byId(next, 'r')).toBe(byId(before, 'r'));
        // Put back as it was, the remark is no edit at all.
        expect(workReducer(before, { type: 'replace-calls', remove: ['r'], add: [remark(['a', 'b'])] })).toBe(before);
    });
});

const add = (id: string): WorkAction => ({
    type: 'add-call',
    call: { id, name: 'InsertPedal', options: {} },
});

describe('undo and redo', () => {
    it('walks back and forward through the edits that changed something', () => {
        const opened = initialHistory(base());
        expect(canUndo(opened)).toBe(false);
        expect(canRedo(opened)).toBe(false);

        const edited = [add('e'), add('f')].reduce(workHistoryReducer, opened);
        expect(edited.present.provenance.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        expect(canUndo(edited)).toBe(true);

        const undone = workHistoryReducer(edited, { type: 'undo' });
        expect(undone.present.provenance.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(canRedo(undone)).toBe(true);

        const back = workHistoryReducer(undone, { type: 'redo' });
        expect(back.present).toBe(edited.present);
        expect(canRedo(back)).toBe(false);

        const twice = [{ type: 'undo' } as const, { type: 'undo' } as const].reduce(
            workHistoryReducer,
            edited,
        );
        expect(twice.present).toBe(opened.present);
        expect(canUndo(twice)).toBe(false);
    });

    it('has nothing to do at either end', () => {
        const opened = initialHistory(base());
        expect(workHistoryReducer(opened, { type: 'undo' })).toBe(opened);
        expect(workHistoryReducer(opened, { type: 'redo' })).toBe(opened);
    });

    it('drops the future as soon as something else is edited', () => {
        const edited = [add('e'), add('f'), { type: 'undo' } as const].reduce(
            workHistoryReducer,
            initialHistory(base()),
        );
        expect(canRedo(edited)).toBe(true);

        const branched = workHistoryReducer(edited, add('g'));
        expect(canRedo(branched)).toBe(false);
        expect(branched.present.provenance.map(({ id }) => id)).toEqual([
            'a',
            'b',
            'c',
            'd',
            'e',
            'g',
        ]);
    });

    it('resets on open: there is no undoing past the file you opened', () => {
        const edited = [add('e'), add('f')].reduce(workHistoryReducer, initialHistory(base()));
        const opened = workHistoryReducer(edited, {
            type: 'load',
            work: { ...base(), name: 'Kinderszenen' },
        });

        expect(opened.present.name).toBe('Kinderszenen');
        expect(canUndo(opened)).toBe(false);
        expect(canRedo(opened)).toBe(false);
    });

    it('records no step for an edit that changed nothing', () => {
        const edited = workHistoryReducer(initialHistory(base()), add('e'));
        const noop = [
            { type: 'remove-calls', ids: [] } as const,
            { type: 'remove-calls', ids: ['nobody'] } as const,
            { type: 'set-metadata', update: { author: '', title: '' }, newCallId: 'm' } as const,
        ].reduce(workHistoryReducer, edited);

        expect(noop).toBe(edited);
        expect(noop.past).toHaveLength(1);
    });

    it('leaves the desk bag out of the history, and out of what undo restores', () => {
        const edited = workHistoryReducer(initialHistory(base()), add('e'));
        const dragged = workHistoryReducer(edited, {
            type: 'set-secondary',
            update: { tempo: { boxes: 3 } },
        });

        // The bag changed; the past did not.
        expect(dragged.present.secondary).toEqual({ tempo: { boxes: 3 } });
        expect(dragged.past).toEqual(edited.past);

        // And undo takes the call back without taking the boxes with it.
        const undone = workHistoryReducer(dragged, { type: 'undo' });
        expect(undone.present.provenance.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
        expect(undone.present.secondary).toEqual({ tempo: { boxes: 3 } });

        const redone = workHistoryReducer(undone, { type: 'redo' });
        expect(redone.present.secondary).toEqual({ tempo: { boxes: 3 } });
        expect('e').toBe(redone.present.provenance.at(-1)?.id);
    });

    it('drops a bag the present does not have rather than writing an undefined key', () => {
        const dragged = workHistoryReducer(initialHistory(base()), {
            type: 'set-secondary',
            update: { tempo: {} },
        });
        const edited = workHistoryReducer(dragged, add('e'));
        const emptied = workHistoryReducer(edited, {
            type: 'load',
            work: base(),
        });
        expect('secondary' in emptied.present).toBe(false);

        // A snapshot taken while there was a bag, restored while there is none.
        const again = workHistoryReducer(workHistoryReducer(emptied, add('f')), { type: 'undo' });
        expect('secondary' in again.present).toBe(false);
    });

    it('remembers a bounded number of steps', () => {
        const many = Array.from({ length: MAX_HISTORY + 20 }, (_, index) => add(`x${index}`));
        const edited = many.reduce(workHistoryReducer, initialHistory(base()));

        expect(edited.past).toHaveLength(MAX_HISTORY);
        // The cap drops the oldest, so the reachable floor is not the opened file any more.
        expect(edited.past[0].provenance).toHaveLength(4 + 20);
    });
});

describe('the voice layout', () => {
    const processVoices: Call = {
        id: 'v',
        name: 'ProcessVoices',
        options: {
            parts: [{ number: 1, name: 'melody', voices: ['1/1'] }],
            moves: [],
            // No UI reaches this; it stands in for whatever a later build adds.
            note: 'hand-written',
        },
        elements: ['recorded'],
    };

    const withVoices = (): WorkFile =>
        deepFrozen({ ...base(), provenance: [...base().provenance, processVoices] });

    it('reads the layout off the chain', () => {
        expect(voicesOf(withVoices())).toEqual({
            parts: [{ number: 1, name: 'melody', voices: ['1/1'] }],
            moves: [],
        });
    });

    it('reads an empty layout out of a chain that has no such call', () => {
        expect(voicesOf(base())).toEqual({ parts: [], moves: [] });
    });

    it('reads nothing out of options that say something else entirely', () => {
        const odd: Call = { id: 'v', name: 'ProcessVoices', options: { parts: 7, moves: [{}] } };
        expect(voicesOf({ ...base(), provenance: [odd] })).toEqual({ parts: [], moves: [] });
    });

    it('names only the parts somebody named', () => {
        const two: Call = {
            id: 'v',
            name: 'ProcessVoices',
            options: {
                parts: [
                    { number: 1, name: 'melody', voices: [] },
                    { number: 2, name: '', voices: [] },
                ],
                moves: [],
            },
        };
        expect(partNamesOf({ ...base(), provenance: [two] })).toEqual(new Map([[1, 'melody']]));
    });

    it('writes back through that call, and round-trips', () => {
        const next = workReducer(withVoices(), {
            type: 'set-voices',
            update: (previous) => ({
                ...previous,
                parts: [...previous.parts, { number: 2, name: 'accompaniment', voices: ['1/2'] }],
            }),
            newCallId: 'unused',
        });

        expect(voicesOf(next).parts.map((part) => part.name)).toEqual([
            'melody',
            'accompaniment',
        ]);
        expect(next.provenance.filter(({ name }) => name === 'ProcessVoices')).toHaveLength(1);
    });

    it('keeps what has no UI: the other options, and the rest of the call', () => {
        const next = workReducer(withVoices(), {
            type: 'set-voices',
            update: (previous) => ({ ...previous, moves: [{ part: 1, select: { noteIDs: ['n1'] } }] }),
            newCallId: 'unused',
        });

        const call = byId(next, 'v');
        expect(call.options['note']).toBe('hand-written');
        expect(call.elements).toEqual(['recorded']);
    });

    it('adds the call, with the id the action carried, when the chain has none', () => {
        const next = workReducer(base(), {
            type: 'set-voices',
            update: { parts: [{ number: 1, name: 'melody', voices: ['1/1'] }], moves: [] },
            newCallId: 'minted',
        });

        expect(byId(next, 'minted').name).toBe('ProcessVoices');
    });

    it('says nothing changed, by reference, when the layout comes back the same', () => {
        const work = withVoices();
        // What a blur on an untouched part name arrives as. A step here undoes nothing.
        expect(workReducer(work, { type: 'set-voices', update: (p) => p, newCallId: 'x' })).toBe(
            work,
        );
    });

    it('writes no call for an empty layout on a chain that has none', () => {
        const work = base();
        expect(
            workReducer(work, {
                type: 'set-voices',
                update: { parts: [], moves: [] },
                newCallId: 'x',
            }),
        ).toBe(work);
    });

    it('says nothing about the performance, so it is not counted', () => {
        // Laying out voices is a statement about the score's encoding: a reconstruction that has
        // only sorted its voices into parts has claimed nothing yet about how the piece was played.
        expect(describesPerformance(processVoices)).toBe(false);
    });
});

describe('the alignment', () => {
    const resolutions = new Map<string, Resolution>([
        ['missing-n7', { reading: 'omitted-passage', action: 'mark-simplification' }],
    ]);

    const align: Call = {
        id: 'al',
        name: 'AlignSource',
        options: {
            source: 'take-1',
            midi: 'take-1.mid',
            model: 'v3',
            minConfidence: 0.25,
            resolutions,
            resp: 'NP',
            certainty: 'medium',
            // No UI reaches this; it stands in for whatever a later build adds.
            note: 'hand-written',
        },
        elements: ['recorded'],
    };

    const aligned = (): WorkFile =>
        deepFrozen({ ...base(), provenance: [...base().provenance, align] });

    it('reads what was decided about each take off the chain', () => {
        expect(alignmentsOf(aligned())).toEqual([
            {
                source: 'take-1',
                midi: 'take-1.mid',
                model: 'v3',
                minConfidence: 0.25,
                resolutions,
                edits: new Map(),
                resp: 'NP',
                certainty: 'medium',
            },
        ]);
    });

    it('reads what was changed about single notes, and only what is of the kind it should be', () => {
        const edited: Call = {
            ...align,
            options: {
                ...align.options,
                edits: new Map<string, unknown>([
                    ['played-750ms-73', { onset: 1.5, staff: '2', units: 12, colour: 'red' }],
                    ['played-900ms-60', { onset: 'soon' }],
                ]),
            },
        };
        const read = alignmentsOf({ ...base(), provenance: [edited] })[0].edits;

        expect([...read]).toEqual([['played-750ms-73', { onset: 1.5, staff: '2', units: 12 }]]);
    });

    it('takes a note moved for a change, though nothing was decided about any divergence', () => {
        const work = aligned();
        const next = workReducer(work, {
            type: 'set-alignment',
            alignment: {
                ...alignmentsOf(work)[0],
                edits: new Map([['played-750ms-73', { onset: 1.5 }]]),
            },
            newCallId: 'unused',
        });

        expect(next).not.toBe(work);
        expect(alignmentsOf(next)[0].edits.get('played-750ms-73')).toEqual({ onset: 1.5 });
    });

    it('reads nothing out of a chain that has aligned nothing', () => {
        expect(alignmentsOf(base())).toEqual([]);
    });

    it('drops a call that does not say which recording it is about', () => {
        const nameless: Call = { id: 'al', name: 'AlignSource', options: { midi: 'take-1.mid' } };
        expect(alignmentsOf({ ...base(), provenance: [nameless] })).toEqual([]);
    });

    it('reads a resolution that says something else entirely as no resolution', () => {
        const odd: Call = {
            id: 'al',
            name: 'AlignSource',
            options: {
                source: 'take-1',
                resolutions: [['missing-n7', { reading: 7 }], 'nonsense'],
            },
        };
        expect(alignmentsOf({ ...base(), provenance: [odd] })[0].resolutions.size).toBe(0);
    });

    it('reads which sign the reader picked, and only a sign there is', () => {
        const signed: Call = {
            id: 'al',
            name: 'AlignSource',
            options: {
                source: 'take-1',
                resolutions: [
                    ['added-750ms-73', { reading: 'ornamentation', action: 'add-sign', sign: 'turn' }],
                    ['added-900ms-60', { reading: 'ornamentation', action: 'add-sign', sign: 'flourish' }],
                ],
            },
        };
        const read = alignmentsOf({ ...base(), provenance: [signed] })[0].resolutions;

        expect(read.get('added-750ms-73')).toEqual({ reading: 'ornamentation', action: 'add-sign', sign: 'turn' });
        expect(read.get('added-900ms-60')).toEqual({ reading: 'ornamentation', action: 'add-sign' });
    });

    it('writes back through the call that names the same take', () => {
        const next = workReducer(aligned(), {
            type: 'set-alignment',
            alignment: {
                ...alignmentsOf(aligned())[0],
                resolutions: new Map([
                    ...resolutions,
                    ['added-p3', { reading: 'ornamentation', action: 'record' }],
                ]),
            },
            newCallId: 'unused',
        });

        expect(next.provenance.filter(({ name }) => name === 'AlignSource')).toHaveLength(1);
        expect(alignmentsOf(next)[0].resolutions.size).toBe(2);
    });

    it('says on the call which readings it wrote, once they are written', () => {
        const work = aligned();
        const next = workReducer(work, {
            type: 'set-alignment',
            alignment: alignmentsOf(work)[0],
            readings: ['reading-played-750ms-73', 'reading-tie-n4'],
            newCallId: 'unused',
        });
        const call = next.provenance.find(({ name }) => name === 'AlignSource');

        expect(call?.elements).toEqual(['reading-played-750ms-73', 'reading-tie-n4']);
        // And nothing that was on the call has moved, the option no desk knows of included
        expect(call?.options).toMatchObject(align.options);
        expect(call?.id).toBe('al');
    });

    it('keeps the readings it has when a decision is made that has not been written yet', () => {
        const work = aligned();
        const next = workReducer(work, {
            type: 'set-alignment',
            alignment: { ...alignmentsOf(work)[0], resp: 'someone else' },
            newCallId: 'unused',
        });

        expect(next.provenance.find(({ name }) => name === 'AlignSource')?.elements).toEqual(['recorded']);
    });

    it('names no readings where writing left none in the score', () => {
        const work = aligned();
        const next = workReducer(work, {
            type: 'set-alignment',
            alignment: alignmentsOf(work)[0],
            readings: [],
            newCallId: 'unused',
        });

        expect(next.provenance.find(({ name }) => name === 'AlignSource')).not.toHaveProperty('elements');
    });

    it('changes nothing where the same readings are written again', () => {
        const work = aligned();
        const next = workReducer(work, {
            type: 'set-alignment',
            alignment: alignmentsOf(work)[0],
            readings: ['recorded'],
            newCallId: 'unused',
        });

        expect(next).toBe(work);
    });

    it('opens a second call for a second take', () => {
        const next = workReducer(aligned(), {
            type: 'set-alignment',
            alignment: {
                source: 'take-2',
                midi: 'take-2.mid',
                model: 'v3',
                minConfidence: 0,
                resolutions: new Map(),
                edits: new Map(),
                resp: 'NP',
                certainty: 'medium',
            },
            newCallId: 'a2',
        });

        expect(alignmentsOf(next).map((entry) => entry.source)).toEqual(['take-1', 'take-2']);
    });

    it('says nothing changed, by reference, when the same review comes back', () => {
        const work = aligned();
        expect(
            workReducer(work, {
                type: 'set-alignment',
                alignment: alignmentsOf(work)[0],
                newCallId: 'unused',
            }),
        ).toBe(work);
    });

    it('keeps what has no UI: the other options, and the rest of the call', () => {
        const next = workReducer(aligned(), {
            type: 'set-alignment',
            alignment: { ...alignmentsOf(aligned())[0], resp: 'somebody else' },
            newCallId: 'unused',
        });

        const call = byId(next, 'al');
        expect(call.options['note']).toBe('hand-written');
        expect(call.elements).toEqual(['recorded']);
    });

    it('says nothing about the performance, so it is not counted', () => {
        // Which sounding event realises which written note is what a reconstruction reads before
        // it has claimed anything at all about how the piece was played.
        expect(describesPerformance(align)).toBe(false);
    });
});
