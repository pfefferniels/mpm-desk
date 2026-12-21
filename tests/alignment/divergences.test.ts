// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import {
  divergencesOf,
  type AddedDivergence,
  type MissingDivergence,
  type ReplacedDivergence,
} from '../../src/alignment/divergences'
import { isOmittedPassage } from '../../src/alignment/readings'
import type { OrnamentSign } from '../../src/mei/ornamentSigns'
import type { NoteSpan } from '../../src/performance/midiSpans'
import type { ScoreNote } from '../../src/score/scoreNotes'

const scoreNote = (note: string, onset: number, pitch: number): ScoreNote => ({
  note,
  onset,
  duration: 1,
  pitch,
})

const span = (id: string, onsetMs: number, pitch: number): NoteSpan => ({
  type: 'note',
  id,
  onset: onsetMs,
  offset: onsetMs + 100,
  onsetMs,
  offsetMs: onsetMs + 100,
  pitch,
  velocity: 64,
  channel: 0,
})

const trill: OrnamentSign = { name: 'trill', id: 'tr1', form: null }

/**
 * What the head said about one played note: an id when it is sure, or the numbers. A left-out
 * `confidence` is what the other two come to.
 */
type Said =
  | string
  | [scoreId: string, gate: number, share: number, confidence?: number]

/** Two written notes, both played, plus whatever extra or unplayed notes a case needs. */
const build = (opts: {
  scoreNotes?: ScoreNote[]
  spans?: NoteSpan[]
  matches?: { scoreId: string; performanceId: string }[]
  insertions?: string[]
  ornamentOf?: Record<string, Said>
  deletions?: string[]
  signs?: [string, OrnamentSign[]][]
  hasRepeats?: boolean
}) => {
  const scoreNotes = opts.scoreNotes ?? [scoreNote('n1', 0, 60), scoreNote('n2', 4, 67)]
  const spans = opts.spans ?? [span('p1', 0, 60), span('p2', 2000, 67)]
  const matches = opts.matches ?? [
    { scoreId: 'n1', performanceId: 'p1' },
    { scoreId: 'n2', performanceId: 'p2' },
  ]

  return divergencesOf(
    {
      matches: matches.map((m) => ({ ...m, confidence: 0.9 })),
      deletions: (opts.deletions ?? []).map((scoreId) => ({ scoreId, confidence: 0.5 })),
      insertions: (opts.insertions ?? []).map((performanceId) => ({
        performanceId,
        confidence: 0.5,
        ...(() => {
          const said = opts.ornamentOf?.[performanceId]
          if (!said) return {}
          const [scoreId, gate, share, confidence] =
            typeof said === 'string' ? [said, 0.9, 0.95, undefined] : said
          return {
            ornamentOf: { scoreId, confidence: confidence ?? gate * share, share, gate },
          }
        })(),
      })),
      scoreNotes,
      spans,
      signs: new Map(opts.signs ?? []),
    },
    { hasRepeats: opts.hasRepeats }
  )
}

const addedOnes = (all: ReturnType<typeof build>) =>
  all.filter((d): d is AddedDivergence => d.kind === 'added')
const missingOnes = (all: ReturnType<typeof build>) =>
  all.filter((d): d is MissingDivergence => d.kind === 'missing')

describe('played notes with no note in the score', () => {
  it('reads a run against a note the score puts a trill on as that trill, performed', () => {
    const extra = [span('x1', 100, 62), span('x2', 200, 60), span('x3', 300, 62)]
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), ...extra],
      insertions: ['x1', 'x2', 'x3'],
      signs: [['n1', [trill]]],
    })

    const added = addedOnes(all)
    expect(added).toHaveLength(1)
    expect(added[0].reading).toBe('written-ornament')
    expect(added[0].anchorId).toBe('n1')
    expect(added[0].perfIds).toEqual(['x1', 'x2', 'x3'])
    expect(added[0].because).toContain('trill')
  })

  it('reads the same run as ornamentation where the score writes no sign', () => {
    const extra = [span('x1', 100, 62), span('x2', 200, 60), span('x3', 300, 62)]
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), ...extra],
      insertions: ['x1', 'x2', 'x3'],
    })

    const added = addedOnes(all)
    expect(added).toHaveLength(1)
    expect(added[0].reading).toBe('ornamentation')
    expect(added[0].anchorId).toBe('n1')
  })

  it('keeps one figure together and starts a new one after a silence', () => {
    const extra = [
      span('x1', 100, 62),
      span('x2', 200, 60),
      span('x3', 300, 62),
      // a full second later, and so not part of the same gesture
      span('x4', 1300, 61),
    ]
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), ...extra],
      insertions: ['x1', 'x2', 'x3', 'x4'],
    })

    const added = addedOnes(all)
    expect(added).toHaveLength(2)
    expect(added[0].perfIds).toEqual(['x1', 'x2', 'x3'])
    expect(added[1].perfIds).toEqual(['x4'])
  })

  it('reads a note struck with a written one an octave away as a doubled octave', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 10, 48)],
      insertions: ['x1'],
    })

    const added = addedOnes(all)
    expect(added[0].reading).toBe('added-octave')
    expect(added[0].because).toContain('below')
  })

  it('reads another tone struck with a written note as a fuller chord', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 10, 64)],
      insertions: ['x1'],
    })

    expect(addedOnes(all)[0].reading).toBe('fuller-chord')
  })

  it('reads a lone note between written ones as an added note', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 55)],
      insertions: ['x1'],
    })

    expect(addedOnes(all)[0].reading).toBe('added-note')
  })

  it('does not call a note played before the music starts an addition to it', () => {
    const all = build({
      spans: [span('p1', 1000, 60), span('p2', 3000, 67), span('x1', 10, 30)],
      insertions: ['x1'],
      matches: [
        { scoreId: 'n1', performanceId: 'p1' },
        { scoreId: 'n2', performanceId: 'p2' },
      ],
    })

    expect(addedOnes(all)[0].reading).toBe('outside')
  })

  it('blames the engraving, not the performer, where the repeats are not written out', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 55)],
      insertions: ['x1'],
      hasRepeats: true,
    })

    expect(addedOnes(all)[0].reading).toBe('repeat-pass')
  })
})

describe('written notes the recording never played', () => {
  it('reads a note whose moment was otherwise played as a thinned chord', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('n1b', 0, 64), scoreNote('n2', 4, 67)],
      deletions: ['n1b'],
    })

    const missing = missingOnes(all)
    expect(missing).toHaveLength(1)
    expect(missing[0].reading).toBe('thinned-chord')
    expect(missing[0].scoreIds).toEqual(['n1b'])
  })

  it('gathers a stretch the recording passes over into one omitted passage', () => {
    const all = build({
      scoreNotes: [
        scoreNote('n1', 0, 60),
        scoreNote('a', 1, 62),
        scoreNote('b', 2, 64),
        scoreNote('c', 3, 65),
        scoreNote('n2', 4, 67),
      ],
      deletions: ['a', 'b', 'c'],
    })

    const missing = missingOnes(all)
    expect(missing).toHaveLength(1)
    expect(missing[0].reading).toBe('omitted-passage')
    expect(missing[0].scoreIds).toEqual(['a', 'b', 'c'])
  })

  it('reads a single unplayed note on its own as an omitted note', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 62), scoreNote('n2', 4, 67)],
      deletions: ['a'],
    })

    expect(missingOnes(all)[0].reading).toBe('omitted-note')
  })

  it('does not call a note beyond the recording’s reach one the performer left out', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('n2', 4, 67), scoreNote('late', 99, 72)],
      deletions: ['late'],
    })

    expect(missingOnes(all)[0].reading).toBe('outside')
  })
})

/** Only a stretch the performer went straight past is bracketed. */
describe('the omissions worth bracketing', () => {
  const passage = (howMany: number) =>
    build({
      scoreNotes: [
        scoreNote('n1', 0, 60),
        ...Array.from({ length: howMany }, (_, i) => scoreNote(`g${i}`, i + 1, 62 + i)),
        scoreNote('n2', howMany + 1, 67),
      ],
      deletions: Array.from({ length: howMany }, (_, i) => `g${i}`),
    })

  it('brackets a run of three notes the recording goes past', () => {
    expect(passage(3).filter(isOmittedPassage)).toHaveLength(1)
  })

  it('leaves two notes to stand as noteheads of their own', () => {
    const all = passage(2)

    expect(missingOnes(all)[0].reading).toBe('omitted-passage')
    expect(all.filter(isOmittedPassage)).toHaveLength(0)
  })

  it('never brackets a thinned chord, however many notes it loses', () => {
    const all = build({
      scoreNotes: [
        scoreNote('n1', 0, 60),
        scoreNote('a', 0, 64),
        scoreNote('b', 0, 67),
        scoreNote('c', 0, 72),
        scoreNote('n2', 4, 67),
      ],
      deletions: ['a', 'b', 'c'],
    })

    expect(missingOnes(all)[0].reading).toBe('thinned-chord')
    expect(all.filter(isOmittedPassage)).toHaveLength(0)
  })

  it('never brackets what lies beyond where the recording reaches', () => {
    const all = build({
      scoreNotes: [
        scoreNote('n1', 0, 60),
        scoreNote('n2', 4, 67),
        ...Array.from({ length: 4 }, (_, i) => scoreNote(`t${i}`, 99 + i, 72)),
      ],
      deletions: ['t0', 't1', 't2', 't3'],
    })

    expect(missingOnes(all)[0].reading).toBe('outside')
    expect(all.filter(isOmittedPassage)).toHaveLength(0)
  })
})

const replacedOnes = (all: ReturnType<typeof build>) =>
  all.filter((d): d is ReplacedDivergence => d.kind === 'replaced')

/** Metronome default: n1 (onset 0) played at 0 ms, n2 (onset 4) at 2000 ms. */
describe('a written note and the played note that stood in for it', () => {
  it('pairs a deletion and an insertion at the same moment into one substitution', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1010, 65)],
      deletions: ['a'],
      insertions: ['x1'],
    })

    expect(addedOnes(all)).toHaveLength(0)
    expect(missingOnes(all)).toHaveLength(0)

    const replaced = replacedOnes(all)
    expect(replaced).toHaveLength(1)
    expect(replaced[0].scoreId).toBe('a')
    expect(replaced[0].perfId).toBe('x1')
    expect(replaced[0].pitches).toEqual([64, 65])
    expect(replaced[0].reading).toBe('neighbour-slip')
  })

  it('reads the written note struck an octave off as the note itself, displaced', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 52)],
      deletions: ['a'],
      insertions: ['x1'],
    })

    const replaced = replacedOnes(all)
    expect(replaced[0].reading).toBe('octave-displaced')
    expect(replaced[0].because).toContain('an octave lower')
  })

  it('reads the very same pitch at the very same moment as a match the aligner missed', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 64)],
      deletions: ['a'],
      insertions: ['x1'],
    })

    const replaced = replacedOnes(all)
    expect(replaced[0].reading).toBe('unmatched-pair')
  })

  it('reads a note far from the written one, at its moment, as a different note', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 71)],
      deletions: ['a'],
      insertions: ['x1'],
    })

    expect(replacedOnes(all)[0].reading).toBe('different-note')
  })

  it('prefers a substitution to a chord thinned and filled out at the same instant', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('n1b', 0, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 5, 65)],
      deletions: ['n1b'],
      insertions: ['x1'],
    })

    expect(replacedOnes(all)).toHaveLength(1)
    expect(missingOnes(all)).toHaveLength(0)
    expect(addedOnes(all)).toHaveLength(0)
  })

  it('leaves a played note too far from the written note’s moment alone', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1400, 65)],
      deletions: ['a'],
      insertions: ['x1'],
    })

    expect(replacedOnes(all)).toHaveLength(0)
    expect(missingOnes(all)).toHaveLength(1)
    expect(addedOnes(all)).toHaveLength(1)
  })

  it('leaves a played note further than an octave from the written one alone', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('a', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 50)],
      deletions: ['a'],
      insertions: ['x1'],
    })

    expect(replacedOnes(all)).toHaveLength(0)
    expect(missingOnes(all)).toHaveLength(1)
  })

  it('does not read a passage played differently as a run of single substitutions', () => {
    const all = build({
      scoreNotes: [
        scoreNote('n1', 0, 60),
        scoreNote('a', 1, 62),
        scoreNote('b', 2, 64),
        scoreNote('n2', 4, 67),
      ],
      spans: [
        span('p1', 0, 60),
        span('p2', 2000, 67),
        span('x1', 500, 63),
        span('x2', 1000, 65),
      ],
      deletions: ['a', 'b'],
      insertions: ['x1', 'x2'],
    })

    expect(replacedOnes(all)).toHaveLength(0)
    expect(missingOnes(all)).toHaveLength(1)
    expect(addedOnes(all)).toHaveLength(2)
  })

  it('gives one played note to one written note, and takes the nearer reading first', () => {
    const all = build({
      // Both could claim the played note; only one thins an otherwise played chord
      scoreNotes: [
        scoreNote('n1', 0, 60),
        scoreNote('chordTone', 0, 64),
        scoreNote('a', 0.2, 65),
        scoreNote('n2', 4, 67),
      ],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 90, 65)],
      deletions: ['chordTone', 'a'],
      insertions: ['x1'],
    })

    const replaced = replacedOnes(all)
    expect(replaced).toHaveLength(1)
    expect(replaced[0].scoreId).toBe('a')
    expect(missingOnes(all).flatMap((d) => d.scoreIds)).toEqual(['chordTone'])
  })

  it('will not pair beyond where the matched notes reach', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('n2', 4, 67), scoreNote('late', 6, 72)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 3000, 71)],
      deletions: ['late'],
      insertions: ['x1'],
    })

    expect(replacedOnes(all)).toHaveLength(0)
  })
})

describe('what the model says a played note ornaments', () => {
  it('anchors a figure to the written note the model names, not the one before it', () => {
    // Played after n2 was struck, so the timing would hang it on n2
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 2100, 68)],
      insertions: ['x1'],
      ornamentOf: { x1: 'n1' },
    })

    const added = addedOnes(all)
    expect(added[0].anchorId).toBe('n1')
    expect(added[0].anchorFrom).toBe('model')
    // Reported for the anchor, so it is both halves: a .9 gate over a .95 share
    expect(added[0].anchorConfidence).toBeCloseTo(0.855, 5)
  })

  it('falls back on the timing where the model declined to say', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 2100, 68)],
      insertions: ['x1'],
    })

    expect(addedOnes(all)[0].anchorId).toBe('n2')
    expect(addedOnes(all)[0].anchorFrom).toBe('timing')
  })

  it('holds a broad figure together across a silence the gap rule would cut', () => {
    // 400 ms apart, well past gapMs, but all on the same written note
    const all = build({
      spans: [
        span('p1', 0, 60),
        span('p2', 2000, 67),
        span('x1', 1000, 62),
        span('x2', 1400, 64),
        span('x3', 1800, 62),
      ],
      insertions: ['x1', 'x2', 'x3'],
      ornamentOf: { x1: 'n1', x2: 'n1', x3: 'n1' },
    })

    const added = addedOnes(all)
    expect(added).toHaveLength(1)
    expect(added[0].perfIds).toEqual(['x1', 'x2', 'x3'])
  })

  it('keeps two figures apart when the model puts them on different notes', () => {
    const all = build({
      spans: [
        span('p1', 0, 60),
        span('p2', 2000, 67),
        span('x1', 1000, 62),
        span('x2', 1050, 64),
      ],
      insertions: ['x1', 'x2'],
      ornamentOf: { x1: 'n1', x2: 'n2' },
    })

    const added = addedOnes(all)
    expect(added).toHaveLength(2)
    expect(added.map((d) => d.anchorId)).toEqual(['n1', 'n2'])
  })

  it('reads a single attributed note as ornamentation, which counting never would', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1000, 62)],
      insertions: ['x1'],
      ornamentOf: { x1: 'n1' },
    })

    const added = addedOnes(all)
    expect(added[0].reading).toBe('ornamentation')
    // The sentence is about ornamenting THAT note, so it reports both halves
    expect(added[0].because).toContain('86% sure')
  })

  it('still reads a sign the score writes as that sign, and says the model agrees', () => {
    const all = build({
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 100, 62)],
      insertions: ['x1'],
      ornamentOf: { x1: 'n1' },
      signs: [['n1', [trill]]],
    })

    const added = addedOnes(all)
    expect(added[0].reading).toBe('written-ornament')
    expect(added[0].because).toContain('as well')
  })

  it('anchors to a written note the model names even though nothing played it', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('quiet', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1200, 66)],
      insertions: ['x1'],
      deletions: ['quiet'],
      ornamentOf: { x1: 'quiet' },
    })

    const added = addedOnes(all)
    expect(added[0].anchorId).toBe('quiet')
    expect(added[0].anchorFrom).toBe('model')
    // The anchor never sounded, so nothing can be claimed about being struck with it
    expect(added[0].reading).not.toBe('added-octave')
    expect(added[0].reading).not.toBe('fuller-chord')
  })

  it('does not pair a note the model has already accounted for into a substitution', () => {
    // The shape the substitution rule looks for, but the model says it ornaments that note
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('quiet', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1200, 66)],
      insertions: ['x1'],
      deletions: ['quiet'],
      ornamentOf: { x1: 'quiet' },
    })

    expect(replacedOnes(all)).toHaveLength(0)
    expect(addedOnes(all)).toHaveLength(1)
    expect(missingOnes(all)).toHaveLength(1)
  })

  it('does pair it where it is struck when that very note was due, a step away: the note itself', () => {
    // x1 ornaments the unplayed `quiet`, struck 40 ms from where it was due and a semitone off
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('quiet', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1040, 65)],
      insertions: ['x1'],
      deletions: ['quiet'],
      ornamentOf: { x1: 'quiet' },
    })

    expect(replacedOnes(all)).toHaveLength(1)
    expect(replacedOnes(all)[0]).toMatchObject({ scoreId: 'quiet', perfId: 'x1' })
    expect(addedOnes(all)).toHaveLength(0)
    expect(missingOnes(all)).toHaveLength(0)
  })

  it('does not where it is said to ornament another note than the one that went unplayed', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('quiet', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1040, 65)],
      insertions: ['x1'],
      deletions: ['quiet'],
      ornamentOf: { x1: 'n2' },
    })

    expect(replacedOnes(all)).toHaveLength(0)
  })

  it('still pairs one where the model said nothing about the played note', () => {
    const all = build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('quiet', 2, 64), scoreNote('n2', 4, 67)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('x1', 1200, 66)],
      insertions: ['x1'],
      deletions: ['quiet'],
    })

    expect(replacedOnes(all)).toHaveLength(1)
  })
})

describe('how sure the attribution head has to be', () => {
  const unsure = (scoreId: string): [string, number, number] => [scoreId, 0.06, 0.8]

  /** Three written notes, all played, and an extra played at 2100 ms, between n2 and n3. */
  const withExtra = (opts: {
    ornamentOf?: Record<string, Said>
    signs?: [string, OrnamentSign[]][]
  }) =>
    build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('n2', 4, 67), scoreNote('n3', 8, 72)],
      spans: [span('p1', 0, 60), span('p2', 2000, 67), span('p3', 4000, 72), span('x1', 2100, 68)],
      matches: [
        { scoreId: 'n1', performanceId: 'p1' },
        { scoreId: 'n2', performanceId: 'p2' },
        { scoreId: 'n3', performanceId: 'p3' },
      ],
      insertions: ['x1'],
      ...opts,
    })

  it('ignores an answer it is not confident in, and falls back on the timing', () => {
    const all = withExtra({ ornamentOf: { x1: unsure('n1') } })

    expect(addedOnes(all)[0].anchorId).toBe('n2')
    expect(addedOnes(all)[0].anchorFrom).toBe('timing')
  })

  it('takes a clear ranking it is unsure of when the score writes a sign on that note', () => {
    const all = withExtra({
      ornamentOf: { x1: unsure('n1') },
      signs: [['n1', [trill]]],
    })

    const added = addedOnes(all)
    expect(added[0].anchorId).toBe('n1')
    expect(added[0].anchorFrom).toBe('model')
    expect(added[0].anchorCorroborated).toBe(true)
    expect(added[0].reading).toBe('written-ornament')
    expect(added[0].because).toContain('The sign is what settles that')
  })

  it('does not take one whose ranking is muddled, sign or no sign', () => {
    const all = withExtra({
      ornamentOf: { x1: ['n1', 0.06, 0.2] },
      signs: [['n1', [trill]]],
    })

    expect(addedOnes(all)[0].anchorFrom).toBe('timing')
  })

  it('does not let a sign elsewhere in the score vouch for it', () => {
    const all = withExtra({
      ornamentOf: { x1: unsure('n1') },
      signs: [['n3', [trill]]],
    })

    expect(addedOnes(all)[0].anchorFrom).toBe('timing')
  })

  it('marks an answer it was confident in on its own as uncorroborated', () => {
    const all = withExtra({ ornamentOf: { x1: 'n1' } })

    expect(addedOnes(all)[0].anchorFrom).toBe('model')
    expect(addedOnes(all)[0].anchorCorroborated).toBe(false)
  })

  it('takes a note the match head vetoed, the decode having already overruled it', () => {
    const all = withExtra({ ornamentOf: { x1: ['n1', 0.9, 0.95, 0.02] } })

    const added = addedOnes(all)[0]
    expect(added.anchorId).toBe('n1')
    expect(added.anchorFrom).toBe('model')
    expect(added.anchorCorroborated).toBe(false)
  })

  it('drops one whose gate is low however clear the ranking under it is', () => {
    const all = withExtra({ ornamentOf: { x1: ['n1', 0.15, 0.99] } })

    expect(addedOnes(all)[0].anchorFrom).toBe('timing')
  })

  it('drops a confident gate whose ranking cannot choose a note', () => {
    const all = withExtra({ ornamentOf: { x1: ['n1', 0.9, 0.15] } })

    expect(addedOnes(all)[0].anchorFrom).toBe('timing')
  })

  it('reports the very number it accepted the anchor on', () => {
    const all = withExtra({ ornamentOf: { x1: ['n1', 0.9, 0.4] } })

    const added = addedOnes(all)[0]
    expect(added.anchorFrom).toBe('model')
    expect(added.anchorConfidence).toBeCloseTo(0.9 * 0.4, 10)
    expect(added.anchorConfidence!).toBeGreaterThanOrEqual(0.2)
    expect(added.because).toContain('36% sure')
  })

  it('tells the reader how sure it was these are ornaments at all, which is the gate', () => {
    const all = withExtra({
      ornamentOf: { x1: unsure('n1') },
      signs: [['n1', [trill]]],
    })

    expect(addedOnes(all)[0].because).toContain('6% sure they are ornaments at all')
  })

  /** An accepted anchor widens a figure's allowed gap from `gapMs` to `attributedGapMs`. */
  const twoExtras = (ornamentOf?: Record<string, Said>) =>
    build({
      scoreNotes: [scoreNote('n1', 0, 60), scoreNote('n2', 4, 67), scoreNote('n3', 8, 72)],
      spans: [
        span('p1', 0, 60),
        span('p2', 2000, 67),
        span('p3', 4000, 72),
        span('x1', 2100, 68),
        span('x2', 2700, 69),
      ],
      matches: [
        { scoreId: 'n1', performanceId: 'p1' },
        { scoreId: 'n2', performanceId: 'p2' },
        { scoreId: 'n3', performanceId: 'p3' },
      ],
      insertions: ['x1', 'x2'],
      ornamentOf,
    })

  it('joins two accepted notes 600 ms apart into one figure', () => {
    // Both vetoed by the match head
    const added = addedOnes(
      twoExtras({ x1: ['n1', 0.9, 0.95, 0.02], x2: ['n1', 0.9, 0.95, 0.02] })
    )

    expect(added).toHaveLength(1)
    expect(added[0].perfIds).toEqual(['x1', 'x2'])
    expect(added[0].anchorId).toBe('n1')
  })

  it('still splits the same two where the head declined to name a note', () => {
    const added = addedOnes(twoExtras())

    expect(added).toHaveLength(2)
    expect(added.map((d) => d.anchorFrom)).toEqual(['timing', 'timing'])
  })
})

/** Divergence ids, under which a work file's `AlignSource` resolutions are filed. */
describe('what a divergence is called', () => {
  const withExtras = (extras: NoteSpan[], deletions: string[] = []) =>
    build({
      spans: [span('p1', 0, 60), span('p2', 4000, 67), ...extras],
      insertions: extras.map((extra) => extra.id),
      deletions,
      scoreNotes: [
        scoreNote('n1', 0, 60),
        scoreNote('n2', 4, 67),
        scoreNote('n3', 8, 72),
        scoreNote('n4', 12, 74),
      ],
    })

  it('names it after the note it opens on', () => {
    const all = withExtras([span('x9', 3000, 62)], ['n3'])

    // A written note by its `xml:id`; a played one by onset and pitch (see `playedId`)
    expect(addedOnes(all).map((d) => d.id)).toEqual(['added-3000ms-62'])
    expect(missingOnes(all).map((d) => d.id)).toEqual(['missing-n3'])
  })

  it('keeps the name when an unrelated disagreement appears before it', () => {
    const before = withExtras([span('x9', 3000, 62)], ['n3'])
    const after = withExtras([span('x1', 500, 61), span('x9', 3000, 62)], ['n2', 'n3'])

    // One more of each, both sorting before the existing ones
    expect(addedOnes(after)).toHaveLength(2)
    expect(missingOnes(after)).toHaveLength(2)

    const addedFor = (all: ReturnType<typeof build>, perfId: string) =>
      addedOnes(all).find((d) => d.perfIds.includes(perfId))!.id
    const missingFor = (all: ReturnType<typeof build>, scoreId: string) =>
      missingOnes(all).find((d) => d.scoreIds.includes(scoreId))!.id

    expect(addedFor(after, 'x9')).toBe(addedFor(before, 'x9'))
    expect(missingFor(after, 'n3')).toBe(missingFor(before, 'n3'))
  })

  it('gives every disagreement a name of its own', () => {
    const all = withExtras([span('x1', 500, 61), span('x9', 3000, 62)], ['n2', 'n3'])
    const ids = all.map((d) => d.id)

    expect(new Set(ids).size).toBe(ids.length)
  })
})
