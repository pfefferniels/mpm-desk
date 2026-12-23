import {
  FrameDomain,
  type Mpm,
  NoteOffShift,
  getInstructions,
  insertInstruction,
  ornamentFitOf,
  setOrnamentFit,
} from '../../instructions/index';
import type { Scope } from '../../instructions/index';
import type { AlignedGrace, AlignedNote, Alignment } from '../../alignment';
import { determineIntensity } from './intensity';
import { sequenceOf } from './noteOrder';

/** The `<ornament>` id a group's figure is written under, unique in the document. */
const ornamentIdFor = (group: string, mpm: Mpm): string => {
  const taken = new Set(getInstructions(mpm, 'ornament').map((instruction) => instruction.id));
  let candidate = `grace_${group}`;
  for (let n = 1; taken.has(candidate); n++) candidate = `grace_${group}_${String(n)}`;
  return candidate;
};

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * The velocity a chord's roll adds to one of its notes, as espressivo ramps a v2 gradient along
 * `@note.order`; 0 where the date has no roll or the roll does not visit the note.
 */
const rollOffsetOf = (
  mpm: Mpm,
  scope: Scope,
  note: AlignedNote,
  atDate: readonly AlignedNote[],
): number => {
  const roll = getInstructions(mpm, 'ornament', scope).find(
    (ornament) => ornament.date === note.date && ornament.noteid === undefined,
  );
  if (roll === undefined) return 0;
  const { transitionFrom, transitionTo } = ornamentFitOf(mpm, roll);
  if (transitionFrom === undefined || transitionTo === undefined) return 0;

  const sequence = sequenceOf(roll.noteOrder, atDate);
  const at = sequence.findIndex((other) => other['xml:id'] === note['xml:id']);
  if (at === -1) return 0;

  const scale = roll.scale ?? 0;
  return sequence.length > 1
    ? ((scale * (transitionTo - transitionFrom)) / (sequence.length - 1)) * at +
        transitionFrom * scale
    : transitionTo * scale;
};

/** The `@scale` and the two ends of a figure's `<dynamicsGradient>`. */
interface FigureGradient {
  scale: number;
  from: number;
  to: number;
}

/**
 * The gradient that takes a figure from the loudness it inherits to the loudness it was played
 * at, or nothing where it was played as loud as it inherits.
 *
 * @param offsets how much louder each slot was played than it inherits, the principal last. The
 * louder of the first and last lands on -1 or 1, so that `@scale` is that velocity difference.
 */
const figureGradientOf = (offsets: readonly number[]): FigureGradient | undefined => {
  const first = offsets[0];
  const last = offsets[offsets.length - 1];
  if (first === undefined || last === undefined) return undefined;
  const scale = Math.max(Math.abs(first), Math.abs(last));
  if (scale === 0) return undefined;
  return { scale, from: first / scale, to: last / scale };
};

/**
 * Which grace notes a spread of {@link scope} is about: those of one group, or of every group the
 * recording timed there.
 *
 * @param group one group, by the `xml:id` of its `graceGrp` (or grace chord); absent, every one
 */
const gracesOf = (msm: Alignment, scope: Scope, group?: string): AlignedGrace[] =>
  msm.graces.filter(
    (grace) =>
      (scope === 'global' || grace.part - 1 === scope) &&
      (group === undefined || grace.group === group),
  );

/**
 * What a grace figure's spread is measured from: the recorded grace notes of its group, or of
 * every group in its scope, and the principals they lead into.
 */
export const graceEvidence = (msm: Alignment, scope: Scope, group?: string): string[] => {
  const graces = gracesOf(msm, scope, group);
  return [
    ...new Set([
      ...graces.map((grace) => grace['xml:id']),
      ...graces.map((grace) => grace.principal),
    ]),
  ];
};

/**
 * Spreads the score's grace notes as the recording played them: one MPM v3 `<ornament>` per
 * group, its notes the pool, the note it decorates its `@noteid`, the frame measured in
 * milliseconds from the onset the chain gives the principal's date. Unlike a roll, it takes
 * nothing out of the recording.
 *
 * Each figure also gets a `<dynamicsGradient>` from the loudness it inherits from the principal
 * to the loudness it was played at. A group is skipped, with a warning, while its readings are
 * unchosen, when the recording strikes its principal neither directly nor through a tied grace
 * note, or when nothing placed sounds on the principal's date.
 *
 * @param only one group, by the `xml:id` of its `graceGrp` (or grace chord); absent, every one
 */
export const spreadGraces = (msm: Alignment, mpm: Mpm, scope: Scope, only?: string): void => {
  const groups = Map.groupBy(gracesOf(msm, scope, only), (grace) => grace.group);
  if (groups.size === 0) return;


  for (const [group, rows] of groups) {
    const first = rows[0];
    if (first === undefined) continue;
    const { principal: principalId, date } = first;

    // One row per grace note and one per score note, or the readings are still unchosen.
    const principals = msm.allNotes.filter((note) => note['xml:id'] === principalId);
    if (
      new Set(rows.map((row) => row['xml:id'])).size !== rows.length ||
      principals.length > 1
    ) {
      console.warn(`InsertTemporalSpread: ${group} has more than one reading; choose one first`);
      continue;
    }
    const principal = principals[0];

    // The renderer plays the figure in its principal's place, so the principal has to be in
    // the score the MPM is rendered against: timed, or struck as the grace note tied into it.
    if (
      principal === undefined &&
      !msm.tiedPrincipals.some((note) => note['xml:id'] === principalId)
    ) {
      console.warn(
        `InsertTemporalSpread: ${group} leads to ${principalId}, which the recording does not strike`,
      );
      continue;
    }

    // Where the chain puts the principal's date.
    const atDate = msm.in(scope).notesAtDate(date);
    const reference = principal
      ? principal['milliseconds.date']
      : atDate.length > 0
        ? mean(atDate.map((note) => note['milliseconds.date']))
        : undefined;
    if (reference === undefined) {
      console.warn(`InsertTemporalSpread: nothing recorded sounds on ${group}'s date ${String(date)}`);
      continue;
    }

    const sorted = [...rows].sort(
      (a, b) => a.slot - b.slot || a['milliseconds.date'] - b['milliseconds.date'],
    );
    const tied = sorted.find((row) => row.tied);
    const pool = sorted.filter((row) => !row.tied);
    const slots = [...Map.groupBy(pool, (row) => row.slot).values()];

    const principalOnset = tied
      ? tied['milliseconds.date']
      : reference + (principal?.spread ?? 0);
    const onsets = [
      ...slots.map((slot) => mean(slot.map((row) => row['milliseconds.date']))),
      principalOnset,
    ];
    const start = onsets[0] ?? principalOnset;
    const length = Math.max(0, principalOnset - start);

    const order = [
      ...slots.map((slot) =>
        slot.length === 1
          ? `#${slot[0]?.['xml:id'] ?? ''}`
          : `[ ${slot.map((row) => `#${row['xml:id']}`).join(' ')} ]`,
      ),
      `#${principalId}`,
    ].join(' ');

    const intensity =
      length > 0 ? determineIntensity(onsets.map((onset) => (onset - start) / length)) : 1;

    // How loud the renderer makes the figure, and how loud each slot of it was played.
    const inherited = principal
      ? principal.velocity + rollOffsetOf(mpm, scope, principal, atDate)
      : mean(atDate.map((note) => note.velocity));
    const gradient = figureGradientOf([
      ...slots.map((slot) => mean(slot.map((row) => row.velocity)) - inherited),
      tied ? tied.velocity - inherited : 0,
    ]);

    // [knowledge] `insertInstruction`, not `fillInAt`: the figure is an element of its own, beside
    // any roll at its date. The frame goes into its provisional def, as for a roll.
    const id = ornamentIdFor(group, mpm);
    const ornament = insertInstruction(mpm, 'ornament', scope, {
      id,
      date,
      nameRef: id,
      noteid: `#${principalId}`,
      noteOrder: order,
      ...(gradient && { scale: gradient.scale }),
      notes: pool.map((row) => ({ id: row['xml:id'], midiPitch: row['midi.pitch'] })),
    });
    setOrnamentFit(mpm, ornament, {
      noteOffShift: NoteOffShift.Monophonic,
      frameStart: start - reference,
      frameLength: length,
      frameDomain: FrameDomain.Milliseconds,
      intensity: intensity === 1 ? undefined : intensity,
      ...(gradient && { transitionFrom: gradient.from, transitionTo: gradient.to }),
    });
  }
};
