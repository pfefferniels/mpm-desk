/**
 * What the MPM as it stands does not yet explain.
 *
 * A transformer asks for the residual with its own dimension held out
 * (`deriveResidual(msm, mpm, { without: ['articulation'] })`) and gets what everything else
 * leaves unexplained.
 */
// [knowledge] Ticks come from replaying the tempo walk (`tickTimes.ts`), never from a render,
// which has no recorded onsets to anchor to. Velocity comes only from espressivo's render.
import {
  exportMPM,
  getInstructions,
  type InstructionType,
  type Mpm,
  scopesOf,
  withoutMaps,
} from './instructions/index';
import { Alignment, type AlignedNote, type AlignedPedal } from './alignment';
import { computeTickTimes, type TickVertex } from './transformers/tempo/tickTimes';
import { performMsmToData } from 'espressivo';

export interface NoteResidual {
  readonly note: AlignedNote;

  /** The recorded onset on the score grid, in ticks; `undefined` where no `<tempo>` covers it. */
  readonly tickDate: number | undefined;

  /** The recorded duration on the score grid, in ticks. */
  readonly tickDuration: number | undefined;

  /** Recorded velocity minus rendered, in MIDI units. */
  readonly velocity: number | undefined;

  /** What the probed MPM sounds this note at. */
  readonly renderedVelocity: number | undefined;
}

export interface PedalResidual {
  readonly pedal: AlignedPedal;
  readonly tickDate: number | undefined;
  readonly tickDuration: number | undefined;
  /** The line the press drew, on the score grid, where every vertex of it could be placed. */
  readonly tickTravel: readonly TickVertex[] | undefined;
}

export interface Residual {
  of(note: AlignedNote): NoteResidual | undefined;
  ofPedal(pedal: AlignedPedal): PedalResidual | undefined;
  readonly notes: readonly NoteResidual[];
  readonly pedals: readonly PedalResidual[];
}

interface DeriveResidualOptions {
  /**
   * Instruction types to take out of the MPM before measuring, normally the dimension the caller is
   * about to fit. `ornament` is taken out whatever the caller says.
   */
  readonly without?: readonly InstructionType[];
}

/** A fixed seed for imprecision distributions that carry none, so a residual is repeatable. */
const RESIDUAL_SEED = 0x6d706d;

/**
 * What the last run spent deriving residuals, and how much of it the caches saved. Reset by
 * {@link clearResidualCache}.
 */
export const residualStats = {
  /** Calls to {@link deriveResidual}. */
  asks: 0,
  /** Answered from the probe cache without deriving anything. */
  hits: 0,
  /** Answered the tick half from cache while still rendering the velocity half. */
  tickHits: 0,
  withoutMs: 0,
  exportMs: 0,
  ticksMs: 0,
  renderMs: 0,
};

/** What the tick walk depends on: the tempo and rubato instructions, and nothing else. */
const tickKeyOf = (mpm: Mpm): string =>
  JSON.stringify(
    scopesOf(mpm).map((scope) => [
      getInstructions(mpm, 'tempo', scope),
      getInstructions(mpm, 'rubato', scope),
    ]),
  );

let lastTicks: { key: string; msm: Alignment; ticks: ReturnType<typeof computeTickTimes> } | null =
  null;

/**
 * The last residual derived, and the probe it was derived from. Consecutive calls of one kind
 * hold their own dimension out, so they ask the same question.
 */
let lastProbe: { xml: string; msm: Alignment; residual: Residual } | null = null;

/**
 * Forgets everything cached and zeroes the counters.
 *
 * A process running two chains must clear between them, or the second can answer from the first's
 * document.
 */
export const clearResidualCache = (): void => {
  lastProbe = null;
  lastTicks = null;
  for (const key of Object.keys(residualStats) as (keyof typeof residualStats)[]) {
    residualStats[key] = 0;
  }
};

/** Instruction types held out of every probe, on top of whatever the caller asks for. */
// [knowledge] The chain takes arpeggios out of the recording itself, so an `<ornament>` in the
// probe would read back as an inverted ramp. `expandOrnaments: false` does not cover it: the
// ornaments written here render down espressivo's v2 path, which that flag does not reach.
const ALWAYS_WITHOUT: readonly InstructionType[] = ['ornament'];

/**
 * Refuses a recording that is still several recordings: while the readings stand side by side
 * there is no single recorded value per note to subtract from.
 */
const requireOneReading = (msm: Alignment): void => {
  const unchosen = msm.unchosenNotes();
  if (unchosen === 0) return;
  throw new Error(
    `${String(unchosen)} notes are on more than one reading, so there is no residual to derive: ` +
      "one take's recording would be measured against another take's rendering. Choose a base " +
      'text first.',
  );
};

export const deriveResidual = (
  msm: Alignment,
  mpm: Mpm,
  options: DeriveResidualOptions = {},
): Residual => {
  requireOneReading(msm);

  const _t0 = Date.now();
  const probe = withoutMaps(mpm, [...ALWAYS_WITHOUT, ...(options.without ?? [])]);
  residualStats.withoutMs += Date.now() - _t0;
  residualStats.asks++;

  // [knowledge] Identity on the alignment, not equality: `MakeChoice` and `Modify` write through
  // it, so a different alignment object is a different question.
  const _t1 = Date.now();
  const probeXml = exportMPM(probe);
  residualStats.exportMs += Date.now() - _t1;
  if (lastProbe && lastProbe.msm === msm && lastProbe.xml === probeXml) { residualStats.hits++; return lastProbe.residual; }

  const _t2 = Date.now();
  const tickKey = tickKeyOf(probe);
  let ticks;
  if (lastTicks && lastTicks.msm === msm && lastTicks.key === tickKey) {
    ticks = lastTicks.ticks;
    residualStats.tickHits++;
  } else {
    ticks = computeTickTimes(msm, probe);
    lastTicks = { key: tickKey, msm, ticks };
  }
  residualStats.ticksMs += Date.now() - _t2;
  const _t3 = Date.now();
  const rendered = renderedVelocities(msm, probeXml);
  residualStats.renderMs += Date.now() - _t3;

  const notes: NoteResidual[] = msm.allNotes.map((note) => {
    const placed = ticks.notes.get(note['xml:id']);
    const renderedVelocity = rendered?.get(note['xml:id']);
    return {
      note,
      tickDate: placed?.tickDate,
      tickDuration: placed?.tickDuration,
      velocity: renderedVelocity === undefined ? undefined : note.velocity - renderedVelocity,
      renderedVelocity,
    };
  });

  const pedals: PedalResidual[] = msm.pedals.map((pedal) => {
    const placed = ticks.pedals.get(pedal['xml:id']);
    return {
      pedal,
      tickDate: placed?.tickDate,
      tickDuration: placed?.tickDuration,
      tickTravel: placed?.tickTravel,
    };
  });

  const byNote = new Map(notes.map((entry) => [entry.note['xml:id'], entry]));
  const byPedal = new Map(pedals.map((entry) => [entry.pedal['xml:id'], entry]));

  const residual: Residual = {
    of: (note) => byNote.get(note['xml:id']),
    ofPedal: (pedal) => byPedal.get(pedal['xml:id']),
    notes,
    pedals,
  };

  lastProbe = { xml: probeXml, msm, residual };
  return residual;
};

/** What the probed MPM renders each note at, by `xml:id`. */
const renderedVelocities = (
  msm: Alignment,
  mpmXml: string,
): Map<string, number> | undefined => {
  const score = msm.serializeScore();
  if (!score) return undefined;

  const data = performMsmToData(
    { msm: score, mpm: mpmXml },
    // No ornament expansion: a generated note has no recorded counterpart. `ALWAYS_WITHOUT` has
    // removed this package's ornaments already; this covers any other.
    { expandOrnaments: false, seed: RESIDUAL_SEED },
  );

  const velocities = new Map<string, number>();
  for (const part of data.parts) {
    for (const note of part.notes) {
      if (note.id !== null) velocities.set(note.id, note.velocity);
    }
  }
  return velocities;
};
