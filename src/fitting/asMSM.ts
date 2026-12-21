import { Alignment, AlignedGrace, AlignedNote, AlignedPedal, ScoreNote } from "./alignment"
import { parseTravel } from "../performance/pedalTravel"
import { readTimeSignatures } from "../utils/score"
import { v4 } from "uuid";
import type { GraceGroup } from "espressivo";
import { symbolOf } from "../mei/symbols";

/** What one `<when>` says about the note it times, or nothing where it leaves any of it out. */
const performedOf = (when: Element) => {
    const absolute = when.getAttribute('absolute')?.replace('ms', '')
    const duration = when.querySelector('extData[type="duration"]')?.textContent?.replace('ms', '')
    const velocity = when.querySelector('extData[type="velocity"]')?.textContent
    if (!absolute || !duration || !velocity) return null
    const symbol = symbolOf(when)
    return {
        'milliseconds.date': +absolute,
        'milliseconds.date.end': +absolute + (+duration),
        velocity: +velocity,
        source: when.closest('recording')?.getAttribute('source') || undefined,
        ...(symbol && { symbol }),
    }
}

/**
 * Enriches a converted MSM with the performance data encoded in the MEI.
 *
 * Of two notes at one date and pitch, the longer is kept and takes the other's performance data.
 *
 * @param msmXml the same MEI converted to MSM.
 * @param graces the grace notes the conversion left out; omitted, the alignment has none.
 */
export const asMSM = (mei: string, msmXml: string, graces: readonly GraceGroup[] = []) => {
    const msmDoc = new DOMParser().parseFromString(msmXml, 'application/xml')

    const meiDoc = new DOMParser().parseFromString(mei, 'application/xml')

    const discardedNoteMap = new Map<string, string>()

    const notesByKey = new Map<string, Element>()
    const originalNotes: Element[] = []
    for (const note of msmDoc.querySelectorAll('note')) {
        const key = `${note.getAttribute('date')}-${note.getAttribute('midi.pitch')}`
        const candidate = notesByKey.get(key)

        if (candidate) {
            if (+(note.getAttribute('duration') || 0) > +(candidate.getAttribute('duration') || 0)) {
                originalNotes[originalNotes.indexOf(candidate)] = note
                notesByKey.set(key, note)
                const discardedId = candidate.getAttribute('xml:id')
                const keptId = note.getAttribute('xml:id')
                if (discardedId && keptId) discardedNoteMap.set(discardedId, keptId)
            } else {
                const discardedId = note.getAttribute('xml:id')
                const keptId = candidate.getAttribute('xml:id')
                if (discardedId && keptId) discardedNoteMap.set(discardedId, keptId)
            }
        } else {
            notesByKey.set(key, note)
            originalNotes.push(note)
        }
    }

    // Which voice each note is written in, by `xml:id`, read off the MEI: the MSM merges every
    // layer of a staff into one part.
    // [knowledge] Not `Mei.layersToStaffs()`: it rewrites the score, breaking cross-layer ties
    // and dropping `@staff`-borne hairpins and dynamics.
    const voiceByNoteId = new Map<string, { staff: string; layer: string }>()
    for (const note of meiDoc.querySelectorAll('note')) {
        const id = note.getAttribute('xml:id')
        if (!id) continue
        const layer = note.closest('layer')
        voiceByNoteId.set(id, {
            staff: note.closest('staff')?.getAttribute('n') ?? '',
            // `@def` before `@n`, which is `Mei.getLayerId`'s rule and not this file's invention.
            layer: layer?.getAttribute('def') ?? layer?.getAttribute('n') ?? '',
        })
    }

    const whensByRefId = new Map<string, Element[]>()
    for (const when of meiDoc.querySelectorAll('when[data]')) {
        const data = when.getAttribute('data') || ''
        for (const token of data.split(/\s+/)) {
            if (token.startsWith('#')) {
                const refId = token.slice(1)
                let list = whensByRefId.get(refId)
                if (!list) {
                    list = []
                    whensByRefId.set(refId, list)
                }
                list.push(when)
            }
        }
    }

    for (const [discardedId, keptId] of discardedNoteMap) {
        const whens = whensByRefId.get(discardedId) || []
        for (const when of whens) {
            console.warn(`Duplicate onset: reassigning performance data from #${discardedId} to #${keptId}`)
            const currentData = when.getAttribute('data') || ''
            when.setAttribute('data', currentData.replace(`#${discardedId}`, `#${keptId}`))
        }
        if (whens.length) {
            const existing = whensByRefId.get(keptId) || []
            whensByRefId.set(keptId, existing.concat(whens))
            whensByRefId.delete(discardedId)
        }
    }

    // What the score says of an MSM note, the recording aside.
    const scoreOf = (note: Element): ScoreNote => {
        const part = Number(note.closest('part')?.getAttribute('number'))
        const voice = voiceByNoteId.get(note.getAttribute('xml:id') ?? '')
        return {
            part,
            // A note the MEI does not place falls back to its part, so `staff` agrees with `part`.
            staff: voice?.staff || String(part),
            layer: voice?.layer ?? '',
            'xml:id': note.getAttribute('xml:id') || v4(),
            'date': Number(note.getAttribute('date')),
            'duration': Number(note.getAttribute('duration')),
            'pitchname': note.getAttribute('pitchname') || '',
            'octave': Number(note.getAttribute('octave')),
            'accidentals': Number(note.getAttribute('accidentals')),
            'midi.pitch': Number(note.getAttribute('midi.pitch')),
        }
    }

    const msmNotes: AlignedNote[] = []
    for (const note of originalNotes) {
        const noteId = note.getAttribute('xml:id')
        const whens = noteId ? (whensByRefId.get(noteId) || []) : []
        if (whens.length === 0) continue

        // Several records of one take on one note, each with the pitch that sounded, are the note
        // played as an ornament: one row, timed and struck as the figure's first note.
        const figures = new Map<string | undefined, Element[]>()
        for (const when of whens) {
            if (!when.querySelector('extData[type="pitch"]')) continue
            const source = when.closest('recording')?.getAttribute('source') || undefined
            const figure = figures.get(source)
            if (figure) figure.push(when)
            else figures.set(source, [when])
        }

        for (const when of whens) {
            const source = when.closest('recording')?.getAttribute('source') || undefined

            const figure = figures.get(source)
            if (figure && figure.length > 1 && figure.includes(when)) {
                if (when !== figure[0]) continue
                const played = figure
                    .map(performedOf)
                    .filter((entry) => entry !== null)
                    .sort((a, b) => a['milliseconds.date'] - b['milliseconds.date'])
                if (played.length === 0) continue

                msmNotes.push({
                    ...scoreOf(note),
                    'milliseconds.date': played[0]['milliseconds.date'],
                    'milliseconds.date.end': Math.max(...played.map((entry) => entry['milliseconds.date.end'])),
                    velocity: played[0].velocity,
                    source,
                    ...(played[0].symbol && { symbol: played[0].symbol }),
                })
                continue
            }

            const absolute = when.getAttribute('absolute')?.replace('ms', '')
            const duration = when.querySelector('extData[type="duration"]')?.textContent?.replace('ms', '')
            const velocity = when.querySelector('extData[type="velocity"]')?.textContent

            if (!absolute || !duration || !velocity) continue

            // Off the `<when>`, so that it follows the timing to the longer of two unison notes.
            const symbol = symbolOf(when)

            msmNotes.push({
                ...scoreOf(note),

                'milliseconds.date': +absolute,
                'milliseconds.date.end': +absolute + (+duration),
                velocity: +velocity,
                source,
                ...(symbol && { symbol }),
            })
        }
    }

    const msmPedals = Array
        .from(meiDoc.querySelectorAll('when[type="sustain"], when[type="soft"]')).map((when, index) => {
            const absolute = when.getAttribute('absolute')?.replace('ms', '')
            const duration = when.querySelector('extData[type="duration"]')?.textContent?.replace('ms', '')
            if (!absolute || !duration) return null

            const type = when.getAttribute('type') === 'sustain' ? 'sustain' : 'soft'
            const source = when.closest('recording')?.getAttribute('source') || undefined
            const travel = when.querySelector('extData[type="travel"]')?.textContent

            const pedalOnset = +absolute
            const followingNotes = msmNotes.filter(n => typeof n['milliseconds.date'] === 'number' && n['milliseconds.date'] >= pedalOnset)
            const closest = followingNotes.sort((a, b) => (a['milliseconds.date'] - b['milliseconds.date']))[0]
            const xmlId = closest ? `${type}-${closest.date}` : `pedal-${index}`

            const msmPedal: AlignedPedal = {
                'xml:id': xmlId,
                'milliseconds.date': pedalOnset,
                'milliseconds.date.end': pedalOnset + (+duration),
                'type': type,
                source,
                ...(travel && { travel: parseTravel(travel) })
            }
            return msmPedal
        })
        .filter((pedal) => pedal !== null) as AlignedPedal[]

    // One row per grace note and `<when>`. A group tied to no score note brings no rows.
    const msmGraces: AlignedGrace[] = graces.flatMap((group, index) => {
        if (group.principal === null) return []
        const principal = group.principal
        const last = Math.max(...group.notes.map((note) => note.slot))
        const principalPitch = Number(
            originalNotes
                .find((note) => note.getAttribute('xml:id') === principal)
                ?.getAttribute('midi.pitch'),
        )
        return group.notes.flatMap((note) => {
            const id = note.id
            if (id === null) return []
            return (whensByRefId.get(id) ?? []).flatMap((when) => {
                const performed = performedOf(when)
                if (!performed) return []
                const row: AlignedGrace = {
                    'xml:id': id,
                    group: group.id ?? `grace-${String(index)}`,
                    principal,
                    tied:
                        group.tiedToPrincipal &&
                        note.slot === last &&
                        note.pitch === principalPitch,
                    part: group.part,
                    date: group.date,
                    slot: note.slot,
                    'midi.pitch': note.pitch,
                    pitchname: note.pitchname,
                    accidentals: note.accidentals,
                    ...performed,
                }
                return [row]
            })
        })
    })

    // A principal its last grace note is tied into has no `<when>` of its own: it stays out of the
    // notes, where a fitter would read it as struck, but not out of the score.
    const timed = new Set(msmNotes.map((note) => note['xml:id']))
    const tiedInto = new Set(msmGraces.filter((grace) => grace.tied).map((grace) => grace.principal))
    const tiedPrincipals = originalNotes
        .filter((note) => {
            const id = note.getAttribute('xml:id') ?? ''
            return tiedInto.has(id) && !timed.has(id)
        })
        .map(scoreOf)

    const newMSM = new Alignment(msmNotes, readTimeSignatures(msmDoc))
    newMSM.pedals = msmPedals
    newMSM.graces = msmGraces
    newMSM.tiedPrincipals = tiedPrincipals

    return newMSM
}
