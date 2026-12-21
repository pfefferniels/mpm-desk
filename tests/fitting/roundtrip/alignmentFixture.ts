/**
 * The alignment as three documents, and back.
 *
 * `Alignment.serialize()` states the score and the recording together, in MSM's own attributes,
 * so the document half is readable by anything that reads MSM. Two things the alignment holds
 * have no MSM spelling and travel beside it as JSON: `<pedal>` is `date`/`state`/`date.end` in
 * ticks and a recorded pedal has no symbolic date at all, and `source` — which reading of the
 * passage a note came from, what `MakeChoice` selects on — is not an MSM attribute either.
 */
import {
  isMalformed,
  readMsm,
  type Field,
  type MsmDatedRecord,
  type MsmEntryRecord,
  type MsmRecord,
} from 'espressivo';
import { Alignment, type AlignedNote, type AlignedPedal } from '../../../src/fitting/alignment';
import type { DatedTimeSignature } from '../../../src/fitting/timeSignature';
import { at } from '../../support/at';

/** A recorded pedal: onset and release in milliseconds, and no symbolic date. */
interface FixturePedal {
  id: string;
  type: 'sustain' | 'soft';
  date: number;
  end: number;
  source?: string;
}

/**
 * The source of one `<note>`, positionally — the nth entry belongs to the nth `<note>` of the
 * document. A note the alignment holds twice, once per reading, is two `<note>` elements under
 * one `xml:id`, so `id` is a checksum and not a key.
 */
interface FixtureSource {
  id: string;
  source?: string;
}

interface AlignmentFixture {
  msm: string;
  pedals: FixturePedal[];
  sources: FixtureSource[];
}

export const deserializeAlignment = (fixture: AlignmentFixture): Alignment => {
  const read = readMsm(fixture.msm);
  if (!read.ok) throw new Error(`the fixture's MSM does not read: ${JSON.stringify(read.error)}`);
  const { record } = read.value;

  const inScore: { entry: MsmEntryRecord; part: number }[] = [];
  for (const part of record.parts) {
    const number = requiredNumber(part.number, 'number', 'a <part>');
    for (const entry of entriesOf(part.dated, 'note')) inScore.push({ entry, part: number });
  }

  if (inScore.length !== fixture.sources.length) {
    throw new Error(
      `the fixture holds ${String(inScore.length)} notes and ` +
        `${String(fixture.sources.length)} sources`,
    );
  }

  const alignment = new Alignment(
    inScore.map(({ entry, part }, index) =>
      readNote(entry, part, at(fixture.sources, index, 'source')),
    ),
    timeSignaturesOf(record),
  );
  alignment.pedals = fixture.pedals.map((pedal): AlignedPedal => ({
    'xml:id': pedal.id,
    'milliseconds.date': pedal.date,
    'milliseconds.date.end': pedal.end,
    type: pedal.type,
    ...(pedal.source !== undefined && { source: pedal.source }),
  }));
  return alignment;
};

/** The two JSON halves of the triple, checked rather than trusted. */
export const parseAlignmentFixture = (
  msm: string,
  pedals: string,
  sources: string,
): AlignmentFixture => ({
  msm,
  pedals: records(pedals, 'the pedals').map(readFixturePedal),
  sources: records(sources, 'the sources').map(readFixtureSource),
});

const readNote = (entry: MsmEntryRecord, part: number, source: FixtureSource): AlignedNote => {
  const id = entry.xmlId;
  if (id === null) throw new Error('a <note> carries no xml:id');
  if (source.id !== id) {
    throw new Error(`the sources are out of step: <note ${id}> is paired with ${source.id}`);
  }
  const where = `<note ${id}>`;

  return {
    part,
    staff: String(part),
    layer: '1',
    'xml:id': id,
    date: requiredNumber(entry.date, 'date', where),
    duration: requiredNumber(entry.duration, 'duration', where),
    pitchname: required(entry.pitchname, 'pitchname', where),
    // Text in MSM's own table, and a number to the alignment.
    octave: requiredNumber(numberOf(entry.octave), 'octave', where),
    accidentals: requiredNumber(numberOf(entry.accidentals), 'accidentals', where),
    'midi.pitch': requiredNumber(entry.midiPitch, 'midi.pitch', where),
    'milliseconds.date': requiredNumber(entry.millisecondsDate, 'milliseconds.date', where),
    'milliseconds.date.end': requiredNumber(entry.millisecondsDateEnd, 'milliseconds.date.end', where),
    velocity: requiredNumber(entry.velocity, 'velocity', where),
    ...(source.source !== undefined && { source: source.source }),
  };
};

/** Every entry named `localName` in the maps of a `<dated>`, in document order. */
const entriesOf = (dated: MsmDatedRecord | null, localName: string): MsmEntryRecord[] =>
  (dated?.maps ?? []).flatMap((map) => map.entries.filter((entry) => entry.localName === localName));

/** A text field read as a number; null where it holds none. */
const numberOf = (text: string | null): number | null => {
  if (text === null) return null;
  const value = Number(text);
  return text.trim() === '' || Number.isNaN(value) ? null : value;
};

const required = <T>(value: T | null, what: string, where: string): T => {
  if (value === null) throw new Error(`${where} carries no ${what}`);
  return value;
};

const requiredNumber = (value: Field<number>, what: string, where: string): number => {
  if (isMalformed(value)) throw new Error(`${where} has a @${what} that is not a number`);
  return required(value, what, where);
};

const timeSignaturesOf = (record: MsmRecord): DatedTimeSignature[] =>
  [record.global?.dated ?? null, ...record.parts.map((part) => part.dated)]
    .flatMap((dated) => entriesOf(dated, 'timeSignature'))
    .map((entry) => {
      const where = 'a <timeSignature>';
      return {
        date: requiredNumber(entry.date, 'date', where),
        numerator: requiredNumber(entry.numerator, 'numerator', where),
        denominator: requiredNumber(entry.denominator, 'denominator', where),
      };
    });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const records = (json: string, where: string): Record<string, unknown>[] => {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error(`${where} of the fixture are not an array`);
  return parsed.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) throw new Error(`${where}[${String(index)}] is not an object`);
    return entry;
  });
};

const readFixturePedal = (entry: Record<string, unknown>, index: number): FixturePedal => {
  const where = `pedal ${String(index)}`;
  const type = stringAt(entry, 'type', where);
  if (type !== 'sustain' && type !== 'soft') throw new Error(`${where}: type is "${type}"`);

  return {
    id: stringAt(entry, 'id', where),
    type,
    date: numberAt(entry, 'date', where),
    end: numberAt(entry, 'end', where),
    ...(entry['source'] !== undefined && { source: stringAt(entry, 'source', where) }),
  };
};

const readFixtureSource = (entry: Record<string, unknown>, index: number): FixtureSource => {
  const where = `source ${String(index)}`;
  return {
    id: stringAt(entry, 'id', where),
    ...(entry['source'] !== undefined && { source: stringAt(entry, 'source', where) }),
  };
};

const stringAt = (entry: Record<string, unknown>, key: string, where: string): string => {
  const value = entry[key];
  if (typeof value !== 'string') throw new Error(`${where}: ${key} is not a string`);
  return value;
};

const numberAt = (entry: Record<string, unknown>, key: string, where: string): number => {
  const value = entry[key];
  if (typeof value !== 'number') throw new Error(`${where}: ${key} is not a number`);
  return value;
};
