import { describe, expect, test } from 'vitest';
import { renderExpressiveMidi } from 'espressivo';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';

const note = (id: string, part: number, date: number): AlignedNote =>
  ({
    'xml:id': id,
    part,
    date,
    duration: 720,
    pitchname: 'g',
    accidentals: 0,
    octave: 4,
    'midi.pitch': 67,
  }) as AlignedNote;

/** Each `<part>`'s `@number`, in document order. */
const partNumbers = (xml: string) =>
  [...xml.matchAll(/<part [^>]*number="(\d+)"/g)].map((m) => m[1]);

/** Every note that survived serialization, in document order. */
const noteIds = (xml: string) => [...xml.matchAll(/<note [^>]*xml:id="(n\d+)"/g)].map((m) => m[1]);

describe('Alignment.serialize', () => {
  test('writes one part per part the notes use, not two', () => {
    const msm = new Alignment([
      note('n1', 1, 0),
      note('n2', 2, 0),
      note('n3', 3, 0),
      note('n4', 4, 0),
    ]);

    const xml = msm.serialize()!;

    expect(partNumbers(xml)).toEqual(['1', '2', '3', '4']);
    expect(noteIds(xml)).toEqual(['n1', 'n2', 'n3', 'n4']);
  });

  test('a single-part score writes one part, not an empty second one', () => {
    const xml = new Alignment([note('n1', 1, 0), note('n2', 1, 720)]).serialize()!;

    expect(partNumbers(xml)).toEqual(['1']);
    expect(noteIds(xml)).toEqual(['n1', 'n2']);
  });

  test('a gap in the part numbering keeps each part at its own number', () => {
    const xml = new Alignment([note('n1', 1, 0), note('n3', 3, 0)]).serialize()!;

    expect(partNumbers(xml)).toEqual(['1', '3']);
    expect(noteIds(xml)).toEqual(['n1', 'n3']);
  });
});

describe('Alignment.serialize performance data', () => {
  const performed = (): AlignedNote => ({
    ...note('n1', 1, 0),
    'milliseconds.date': 500,
    'milliseconds.date.end': 750,
    velocity: 88,
  });

  test("carries the recording under MSM's own names", () => {
    const xml = new Alignment([performed()]).serialize()!;

    expect(xml).toContain('milliseconds.date="500"');
    expect(xml).toContain('milliseconds.date.end="750"');
    expect(xml).toContain('velocity="88"');
  });

  test('serializeScore states the score alone', () => {
    const xml = new Alignment([performed()]).serializeScore()!;

    expect(xml).toContain('midi.pitch="67"');
    expect(xml).not.toContain('milliseconds.date');
    expect(xml).not.toContain('velocity');
  });

  // A principal a grace note is tied into has no row, but its figure is rendered in its place
  test('the score holds the tied principals, with nothing of the recording on them', () => {
    const msm = new Alignment([performed()]);
    msm.tiedPrincipals = [{ ...note('n2', 2, 720), staff: '2', layer: '1' }];

    expect(noteIds(msm.serializeScore()!)).toEqual(['n1', 'n2']);
    expect(partNumbers(msm.serializeScore()!)).toEqual(['1', '2']);

    const performedXml = msm.serialize()!;
    expect(noteIds(performedXml)).toEqual(['n1', 'n2']);
    expect(performedXml.match(/velocity=/g)).toHaveLength(1);
  });
});

describe('Alignment.serialize pedals', () => {
  /** MSM's `<pedal>` needs a symbolic date an aligned pedal does not have. */
  test('leaves the pedals out, because MSM has no way to say what they are', () => {
    const msm = new Alignment([note('n1', 1, 0)]);
    msm.pedals = [
      {
        'xml:id': 'p1',
        type: 'sustain',
        'milliseconds.date': 0,
        'milliseconds.date.end': 1000,
      },
    ];

    const xml = msm.serialize()!;

    expect(xml).not.toContain('pedalMap');
    expect(xml).not.toContain('"p1"');
    expect(msm.pedals).toHaveLength(1);
  });
});

describe('part names', () => {
  const named = (names?: Map<number, string>) =>
    new Alignment([note('n1', 1, 0), note('n2', 2, 0)]).serializeScore(names)!;

  /** Each `<part>`'s `@name`, in document order. */
  const partNames = (xml: string) =>
    [...xml.matchAll(/<part name="([^"]*)"/g)].map((m) => m[1]);

  test('a part nobody names keeps the string this has always written', () => {
    expect(partNames(named())).toEqual(['part0', 'part1']);
  });

  test('a named part takes its name, and an unnamed one beside it does not', () => {
    expect(partNames(named(new Map([[1, 'melody']])))).toEqual(['melody', 'part1']);
  });

  test('every part carries an explicit program change', () => {
    // Without a `<programChangeMap>`, espressivo guesses a program from the part's `@name`
    expect([...named(new Map([[1, 'melody']])).matchAll(/<programChange [^>]*value="0"/g)])
      .toHaveLength(2);
  });

  test('renders a named part as a piano, not as whatever its name sounds like', () => {
    // Performed, because espressivo will not render a bare score; both share `Alignment.build`
    const performed = (id: string, part: number): AlignedNote => ({
      ...note(id, part, 0),
      velocity: 64,
      'milliseconds.date': 0,
      'milliseconds.date.end': 500,
    });
    const msm = new Alignment([performed('n1', 1), performed('n2', 2)]).serialize(
      new Map([
        [1, 'melody'],
        [2, 'accompaniment'],
      ]),
    )!;

    const midi = renderExpressiveMidi({ msm });

    // Every program change in the file, by its program number. `0xC0` is the status nibble.
    const programs: number[] = [];
    for (let i = 0; i < midi.length - 1; i++) {
      if ((midi[i]! & 0xf0) === 0xc0) programs.push(midi[i + 1]!);
    }

    expect(programs.length).toBeGreaterThan(0);
    expect(new Set(programs)).toEqual(new Set([0]));
  });
});
