import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { convertMeiToMsm, performMsmToData } from 'espressivo';
import type { PerformanceData, PerformedNote } from 'espressivo';
import { Alignment } from '../../../src/fitting/alignment';
import { createMpm, exportMPM } from '../../../src/fitting/instructions/index';
import { buildChain, isDocumentCall, isInjectedCall } from '../../../src/fitting/chain';
import { transformerOf, validate } from '../../../src/fitting/transformers/Order';
import { runCall } from '../../../src/fitting/transformers/Transformer';
import { parseWorkFile } from '../../../src/model/Work';
import { at } from '../../support/at';
import { deserializeAlignment, parseAlignmentFixture } from './alignmentFixture';
import { type AspectError, type Errors, EMPTY_MPM, statistics } from './harness';

/**
 * The round trip on a performance no MPM produced: the chain a person wrote for this passage,
 * rebuilt by `buildChain`, fitted to a Welte roll and rendered back against it.
 */

const fixture = (name: string) =>
  readFileSync(join(__dirname, '..', 'fixtures', 'roundtrip', name), 'utf-8');

/** The frozen alignment (the fixtures' README says where it was cut from). */
const fromFixture = (): Alignment =>
  deserializeAlignment(
    parseAlignmentFixture(
      fixture('alignment.msm'),
      fixture('alignment.pedals.json'),
      fixture('alignment.sources.json'),
    ),
  );

export interface AlignedRun {
  /** The MEI as MSM, which the render performs. */
  scoreMsm: string;
  /** The chain's MPM. */
  mpmXml: string;
  /** The recording the chain was asked to reproduce, shifted to start at zero. */
  observed: Alignment;
  rendered: PerformanceData;
  errors: Errors;
  /** How far the recording departs from the bare score under an empty MPM. */
  exercised: Errors;
  /** How much of the recording the chain's MPM actually accounts for, per aspect. */
  explained: { onset: number; duration: number; velocity: number };
  /**
   * How many of the chain file's own calls there are and how many ran, leaving out the calls
   * `buildChain` injects and drops.
   */
  calls: { declared: number; ran: number };
}

/** Builds a saved chain and runs it as the desk does; throws on a transformer this build lacks. */
const runChain = (alignment: Alignment, json: string) => {
  const { calls, unknown } = buildChain(parseWorkFile(json).provenance);
  if (unknown.length)
    throw new Error(`chain names transformers this build has no: ${unknown.map((c) => c.name).join(', ')}`);

  const problems = validate(calls);
  if (problems.length) throw new Error(problems.map((p) => p.message).join('\n'));

  const mpm = createMpm();
  for (const call of calls) runCall(transformerOf(call), call, alignment, mpm);
  return { calls, mpmXml: exportMPM(mpm) };
};

export const runAligned = (): AlignedRun => {
  const info = fixture('chain.json');

  const movements = convertMeiToMsm(fixture('traeumerei.mei'));
  if (!movements.length) throw new Error('MEI holds no convertible movement');
  const scoreMsm = at(movements, 0, 'movement').msm;

  // Its own alignment: the recording has to survive the run unedited to be a target
  const { mpmXml, calls } = runChain(fromFixture(), info);

  const rendered = performMsmToData({ msm: scoreMsm, mpm: mpmXml });
  const bare = performMsmToData({ msm: scoreMsm, mpm: EMPTY_MPM });
  const observed = recording(info);

  const errors = compareToRecording(observed, rendered);
  const exercised = compareToRecording(observed, bare);

  return {
    scoreMsm,
    mpmXml,
    observed,
    rendered,
    errors,
    exercised,
    explained: {
      onset: explained(exercised.onset, errors.onset),
      duration: explained(exercised.duration, errors.duration),
      velocity: explained(exercised.velocity, errors.velocity),
    },
    calls: {
      declared: declaredCalls(info),
      ran: calls.filter(({ name }) => !isInjectedCall(name)).length,
    },
  };
};

/**
 * The recording as the chain was asked to reproduce it: the fixture with `MakeChoice`,
 * `CorrectPedal` and `Modify` applied. Read afresh, so that a transformer writing into the
 * observations is not measured against its own writing.
 */
const recording = (info: string): Alignment => {
  const observed = fromFixture();
  const { calls } = buildChain(parseWorkFile(info).provenance);
  const scratch = createMpm();

  for (const call of calls) {
    if (['MakeChoice', 'CorrectPedal', 'Modify'].includes(call.name)) {
      runCall(transformerOf(call), call, observed, scratch);
    }
  }

  // The render starts the piece at zero; the roll starts it 28 seconds in.
  observed.shiftToFirstOnset();
  return observed;
};

/** The calls the file makes that the run takes from it (see {@link AlignedRun.calls}). */
const declaredCalls = (info: string): number => {
  const parsed = JSON.parse(info) as { provenance: { name: string }[] };
  return parsed.provenance.filter(
    (call) => !isInjectedCall(call.name) && !isDocumentCall(call.name),
  ).length;
};

/** The share of the recording's departure from the bare score that the MPM accounts for. */
const explained = (exercised: AspectError, remaining: AspectError) =>
  exercised.mean === 0 ? 0 : 1 - remaining.mean / exercised.mean;

/**
 * The recording against a render of it, note by note, matched on `xml:id`. Score notes the
 * recording lacks are left out; a recorded note the render lacks is `missing`.
 */
const compareToRecording = (observed: Alignment, rendered: PerformanceData): Errors => {
  const byId = new Map<string, PerformedNote>();
  for (const part of rendered.parts) {
    for (const note of part.notes) if (note.id) byId.set(note.id, note);
  }

  const onsets: number[] = [];
  const durations: number[] = [];
  const velocities: number[] = [];
  let missing = 0;

  for (const note of observed.allNotes) {
    const performed = byId.get(note['xml:id']);
    if (!performed) {
      missing++;
      continue;
    }
    onsets.push(Math.abs(performed.milliseconds.date - note['milliseconds.date']));
    durations.push(
      Math.abs(
        performed.milliseconds.end -
          performed.milliseconds.date -
          (note['milliseconds.date.end'] - note['milliseconds.date']),
      ),
    );
    velocities.push(Math.abs(performed.velocity - note.velocity));
  }

  return {
    onset: statistics(onsets),
    duration: statistics(durations),
    velocity: statistics(velocities),
    matched: onsets.length,
    missing,
  };
};
