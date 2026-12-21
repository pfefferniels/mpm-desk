/**
 * Every edit a work file can undergo, as one pure function, and undo/redo over it.
 *
 * An edit that changes nothing returns the state it was given, by reference.
 */
// [knowledge] Keep both reducers pure, with fresh ids arriving in the action: React may call a
// reducer twice for one dispatch and needs the same answer.

import { serializeWorkFile, type Call, type WorkFile } from './Work';
import type {
    PartLayout,
    VoiceMove,
    VoiceSelection,
} from '../fitting/transformers/voices/ProcessVoices';
import type { Action, Resolution } from '../alignment/readings';
import type { NoteEdit } from '../alignment/transcription';
import { isSignKind } from '../alignment/transcription/figure';
import { isRecordedModelId, type RecordedModelId } from '../alignment/mlign/models';
import { followExpansions, movesGuides } from './guides';

/** The empty document the editor starts on, before a file is opened. */
export const EMPTY_WORK: WorkFile = { name: '', mei: '', mpm: '', provenance: [] };

/** The desk bag, opaque to the document: its shape belongs to the desks. */
export type Secondary = NonNullable<WorkFile['secondary']>;

/** A desk bag, or a function of the previous one, as `React.SetStateAction` takes it. */
export type SecondaryUpdate = Secondary | ((previous: Secondary) => Secondary);

/** The title and author the metadata desk edits. */
export interface WorkMetadata {
    author: string;
    title: string;
}

export type MetadataUpdate = WorkMetadata | ((previous: WorkMetadata) => WorkMetadata);

/** Every way the document changes. */
export type WorkAction =
    /** Replaces the document with an opened file, and clears the history. */
    | { type: 'load'; work: WorkFile }
    /** Appends a call. */
    | { type: 'add-call'; call: Call }
    /** Removes calls by id. */
    | { type: 'remove-calls'; ids: readonly string[] }
    /** Removes the calls named by `remove` and appends `add` in order, as one undo step. */
    | { type: 'replace-calls'; remove: readonly string[]; add: readonly Call[] }
    /** Replaces a call's options, keeping its id and its place in the chain. */
    | { type: 'edit-call'; id: string; options: Call['options'] }
    /** The desk bag replaced, or updated from its previous value. */
    | { type: 'set-secondary'; update: SecondaryUpdate }
    /**
     * Sets the title and author on the chain's `InsertMetadata` call, appending one with
     * `newCallId` if there is none.
     */
    | { type: 'set-metadata'; update: MetadataUpdate; newCallId: string }
    /**
     * Sets the voice layout on the chain's `ProcessVoices` call, appending one with `newCallId`
     * if there is none.
     */
    | { type: 'set-voices'; update: VoicesUpdate; newCallId: string }
    /**
     * Sets what was decided about one take on the `AlignSource` call naming its `@source`,
     * appending one with `newCallId` if there is none.
     *
     * `readings`, the `xml:id`s of the readings just written to the score, become the call's
     * `elements`; absent, the call keeps the ones it has.
     */
    | {
          type: 'set-alignment';
          alignment: WorkAlignment;
          readings?: readonly string[];
          newCallId: string;
      };

/** Shared so that a bag that was never there and a bag emptied to `{}` compare as one thing. */
const NO_SECONDARY: Secondary = {};

/** The desk bag, or one shared `{}` where the document holds none. */
export const secondaryOf = (work: WorkFile): Secondary => work.secondary ?? NO_SECONDARY;

// [knowledge] Title and author travel as the `InsertMetadata` options, which the runner builds
// `<metadata>` from. Keep `metadataOf` and `set-metadata` agreeing on their shape.

/** The first `text` in a list of `{ text }`, or `''` for anything else. */
const firstText = (value: unknown): string => {
    if (!Array.isArray(value)) return '';
    const first: unknown = value[0];
    if (typeof first !== 'object' || first === null || !('text' in first)) return '';
    return typeof first.text === 'string' ? first.text : '';
};

/** The title and author, read off the chain's first `InsertMetadata` call. */
export const metadataOf = (work: WorkFile): WorkMetadata => {
    const options = work.provenance.find((entry) => entry.name === 'InsertMetadata')?.options;
    return {
        author: firstText(options?.['authors']),
        title: firstText(options?.['comments']),
    };
};

// [knowledge] Likewise keep `voicesOf` and `set-voices` agreeing on the `ProcessVoices` shape.

/** What the voices desk edits: the parts, and the moves that override them. */
export interface WorkVoices {
    parts: readonly PartLayout[];
    moves: readonly VoiceMove[];
}

export type VoicesUpdate = WorkVoices | ((previous: WorkVoices) => WorkVoices);

/** The empty layout: one part per staff, as converted. */
const NO_VOICES: WorkVoices = { parts: [], moves: [] };

const readParts = (value: unknown): WorkVoices['parts'] => {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry: unknown) => {
        if (typeof entry !== 'object' || entry === null) return [];
        const part = entry as Record<string, unknown>;
        if (typeof part['number'] !== 'number') return [];
        return [
            {
                number: part['number'],
                name: typeof part['name'] === 'string' ? part['name'] : '',
                voices: Array.isArray(part['voices'])
                    ? part['voices'].filter((v: unknown): v is string => typeof v === 'string')
                    : [],
            },
        ];
    });
};

/** A move's selector in one of the two forms the transformer acts on, or `null`. */
const readSelection = (value: unknown): VoiceSelection | null => {
    if (typeof value !== 'object' || value === null) return null;
    const select = value as Record<string, unknown>;

    if (Array.isArray(select['noteIDs'])) {
        return { noteIDs: select['noteIDs'].filter((id: unknown): id is string => typeof id === 'string') };
    }
    if (
        typeof select['voice'] === 'string' &&
        typeof select['from'] === 'number' &&
        typeof select['to'] === 'number'
    ) {
        return { voice: select['voice'], from: select['from'], to: select['to'] };
    }
    return null;
};

const readMoves = (value: unknown): WorkVoices['moves'] => {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry: unknown) => {
        if (typeof entry !== 'object' || entry === null) return [];
        const move = entry as Record<string, unknown>;
        if (typeof move['part'] !== 'number') return [];
        const select = readSelection(move['select']);
        if (!select) return [];
        return [{ part: move['part'], select }];
    });
};

/** The layout, read off the chain's first `ProcessVoices` call. */
export const voicesOf = (work: WorkFile): WorkVoices => {
    const options = work.provenance.find((entry) => entry.name === 'ProcessVoices')?.options;
    if (!options) return NO_VOICES;
    return { parts: readParts(options['parts']), moves: readMoves(options['moves']) };
};

/** Part `@number` ⇒ name, for the parts that have been named. */
export const partNamesOf = (work: WorkFile): Map<number, string> => {
    const names = new Map<number, string>();
    for (const part of voicesOf(work).parts) {
        if (part.name) names.set(part.number, part.name);
    }
    return names;
};

// An alignment is recorded as a call though no transformer runs it: the MEI keeps each reading
// but not the `Action` decided for it, which a re-run needs. One call per take.

/** What the alignment desk records about one take. */
export interface WorkAlignment {
    /** The `<recording @source>` this call is about, and what `MakeChoice` selects it by. */
    source: string;
    /** The file name of the performance it was aligned against. */
    midi: string;
    /** The model that ran, kept after the model retires. */
    model: RecordedModelId;
    /** Matches the model was less sure of than this were not written. */
    minConfidence: number;
    /** The reader's decision on each divergence, by the id `divergencesOf` gives it. */
    resolutions: ReadonlyMap<string, Resolution>;
    /** The reader's changes to single transcribed notes, by the id each is written under. */
    edits: ReadonlyMap<string, NoteEdit>;
    /** Who decided, and how sure. Written into every `<when>` the decisions reach. */
    resp: string;
    certainty: string;
}

const readResolutions = (value: unknown): ReadonlyMap<string, Resolution> => {
    // A `Map` after the reviver; a list of pairs in a file that lost the envelope.
    const entries: unknown[] =
        value instanceof Map ? [...value.entries()] : Array.isArray(value) ? value : [];

    return new Map(
        entries.flatMap((entry: unknown) => {
            if (!Array.isArray(entry) || entry.length !== 2) return [];
            const [id, resolution] = entry as [unknown, unknown];
            if (typeof id !== 'string') return [];
            if (typeof resolution !== 'object' || resolution === null) return [];

            const held = resolution as Record<string, unknown>;
            if (typeof held['reading'] !== 'string') return [];
            if (typeof held['action'] !== 'string') return [];
            return [
                [
                    id,
                    {
                        reading: held['reading'],
                        action: held['action'] as Action,
                        ...(isSignKind(held['sign']) && { sign: held['sign'] }),
                    },
                ],
            ];
        }),
    );
};

const readEdits = (value: unknown): ReadonlyMap<string, NoteEdit> => {
    const entries: unknown[] =
        value instanceof Map ? [...value.entries()] : Array.isArray(value) ? value : [];

    return new Map(
        entries.flatMap((entry: unknown) => {
            if (!Array.isArray(entry) || entry.length !== 2) return [];
            const [id, edit] = entry as [unknown, unknown];
            if (typeof id !== 'string' || typeof edit !== 'object' || edit === null) return [];

            const held = edit as Record<string, unknown>;
            const read: NoteEdit = {
                ...(typeof held['onset'] === 'number' ? { onset: held['onset'] } : {}),
                ...(typeof held['staff'] === 'string' ? { staff: held['staff'] } : {}),
                ...(typeof held['units'] === 'number' ? { units: held['units'] } : {}),
                ...(typeof held['is'] === 'string' && held['is'] ? { is: held['is'] } : {}),
            };
            return Object.keys(read).length > 0 ? [[id, read]] : [];
        }),
    );
};

const readAlignment = (options: Call['options']): WorkAlignment | null => {
    const source = options['source'];
    if (typeof source !== 'string' || !source) return null;

    return {
        source,
        midi: typeof options['midi'] === 'string' ? options['midi'] : '',
        // Kept as recorded, even for a retired model; a re-run aligns with `DEFAULT_MODEL`.
        model: isRecordedModelId(options['model']) ? options['model'] : 'v4',
        minConfidence:
            typeof options['minConfidence'] === 'number' ? options['minConfidence'] : 0,
        resolutions: readResolutions(options['resolutions']),
        edits: readEdits(options['edits']),
        resp: typeof options['resp'] === 'string' ? options['resp'] : '',
        certainty: typeof options['certainty'] === 'string' ? options['certainty'] : 'unknown',
    };
};

/**
 * Every take the document says was aligned, one per `AlignSource` call, in call order.
 *
 * Drops a call naming no `@source`.
 */
export const alignmentsOf = (work: WorkFile): WorkAlignment[] =>
    work.provenance
        .filter((call) => call.name === 'AlignSource')
        .map((call) => readAlignment(call.options))
        .filter((alignment): alignment is WorkAlignment => alignment !== null);

/** The calls that say nothing about the performance itself. */
// [knowledge] By name, for counting: testing `elements` would be better, but a call made a
// moment ago has none until the fit comes back.
const WRITES_NO_INSTRUCTION = new Set(['InsertMetadata', 'Describe', 'ProcessVoices', 'AlignSource']);

export const describesPerformance = (call: Call): boolean => !WRITES_NO_INSTRUCTION.has(call.name);

/** A call's options as the file's writer spells them, without what a run recorded. */
const spelled = ({ id, name, options }: Call): string =>
    serializeWorkFile({ ...EMPTY_WORK, provenance: [{ id, name, options }] });

/**
 * The calls with every remark's pointers to calls no longer held taken out.
 *
 * Returns `provenance` itself where no pointer was lost.
 */
const withoutLostPointers = (provenance: Call[]): Call[] => {
    const held = new Set(provenance.map((call) => call.id));
    let lost = false;
    const kept = provenance.map((call) => {
        const pointsTo = call.name === 'Describe' ? call.options['pointsTo'] : undefined;
        if (!Array.isArray(pointsTo) || pointsTo.every((id) => typeof id === 'string' && held.has(id))) return call;
        lost = true;
        return { ...call, options: { ...call.options, pointsTo: pointsTo.filter((id) => typeof id === 'string' && held.has(id)) } };
    });
    return lost ? kept : provenance;
};

/** Applies one edit, returning `state` itself if the edit changes nothing. */
export const workReducer = (state: WorkFile, action: WorkAction): WorkFile => {
    switch (action.type) {
        case 'load':
            return action.work;

        case 'add-call': {
            const provenance = [...state.provenance, action.call];
            // Guides follow an expansion of velocity, which changes their scale.
            return {
                ...state,
                provenance: movesGuides(action.call)
                    ? followExpansions(state.provenance, provenance)
                    : provenance,
            };
        }

        case 'remove-calls': {
            const dropping = new Set(action.ids);
            const kept = state.provenance.filter((call) => !dropping.has(call.id));
            if (kept.length === state.provenance.length) return state;

            // Taking an expansion of velocity away takes the guides back to the scale before it.
            const provenance = state.provenance.some((call) => dropping.has(call.id) && movesGuides(call))
                ? followExpansions(state.provenance, kept)
                : kept;

            return { ...state, provenance: withoutLostPointers(provenance) };
        }

        case 'replace-calls': {
            const dropping = new Set(action.remove);
            const dropped = state.provenance.filter((call) => dropping.has(call.id));
            if (dropped.length === 0 && action.add.length === 0) return state;
            const kept = state.provenance.filter((call) => !dropping.has(call.id));

            // A call put back unchanged stays the held one, keeping what a run recorded on it.
            const held = new Map(dropped.map((call) => [call.id, call]));
            const added = action.add.map((call) => {
                const was = held.get(call.id);
                return was && spelled(was) === spelled(call) ? was : call;
            });

            // Only the staying calls' guides follow; added calls were set on their own scale.
            const staying = [...dropped, ...added].some(movesGuides)
                ? followExpansions(state.provenance, [...kept, ...added]).slice(0, kept.length)
                : kept;
            const provenance = withoutLostPointers([...staying, ...added]);

            // The same calls in the same places is no edit.
            const unchanged =
                provenance.length === state.provenance.length &&
                provenance.every((call, i) => call === state.provenance[i]);
            return unchanged ? state : { ...state, provenance };
        }

        case 'edit-call': {
            const was = state.provenance.find((call) => call.id === action.id);
            if (!was) return state;
            const call: Call = { ...was, options: action.options };
            if (spelled(call) === spelled(was)) return state;

            const provenance = state.provenance.map((entry) => (entry === was ? call : entry));
            // Guides follow a retyped expansion of velocity to its new scale.
            return {
                ...state,
                provenance:
                    movesGuides(was) || movesGuides(call)
                        ? followExpansions(state.provenance, provenance)
                        : provenance,
            };
        }

        case 'set-secondary': {
            const previous = secondaryOf(state);
            const next =
                typeof action.update === 'function' ? action.update(previous) : action.update;
            if (next === previous) return state;
            return { ...state, secondary: next };
        }

        case 'set-metadata': {
            const existing = state.provenance.find((entry) => entry.name === 'InsertMetadata');
            const before = metadataOf(state);
            const after =
                typeof action.update === 'function' ? action.update(before) : action.update;
            if (after.author === before.author && after.title === before.title) return state;

            // Spread first, so options without a UI (`relatedResources`) survive.
            const options: Call['options'] = {
                ...existing?.options,
                authors: after.author ? [{ number: 0, text: after.author }] : [],
                comments: after.title ? [{ text: after.title }] : [],
            };
            // Likewise the rest of the call, such as its recorded `elements`.
            const call: Call = existing
                ? { ...existing, options }
                : { id: action.newCallId, name: 'InsertMetadata', options };

            return {
                ...state,
                provenance: existing
                    ? state.provenance.map((entry) => (entry.id === call.id ? call : entry))
                    : [...state.provenance, call],
            };
        }

        case 'set-voices': {
            const existing = state.provenance.find((entry) => entry.name === 'ProcessVoices');
            const before = voicesOf(state);
            const after =
                typeof action.update === 'function' ? action.update(before) : action.update;

            // Comparing JSON is sound here: a layout holds no `Map` or `Set`.
            if (JSON.stringify(after) === JSON.stringify(before)) return state;
            // An empty layout needs no call.
            if (!existing && after.parts.length === 0 && after.moves.length === 0) return state;

            const options: Call['options'] = {
                ...existing?.options,
                parts: after.parts,
                moves: after.moves,
            };
            const call: Call = existing
                ? { ...existing, options }
                : { id: action.newCallId, name: 'ProcessVoices', options };

            return {
                ...state,
                provenance: existing
                    ? state.provenance.map((entry) => (entry.id === call.id ? call : entry))
                    : [...state.provenance, call],
            };
        }

        case 'set-alignment': {
            const { alignment } = action;
            // The call for this take, picked out by its `@source`.
            const existing = state.provenance.find(
                (entry) => entry.name === 'AlignSource' && entry.options['source'] === alignment.source,
            );

            // Compared as JSON, with the `Map`s unwrapped, which `JSON.stringify` renders as `{}`.
            const flat = (entry: WorkAlignment) => ({
                ...entry,
                resolutions: [...entry.resolutions],
                edits: [...entry.edits],
            });
            const before = existing ? readAlignment(existing.options) : null;
            const readings = action.readings ?? existing?.elements ?? [];
            if (
                before &&
                JSON.stringify(flat(alignment)) === JSON.stringify(flat(before)) &&
                JSON.stringify(readings) === JSON.stringify(existing?.elements ?? [])
            ) {
                return state;
            }

            const options: Call['options'] = { ...existing?.options, ...alignment };
            const { elements: _recorded, ...rest } = existing ?? {
                id: action.newCallId,
                name: 'AlignSource',
            };
            void _recorded;
            // A call that changed nothing in the score names no readings.
            const call: Call = {
                ...rest,
                options,
                ...(readings.length > 0 && { elements: [...readings] }),
            };

            return {
                ...state,
                provenance: existing
                    ? state.provenance.map((entry) => (entry.id === call.id ? call : entry))
                    : [...state.provenance, call],
            };
        }
    }
};

/** How many undo steps are kept. */
export const MAX_HISTORY = 100;

export interface WorkHistory {
    past: WorkFile[];
    present: WorkFile;
    future: WorkFile[];
}

export type WorkHistoryAction = WorkAction | { type: 'undo' } | { type: 'redo' };

export const initialHistory = (work: WorkFile = EMPTY_WORK): WorkHistory => ({
    past: [],
    present: work,
    future: [],
});

export const canUndo = (state: WorkHistory): boolean => state.past.length > 0;
export const canRedo = (state: WorkHistory): boolean => state.future.length > 0;

/** `restored`, carrying `present`'s desk bag, which the history does not hold. */
const withLiveSecondary = (restored: WorkFile, present: WorkFile): WorkFile => {
    if (restored.secondary === present.secondary) return restored;
    const next = { ...restored };
    if (present.secondary === undefined) delete next.secondary;
    else next.secondary = present.secondary;
    return next;
};

/** Push onto the past, keeping the most recent {@link MAX_HISTORY} entries. */
const remember = (past: readonly WorkFile[], present: WorkFile): WorkFile[] =>
    [...past, present].slice(-MAX_HISTORY);

/**
 * {@link workReducer}, with a past and a future either side of it.
 *
 * Opening a file clears the history, and an edit that changes nothing is not a step. The desk
 * bag is not in the history: `set-secondary` updates only the present, and undo keeps the bag.
 */
export const workHistoryReducer = (
    state: WorkHistory,
    action: WorkHistoryAction,
): WorkHistory => {
    switch (action.type) {
        case 'undo': {
            const previous = state.past.at(-1);
            if (!previous) return state;
            return {
                past: state.past.slice(0, -1),
                present: withLiveSecondary(previous, state.present),
                future: [state.present, ...state.future],
            };
        }

        case 'redo': {
            const next = state.future.at(0);
            if (!next) return state;
            return {
                past: remember(state.past, state.present),
                present: withLiveSecondary(next, state.present),
                future: state.future.slice(1),
            };
        }

        case 'load':
            return initialHistory(workReducer(state.present, action));

        default: {
            const present = workReducer(state.present, action);
            if (present === state.present) return state;
            if (action.type === 'set-secondary') return { ...state, present };
            return { past: remember(state.past, state.present), present, future: [] };
        }
    }
};
