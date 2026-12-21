import { describe, expect, test } from 'vitest';
import { createMpm, exportMPM } from '../../../src/fitting/instructions/index';
import { InsertMetadata, type InsertMetadataOptions } from '../../../src/fitting/transformers/index';
import { Alignment } from '../../../src/fitting/alignment';

const score = () => new Alignment();

const write = (options: InsertMetadataOptions) => {
  const mpm = createMpm();
  InsertMetadata.run(options, score(), mpm);
  return mpm;
};

describe('InsertMetadata', () => {
  test('writes the three children the ODD gives <metadata>', () => {
    const xml = exportMPM(
      write({
        authors: [{ number: 0, text: 'Niels Pfeffer' }],
        comments: [{ text: 'Welte 225' }],
        relatedResources: [{ uri: 'roll.mei', type: 'mei' }],
      }),
    );

    expect(xml).toContain('<author number="0">Niels Pfeffer</author>');
    expect(xml).toContain('<comment>Welte 225</comment>');
    expect(xml).toContain('<resource uri="roll.mei" type="mei" />');
  });

  test('puts <metadata> before the performance, as the content model requires', () => {
    // `<mpm>` is `metadata? performance+`, and the chain's document holds its performance first
    const xml = exportMPM(write({ comments: [{ text: 'Welte 225' }] }));

    expect(xml.indexOf('<metadata>')).toBeGreaterThan(-1);
    expect(xml.indexOf('<metadata>')).toBeLessThan(xml.indexOf('<performance'));
  });

  test('says what the options say, not what the options say twice', () => {
    // Running the same chain twice must not list the author twice
    const mpm = createMpm();
    const options: InsertMetadataOptions = { authors: [{ number: 0, text: 'Grünfeld' }] };
    InsertMetadata.run(options, score(), mpm);
    const once = exportMPM(mpm);
    InsertMetadata.run(options, score(), mpm);

    expect(exportMPM(mpm)).toEqual(once);
  });

  test('writes nothing at all when there is nothing to write', () => {
    expect(exportMPM(write({}))).not.toContain('metadata');
  });
});
