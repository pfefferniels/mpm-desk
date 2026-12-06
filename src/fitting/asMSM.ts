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
 * Enrich a converted MSM with the performance data encoded in the MEI.
 *
 * @param mei the source MEI, whose `<performance>` holds the onsets, durations and velocities
 * @param msmXml the same MEI converted to MSM — see `utils/espressivo.convertMei`
 * @param graces what that conversion left out (`MovementDocuments.graces`): the grace notes,
 * which the MSM has no place for and which come back as {@link AlignedGrace} rows. Omitted, the
 * alignment has none, and a chain that asks for them fits none.
 */
export const asMSM = (mei: string, msmXml: string, graces: readonly GraceGroup[] = []) => {
    const msmDoc = new DOMParser().parseFromString(msmXml, 'application/xml')

    // Enrich the official MSM with performance information
    const meiDoc = new DOMParser().parseFromString(mei, 'application/xml')

    const discardedNoteMap = new Map<string, string>()

    // O(N) duplicate detection using a Map keyed by "date-midiPitch"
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

    // Which voice each note is written in, by `xml:id`.
    //
    // Read off the MEI, because the MSM has already thrown it away: espressivo makes one `<part>`
    // per `<staffDef>` and merges every layer of a staff into it, so the staff survives as the
    // part number and the layer survives nowhere.
    //
    // `Mei.layersToStaffs()` answers the same question by rewriting the score into one staff per
    // layer, and is deliberately not used: measured against this transcription it breaks the one
    // tie that crosses two layers (`niduwx5`, 1800 ⇒ 360 ticks, plus a 477th orphan note), drops
    // the `@staff`-borne hairpins and dynamics, and numbers the parts 11/12/13/21/22/23 — three
    // changes to the score for a fact that is one `closest()` away.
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

    // Pre-index all when[data] elements by referenced ID for O(1) lookup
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

    // Reassign performance data from discarded duplicate notes to the longer note
    for (const [discardedId, keptId] of discardedNoteMap) {
        const whens = whensByRefId.get(discardedId) || []
        for (const when of whens) {
            console.warn(`Duplicate onset: reassigning performance data from #${discardedId} to #${keptId}`)
            const currentData = when.getAttribute('data') || ''
            when.setAttribute('data', currentData.replace(`#${discardedId}`, `#${keptId}`))
        }
        // Update index: move entries from discardedId to keptId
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
            // A note the MEI does not place falls back to the part it is in, so `staff` is
            // total and always agrees with `part`. It does not arise in practice — 476 of 476
            // notes resolve — but a partial `staff` is a layout that half-applies.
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

    // Collect notes with performance data
    const msmNotes: AlignedNote[] = []
    for (const note of originalNotes) {
        const noteId = note.getAttribute('xml:id')
        const whens = noteId ? (whensByRefId.get(noteId) || []) : []
        if (whens.length === 0) continue

        // Several records of one take on one note, each with the pitch that sounded, are that
        // note played as an ornament (as-played-by). The score has one note there, so the
        // fitting has one too: it begins where the figure begins, which is where the format
        // says the written note falls, and it sounds until the figure ends. The notes in
        // between are the ornament's and no row of their own.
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
                    // The symbol struck first, as the onset and the velocity are.
                    ...(played[0].symbol && { symbol: played[0].symbol }),
                })
                continue
            }

            const absolute = when.getAttribute('absolute')?.replace('ms', '')
            const duration = when.querySelector('extData[type="duration"]')?.textContent?.replace('ms', '')
            const velocity = when.querySelector('extData[type="velocity"]')?.textContent

            if (!absolute || !duration || !velocity) continue

            // Off the `<when>`, so that it follows the timing to the longer of two unison notes,
            // which the `<when>` itself does not name.
            const symbol = symbolOf(when)

            msmNotes.push({
                ...scoreOf(note),

                // performance stuff. the MEI states both in milliseconds already, and MSM wants
                // an absolute release rather than a length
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

            // find the closest following MSM note by onset (>= pedalOnset)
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

    // One row per grace note and `<when>`, as for a score note. A group the conversion could
    // not tie to a score note is no ornament anyone could write, so it brings no rows.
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

    // A principal its last grace note is tied into has no `<when>` of its own: the roll struck it
    // as that grace note, early, and held it, so the `<when>` names the grace note and the loop
    // above passed the principal by. It stays out of the notes, where a fitter would read it as
    // struck on its date, but not out of the score, where the figure written on it has to find
    // it. See `Alignment.tiedPrincipals`.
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
