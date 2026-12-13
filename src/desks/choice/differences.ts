import type { AlignedNote, AlignedPedal } from "../../fitting/alignment"
import { onsetSeconds, pedalOnsetSeconds, releaseSeconds, soundedSeconds, wasSounded } from "../noteTiming"

/**
 * Within this many milliseconds two readings strike a note alike, hold it alike, or have a pedal
 * down alike.
 *
 * Takes of one roll agree to the millisecond nearly everywhere, the rest being rounding: of the
 * 450 notes of WM 225 the two takes put 442 within a millisecond of each other. On the roll, at the
 * zoom it opens at, a few milliseconds is a fraction of a pixel, and to the ear it is nothing.
 */
export const AGREE_MS = 5

/** How one reading departs from the reference in a note, in milliseconds. */
export interface Departure {
    source: string
    /** Later (+) or earlier (−) than the reference strikes the note. */
    onset: number
    /** Longer (+) or shorter (−) than the reference holds it. */
    length: number
}

/** How the readings of one score note differ from each other. */
export interface NoteDifference {
    /**
     * The row the others are measured from: the reading the chain took the timing from, or else
     * the first reading that sounds the note.
     */
    reference: AlignedNote
    /** Every other reading that sounds the note, and how far it is from the reference. */
    departures: Departure[]
    /** The readings that do not sound the note at all. */
    silent: string[]
    /** Some reading strikes or holds the note more than {@link AGREE_MS} apart, or leaves it out. */
    differs: boolean
}

/** Further apart than {@link AGREE_MS}: a difference worth showing. */
const apart = (ms: number): boolean => Math.abs(ms) > AGREE_MS

/**
 * How the readings of one score note differ.
 *
 * @param rows the note's rows, one per reading, in the order the readings are coloured
 * @param readings every reading that sounds notes, so one that leaves this note out is noticed
 * @param taken the reading the chain took the note's timing from, as `takenNotes` has it
 */
export const noteDifference = (
    rows: readonly AlignedNote[],
    readings: readonly string[],
    taken: string | null | undefined,
): NoteDifference | undefined => {
    const sounded = rows.filter(wasSounded)
    const reference = sounded.find(row => taken && row.source === taken) ?? sounded[0]
    if (!reference) return undefined

    const departures = sounded
        .filter(row => row !== reference)
        .map(row => ({
            source: row.source ?? '',
            onset: (onsetSeconds(row) - onsetSeconds(reference)) * 1000,
            length: (soundedSeconds(row) - soundedSeconds(reference)) * 1000,
        }))
    // A note written outside every `<recording>` is no reading's, so no reading leaves it out.
    const silent = rows.some(row => row.source)
        ? readings.filter(source => !sounded.some(row => row.source === source))
        : []

    return {
        reference,
        departures,
        silent,
        differs: silent.length > 0 || departures.some(departure => apart(departure.onset) || apart(departure.length)),
    }
}

/**
 * Whether the readings of one score note strike it at one velocity: every reading that sounds
 * notes sounds this one, and every row of it is at the same velocity.
 *
 * Exactly the same, with no tolerance such as the timing's {@link AGREE_MS}: the readings give a
 * velocity in whole steps, so there is no rounding to allow for, and two a step apart differ. Of
 * the 450 notes of WM 225 the two takes strike 158 alike, and most of the rest a step to three
 * apart.
 *
 * @param rows the note's rows, one per reading
 * @param readings every reading that sounds notes, so one that leaves this note out is noticed
 */
export const velocitiesAgree = (rows: readonly AlignedNote[], readings: readonly string[]): boolean => {
    if (rows.length === 0 || !rows.every(wasSounded)) return false
    // A note written outside every `<recording>` is no reading's, so no reading leaves it out.
    const silent = rows.some(row => row.source) && readings.some(source => !rows.some(row => row.source === source))
    return !silent && new Set(rows.map(row => row.velocity)).size === 1
}

/** A stretch of the recording, in seconds. */
export interface Span {
    from: number
    to: number
}

/** Spans that overlap or come within `gap` seconds of each other, as one. */
const joined = (spans: readonly Span[], gap: number): Span[] =>
    spans
        .toSorted((a, b) => a.from - b.from)
        .reduce<Span[]>((all, span) => {
            const last = all.at(-1)
            return last && span.from <= last.to + gap
                ? [...all.slice(0, -1), { from: last.from, to: Math.max(last.to, span.to) }]
                : [...all, { ...span }]
        }, [])

/** When one reading has one pedal down, as spans, presses that overlap taken for one. */
const downSpans = (pedals: readonly AlignedPedal[], type: AlignedPedal['type'], source: string): Span[] =>
    joined(
        pedals
            .filter(pedal => pedal.type === type && pedal.source === source)
            .map(pedal => ({ from: pedalOnsetSeconds(pedal), to: releaseSeconds(pedal) }))
            .filter(({ from, to }) => Number.isFinite(from) && Number.isFinite(to)),
        0,
    )

/**
 * Where the readings do not have one pedal down alike, in seconds: wherever one of them has it
 * down and another has it up.
 *
 * Asked of the pedal's state rather than press by press, since that is what the lanes draw and
 * where the eye finds a difference: one reading lifting a moment before the other is a sliver
 * between the two lifts, not two presses that differ from end to end. A press held over what
 * another reading plays as two is the gap between the two, where one line is up and the other
 * down. Slivers no longer than {@link AGREE_MS} are left out.
 */
export const pedalDivergence = (
    pedals: readonly AlignedPedal[],
    type: AlignedPedal['type'],
    readings: readonly string[],
): Span[] => {
    const down = readings.map(source => downSpans(pedals, type, source))
    const isDown = (spans: readonly Span[], at: number) => spans.some(span => span.from <= at && at < span.to)
    const edges = [...new Set(down.flat().flatMap(span => [span.from, span.to]))].sort((a, b) => a - b)

    const differing: Span[] = []
    for (const [i, from] of edges.entries()) {
        const to = edges[i + 1]
        if (to === undefined) break
        const middle = (from + to) / 2
        const states = new Set(down.map(spans => isDown(spans, middle)))
        if (states.size > 1) differing.push({ from, to })
    }
    return joined(differing, 0).filter(span => (span.to - span.from) * 1000 > AGREE_MS)
}

/**
 * Differences this close together, in seconds, are one place to go to: the notes of one chord,
 * or a lift and a press a moment later.
 */
const NEAR = 1

/** Everything on the timing roll that differs between the readings. */
interface TimingDifferences {
    /** By `xml:id`, every score note that some reading sounds. */
    notes: ReadonlyMap<string, NoteDifference>
    /** By pedal, where the readings do not have it down alike. */
    pedals: ReadonlyMap<AlignedPedal['type'], readonly Span[]>
    /** Where the differences are, near ones taken together, in the order they come. */
    places: readonly Span[]
}

/**
 * Everything on the timing roll that differs between the readings, and where.
 *
 * @param readings every reading, in the order the desk colours them
 * @param taken by `xml:id`, the reading the chain took the timing of each note from
 */
export const timingDifferences = (
    notes: readonly AlignedNote[],
    pedals: readonly AlignedPedal[],
    readings: readonly string[],
    taken: ReadonlyMap<string, string | null>,
): TimingDifferences => {
    const rank = (row: AlignedNote) => {
        const index = readings.indexOf(row.source ?? '')
        return index < 0 ? readings.length : index
    }
    const playing = readings.filter(source => notes.some(note => note.source === source && wasSounded(note)))

    const groups = Map.groupBy(notes, note => note['xml:id'])
    const byNote = new Map<string, NoteDifference>()
    for (const [id, rows] of groups) {
        const difference = noteDifference(rows.toSorted((a, b) => rank(a) - rank(b)), playing, taken.get(id))
        if (difference) byNote.set(id, difference)
    }

    const pedalling = new Map<AlignedPedal['type'], Span[]>()
    for (const type of ['sustain', 'soft'] as const) {
        if (!pedals.some(pedal => pedal.type === type)) continue
        pedalling.set(type, pedalDivergence(pedals, type, readings))
    }

    const noteSpans = [...byNote].flatMap(([id, difference]): Span[] => {
        if (!difference.differs) return []
        const rows = (groups.get(id) ?? []).filter(wasSounded)
        return [{
            from: Math.min(...rows.map(onsetSeconds)),
            to: Math.max(...rows.map(releaseSeconds)),
        }]
    })

    return {
        notes: byNote,
        pedals: pedalling,
        places: joined([...noteSpans, ...[...pedalling.values()].flat()], NEAR),
    }
}
