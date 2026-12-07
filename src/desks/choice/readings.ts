import { rowId, type AlignedNote, type AlignedPedal, type Alignment } from "../../fitting/alignment"
import { isCallOf } from "../../fitting/calls"
import type { ChoiceAspect, MakeChoiceOptions } from "../../fitting/transformers/choice/MakeChoice"
import { rangeCovering, type DateRange } from "../dateRange"
import { selectorWords } from "../selection"
import type { Call } from "../../model/Work"
import { callAddress } from "../../model/callAddress"

/** Every reading of the score, note by note and press by press. */
export interface Readings {
    notes: AlignedNote[]
    pedals: AlignedPedal[]
}

/**
 * How far the chain moved the recording's zero, in milliseconds.
 *
 * The middle of what separates each row's recorded onset from the onset the chain left it at.
 * `InsertTempo` takes the leader before the first note off every event alike; a correction, an
 * expansion or a collapsed arpeggio moves a few further, and a few do not move the middle. Zero
 * where nothing has shifted the recording, as before a tempo has been drawn.
 */
const zeroShiftMs = (recorded: Alignment, fitted: Alignment): number => {
    const onsets = new Map(recorded.allNotes.map(note => [rowId(note), note['milliseconds.date']]))
    const shifts = fitted.allNotes
        .map(note => (onsets.get(rowId(note)) ?? NaN) - note['milliseconds.date'])
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
    return shifts[Math.floor(shifts.length / 2)] ?? 0
}

/**
 * The readings as they were recorded, on the time axis the chain left the recording on.
 *
 * From the alignment as loaded, because the fitted one keeps only what `MakeChoice` took: once a
 * choice has been made for the piece every note there has one row, and the desk whose subject is
 * the readings showed one of them, with nothing to say that it had been chosen or over what.
 *
 * The recorded values rather than the corrected ones, too. The choice runs before every
 * correction, so these are what it chose between, and a velocity an expansion had stretched on the
 * kept reading alone would read as a difference the takes never had.
 *
 * Moved, though, by what the chain moved every event by. The other desks, the scroll they share
 * and a call revealed by its range all place the recording where the chain left it, which once a
 * tempo is drawn counts from the first note rather than from the start of the roll. A pedal down
 * before the first note starts at zero, as `shiftToFirstOnset` puts it.
 */
export const readingsOnFittedAxis = (recorded: Alignment, fitted: Alignment): Readings => {
    const shift = zeroShiftMs(recorded, fitted)
    return {
        notes: recorded.allNotes.map(note => ({
            ...note,
            'milliseconds.date': note['milliseconds.date'] - shift,
            'milliseconds.date.end': note['milliseconds.date.end'] - shift,
        })),
        pedals: recorded.pedals.map(pedal => ({
            ...pedal,
            'milliseconds.date': Math.max(0, pedal['milliseconds.date'] - shift),
            'milliseconds.date.end': pedal['milliseconds.date.end'] - shift,
        })),
    }
}

/**
 * The reading the chain went on with for each score note, by `xml:id`: the `@source` of the one
 * row the fitted alignment still holds of it.
 *
 * Read off what the chain did rather than worked out from the calls. Which call decides a note is
 * not simply the one whose scope names it: the first choice to reach a note settles it, and a later
 * one preferring another reading there finds nothing of that reading left and passes over it.
 *
 * A note the chain still holds several rows of is absent, since nothing has been taken for it yet.
 * One it holds no row of at all maps to `null`: `MakeChoice` takes notes that share a date, a
 * length and a pitch for one, so of a unison between two parts it keeps a single note.
 */
export const takenNotes = (recorded: Alignment, fitted: Alignment): Map<string, string | null> => {
    const kept = Map.groupBy(fitted.allNotes, note => note['xml:id'])
    const taken = new Map<string, string | null>()
    for (const id of new Set(recorded.allNotes.map(note => note['xml:id']))) {
        const rows = kept.get(id)
        if (!rows) taken.set(id, null)
        else if (rows.length === 1) taken.set(id, rows[0].source ?? null)
    }
    return taken
}

/**
 * The reading the chain took each score note's velocity from, by `xml:id`: the one a choice of the
 * velocity wrote onto its rows (`velocitySource`), or else, once a single row is left of it, that
 * row's reading, whose velocity it kept.
 *
 * Absent while every reading of a note stands at its own velocity; `null` where the chain kept no
 * row of the note, as {@link takenNotes} has it.
 */
export const takenVelocities = (recorded: Alignment, fitted: Alignment): Map<string, string | null> => {
    const kept = Map.groupBy(fitted.allNotes, note => note['xml:id'])
    const taken = new Map<string, string | null>()
    for (const id of new Set(recorded.allNotes.map(note => note['xml:id']))) {
        const rows = kept.get(id)
        const voiced = rows?.find(row => row.velocitySource !== undefined)?.velocitySource
        if (!rows) taken.set(id, null)
        else if (voiced !== undefined) taken.set(id, voiced)
        else if (rows.length === 1) taken.set(id, rows[0].source ?? null)
    }
    return taken
}

/** What became of a recorded press: the chain took it, or set it aside. */
export type PressState = 'taken' | 'set aside'

/**
 * What the chain did with each recorded press, by {@link rowId}: taken where a choice of the
 * pedalling kept it, set aside where none of the chain's output is it. A press no choice has
 * decided yet is absent, as a note is from {@link takenNotes}.
 *
 * Press by press rather than reading by reading, since a choice over a stretch takes one
 * reading's una corda there and leaves the rest of its pedalling to another.
 */
export const pressStates = (recorded: Alignment, fitted: Alignment): Map<string, PressState> => {
    const kept = new Map(fitted.pedals.map(pedal => [rowId(pedal), pedal]))
    const states = new Map<string, PressState>()
    for (const pedal of recorded.pedals) {
        const fittedPress = kept.get(rowId(pedal))
        if (!fittedPress) states.set(rowId(pedal), 'set aside')
        else if (fittedPress.chosen) states.set(rowId(pedal), 'taken')
    }
    return states
}

/**
 * The stretch of the score a press is held over, in ticks: from the first note its reading strikes
 * while it is down to the last. One struck under no note reaches from the note before it to the
 * note after, so that a choice of the pedalling over the stretch still finds it there.
 *
 * Off the notes of the press's own reading, since each reading is on its own clock.
 */
export const pressDates = (pedal: AlignedPedal, notes: readonly AlignedNote[]): DateRange | undefined => {
    const own = notes
        .filter(note => note.source === pedal.source)
        .toSorted((a, b) => a['milliseconds.date'] - b['milliseconds.date'])
    const from = pedal['milliseconds.date']
    const to = pedal['milliseconds.date.end']
    const under = own.filter(note => note['milliseconds.date'] >= from && note['milliseconds.date'] <= to)
    const around = under.length > 0
        ? under
        : [
            own.filter(note => note['milliseconds.date'] < from).at(-1),
            own.find(note => note['milliseconds.date'] > to),
        ].filter(note => note !== undefined)
    const [first, ...more] = around.map(note => note.date)
    return first === undefined ? undefined : rangeCovering(first, ...more)
}

/**
 * A reading's name on screen.
 *
 * Neither the `<recording>` nor the `<manifestation>` its `@source` points at carries a label:
 * the alignment desk writes none, and the published roll's two describe their capture in the same
 * words. So the `@source` is the name, and since a roll scan's is a UUID, it is cut as a call's
 * address is cut, as short as it can be while it still names one reading.
 */
export const readingName = (source: string, readings: readonly string[]): string =>
    callAddress(source, readings)

/** One reading a `MakeChoice` call prefers, and over what. */
export interface Preferred {
    /** The call, so the reader can select it from where it is drawn. */
    call: string
    source: string
    /** What it takes from the reading: all three where it names none. */
    aspects: readonly ChoiceAspect[]
    /** The notes it names, or the stretch of ticks it covers; undefined for the whole piece. */
    where?: { noteIDs: readonly string[] } | DateRange
    /** The pedals of a choice of the pedalling that names some. */
    pedals?: readonly string[]
    /** What it covers, in words: the whole piece, a stretch of ticks, or a count of notes. */
    scope: string
}

const EVERY_ASPECT: readonly ChoiceAspect[] = ['velocity', 'timing', 'pedalling']

/**
 * What every `MakeChoice` in the chain prefers, reading by reading, in the order of the calls.
 *
 * A choice of one aspect prefers its reading for that aspect, and a choice of the timing of the
 * whole piece for the pedalling as well, which it takes wherever no other choice has. A choice
 * that names a reading per aspect — velocity from one take, timing and pedalling from another —
 * prefers each of the two for part of what it takes.
 */
export const preferencesOf = (calls: readonly Call[]): Preferred[] =>
    calls.filter(isCallOf('MakeChoice')).flatMap((call): Preferred[] => {
        // Held as the transformer's own union: still intersected with the file's open record,
        // `in` cannot tell its arms apart.
        const { id } = call
        const options: MakeChoiceOptions = call.options
        const where = 'noteIDs' in options
            ? { noteIDs: options.noteIDs }
            : 'from' in options
              ? { from: options.from, to: options.to }
              : undefined
        const named = 'pedals' in options && options.pedals?.length ? options.pedals : undefined
        const pedals = named?.length === 1 ? ` (${named[0]})` : ''
        // Only a stretch or the whole piece can name its pedals, so a list of notes adds nothing.
        const scope = `${(where && selectorWords(where)) ?? 'the whole piece'}${pedals}`
        const placed = { where, ...(named && { pedals: named }), scope }

        if ('prefer' in options) {
            if (!options.prefer) return []
            const aspects: readonly ChoiceAspect[] = !options.aspect
                ? EVERY_ASPECT
                : options.aspect === 'timing' && !where
                  ? ['timing', 'pedalling']
                  : [options.aspect]
            return [{ call: id, source: options.prefer, aspects, ...placed }]
        }

        const taking: [ChoiceAspect, string][] = [
            ['velocity', options.velocity],
            ['timing', options.timing],
            ['pedalling', options.pedalling],
        ]
        const bySource = Map.groupBy(taking.filter(([, source]) => source), ([, source]) => source)
        return [...bySource].map(([source, aspects]) => ({
            call: id,
            source,
            aspects: aspects.map(([aspect]) => aspect),
            ...placed,
        }))
    })
