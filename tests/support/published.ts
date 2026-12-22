/**
 * The published reconstruction the tests read: its files as text, and the transcription as the
 * Desk opens it, its readings still side by side, with the calls of the published work.
 */
import { readFileSync } from 'node:fs';
import { convertMeiToMsm } from 'espressivo';
import { asMSM } from '../../src/fitting/asMSM';
import type { Alignment } from '../../src/fitting/alignment';
import { parseWorkFile, type Call, type WorkFile } from '../../src/model/Work';
import { publishedPath, type Published as PublishedFile } from '../../src/test/published';

/** One of the published files, as text. */
export const readPublished = (file: PublishedFile): string =>
  readFileSync(publishedPath(file), 'utf-8');

export interface Published {
  alignment: Alignment;
  work: WorkFile;
  /** The calls a document holds before anything is said of it: the take that is read. */
  choice: Call[];
}

export const loadPublished = (): Published => {
  const mei = readPublished('mei');
  const work = parseWorkFile(readPublished('work'));
  const movement = convertMeiToMsm(mei)[0];
  if (!movement) throw new Error('the transcription holds no movement');
  return {
    alignment: asMSM(mei, movement.msm, movement.graces),
    work,
    choice: work.provenance.filter((call) => call.name === 'MakeChoice'),
  };
};
