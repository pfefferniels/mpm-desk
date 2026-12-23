/** Performance documents as the tests start them. */
import {
  createMpm,
  fillInAt,
  insertInstruction,
  setOrnamentFit,
  type Fields,
  type Mpm,
  type OrnamentFit,
  type Scope,
} from '../../src/fitting/instructions/index';

/** A document holding one tempo, 60 quarters a minute from the start: a quarter lasts a second. */
export const atSixtyBpm = (): Mpm => {
  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 60, beatLength: 0.25 });
  return mpm;
};

/** An `<ornament>` as the fitters leave it: the frame, ramp and intensity in its provisional def. */
export const insertOrnament = (
  mpm: Mpm,
  scope: Scope,
  options: Fields<'ornament'>,
  fit: OrnamentFit,
) => {
  const ornament = fillInAt(mpm, 'ornament', scope, options);
  setOrnamentFit(mpm, ornament, fit);
  return ornament;
};
