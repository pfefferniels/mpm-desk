// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { getNotesFromMEI, type ScoreNote } from '../../src/score/scoreNotes'
import { loadVerovio } from '../../src/verovio/toolkit'

/** Converts each fixture's source with the vendored verovio and compares the note tables. */

const load = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf-8')

/** Every fixture with a MusicXML source; the Humdrum one was made by another build. */
const PAIRS = ['chopin-op38-mm18-22', 'chopin-op38-mm40-46', 'mozart-kv279-mm30-35']

const table = (notes: readonly ScoreNote[]) =>
    notes.map((note) => `${note.note}:${String(note.onset)}:${String(note.duration)}:${String(note.pitch)}`)

describe('the score fixtures can still be re-derived', () => {
    for (const slug of PAIRS) {
        it(`${slug} comes back out of its MusicXML unchanged`, async () => {
            const toolkit = await loadVerovio()
            // [knowledge] Truthy, not `true`: the binding answers 1, despite `@types/verovio`.
            expect(toolkit.loadData(load(`${slug}.musicxml`))).toBeTruthy()
            const rederived = toolkit.getMEI({ pageNo: 0, scoreBased: true })

            const options = { collapseUnisons: false, notatedOnsets: true }
            const committed = await getNotesFromMEI(load(`${slug}.mei`), options)
            const fresh = await getNotesFromMEI(rederived, options)

            expect(table(fresh)).toEqual(table(committed))
        }, 60_000)
    }
})
