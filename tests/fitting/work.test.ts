import { describe, expect, test } from 'vitest';
import {
  parseWorkFile,
  serializeWorkFile,
  sourcesOf,
  type Call,
  type WorkFile,
} from '../../src/model/Work';
import { buildChain, validateChain } from '../../src/fitting/chain';
import '../../src/fitting/transformers/Order';
import { at } from '../support/at';

/**
 * The work file, and the chain built from it.
 *
 * Two modules rather than one: `src/model/Work.ts` reads and writes the document and knows
 * nothing of transformers, and `src/fitting/chain.ts` is the registry lookup that turns
 * provenance into a chain. This file tests the pair and says at each point which owns the
 * invariant.
 *
 * Two things a combined `work.ts` would pin have no subject here, both deliberately:
 *
 * - **A call's `elements` filled in from `transformer.created`.** `serializeWorkFile` writes
 *   the `WorkFile` it is handed and derives nothing; what a run produced is folded onto the calls
 *   by `provenanceOf` in `src/model/exportWork.ts`, from the outcomes the chain reports.
 * - **An import that throws, naming the part of the file it could not read.** `parseWorkFile`
 *   deliberately does not validate: a file naming a transformer this build does not have is a
 *   real case, and reporting it is `buildChain`'s job. The last test below is that check.
 */

const work = { name: 'Träumerei', mei: 'roll.mei', mpm: 'performance.mpm' };

const call = (name: string, options: Record<string, unknown>): Call => ({
  id: `call-${name}`,
  name,
  options,
});

const choice = () => call('MakeChoice', { scope: 'global', prefer: 'take2' });
const rubato = () => call('InsertRubato', { scope: 'global', date: 0, length: 2880 });

const file = (provenance: Call[]): WorkFile => ({ ...work, provenance });

describe('the work file', () => {
  test('records every call with the options it ran with', () => {
    const written = serializeWorkFile(file([choice(), rubato()]));
    const read = parseWorkFile(written);

    expect(read.provenance.map((c) => c.name)).toEqual(['MakeChoice', 'InsertRubato']);
    expect(at(read.provenance, 1, 'call').options).toMatchObject({ date: 0, length: 2880 });
    expect(at(read.provenance, 1, 'call').id).toBe('call-InsertRubato');
    expect(read.name).toBe('Träumerei');
  });

  /**
   * A file saved before November 2026 groups its calls under claims: `segments` beside the
   * provenance, a `segment` on each call. Nothing reads them any more, so they are dropped on the
   * way in, and the next save writes a file without them. The rest of the call is left alone.
   */
  test('drops the claims an older file grouped its calls under', () => {
    const older = JSON.stringify({
      ...work,
      provenance: [
        { ...choice(), segment: 'segment-1' },
        { ...rubato(), segment: 'segment-1', elements: ['rubato_0'], range: { from: 0, to: 2880 } },
      ],
      segments: [{ id: 'segment-1', note: 'Hinspielen auf 1' }],
    });
    const read = parseWorkFile(older);

    expect(read).not.toHaveProperty('segments');
    for (const c of read.provenance) expect(c).not.toHaveProperty('segment');
    expect(at(read.provenance, 1, 'call')).toEqual({
      ...rubato(),
      elements: ['rubato_0'],
      range: { from: 0, to: 2880 },
    });
    expect(serializeWorkFile(read)).not.toContain('segment');
  });

  /**
   * Until November 2026 the guides of a dynamics curve were saved as `phantomVelocities`. A file
   * that names them so is read as if it named them `guides`, where they stood among the options,
   * so the next save differs from it by the name alone.
   */
  test('reads the guides an older file saved as phantom velocities', () => {
    const older = JSON.stringify({
      ...work,
      provenance: [
        {
          ...call('InsertDynamics', {}),
          options: {
            from: 0,
            to: 2880,
            phantomVelocities: { dataType: 'Map', value: [[720, 35]] },
            scope: 'global',
          },
        },
        rubato(),
      ],
    });
    const read = parseWorkFile(older);
    const options = at(read.provenance, 0, 'call').options;

    expect(Object.keys(options)).toEqual(['from', 'to', 'guides', 'scope']);
    expect(options['guides']).toEqual(new Map([[720, 35]]));
    expect(at(read.provenance, 1, 'call')).toEqual(rubato());

    const written = serializeWorkFile(read);
    expect(written).not.toContain('phantomVelocities');
    expect(written).toBe(
      serializeWorkFile(JSON.parse(older.replace('phantomVelocities', 'guides')) as WorkFile),
    );
  });

  test('keeps the guides of a call that names both', () => {
    const both = JSON.stringify(
      file([
        call('InsertDynamics', {
          guides: { dataType: 'Map', value: [[720, 35]] },
          phantomVelocities: { dataType: 'Map', value: [[720, 99]] },
        }),
      ]),
    );
    const options = at(parseWorkFile(both).provenance, 0, 'call').options;

    expect(options).not.toHaveProperty('phantomVelocities');
    expect(options['guides']).toEqual(new Map([[720, 35]]));
  });

  test('leaves an option of that name alone on any other call', () => {
    const other = JSON.stringify(file([call('InsertRubato', { phantomVelocities: 1 })]));
    expect(at(parseWorkFile(other).provenance, 0, 'call').options).toEqual({
      phantomVelocities: 1,
    });
  });

  /**
   * `InsertDynamics` was saved as `InsertDynamicsInstructions` until November 2026, and a call
   * saved under that name saved its guides as `phantomVelocities` too. It is renamed on the way
   * in, so the chain can build it and the desk that made it can open it, and its guides are read
   * as guides. Its id and the order of its options are left alone.
   */
  test('renames a call saved under the name its transformer had before', () => {
    const older = JSON.stringify(
      file([
        call('InsertDynamicsInstructions', {
          scope: 'global',
          from: 0,
          to: 960,
          phantomVelocities: { dataType: 'Map', value: [[480, 64]] },
        }),
      ]),
    );
    const read = parseWorkFile(older);

    expect(at(read.provenance, 0, 'call')).toEqual({
      id: 'call-InsertDynamicsInstructions',
      name: 'InsertDynamics',
      options: { scope: 'global', from: 0, to: 960, guides: new Map([[480, 64]]) },
    });
    expect(Object.keys(at(read.provenance, 0, 'call').options)).toEqual(['scope', 'from', 'to', 'guides']);
    expect(buildChain(read.provenance).unknown).toEqual([]);
    expect(serializeWorkFile(read)).not.toContain('"name": "InsertDynamicsInstructions"');
  });

  /**
   * `AlignSource` was saved as `Align`. What it holds is what was decided about a recording, so
   * a file that loses it on the way in loses the decisions: it is renamed, with everything on it.
   */
  test('renames an Align call to AlignSource, keeping what was decided on it', () => {
    const older = JSON.stringify(
      file([
        call('Align', {
          source: 'take-1',
          midi: 'take-1.mid',
          resolutions: {
            dataType: 'Map',
            value: [['added-750ms-73', { reading: 'ornamentation', action: 'write-graces' }]],
          },
        }),
      ]),
    );
    const read = parseWorkFile(older);

    expect(at(read.provenance, 0, 'call').name).toBe('AlignSource');
    expect(at(read.provenance, 0, 'call').options['resolutions']).toEqual(
      new Map([['added-750ms-73', { reading: 'ornamentation', action: 'write-graces' }]]),
    );
    expect(buildChain(read.provenance).unknown).toEqual([]);
    expect(serializeWorkFile(read)).not.toContain('"name": "Align"');
  });

  /**
   * An expansion was saved as an `Expand` until November 2026, when that was a transformer beside
   * `Modify`. It took the options a `Modify` now takes for one, so the name is all that changes.
   */
  test('renames an Expand call to Modify, with its points as they were', () => {
    const options = { scope: 'global', aspect: 'velocity', points: [[35, 20], [54, 46]] };
    const read = parseWorkFile(JSON.stringify(file([call('Expand', options)])));

    expect(at(read.provenance, 0, 'call')).toEqual({ id: 'call-Expand', name: 'Modify', options });
    expect(buildChain(read.provenance).unknown).toEqual([]);
    expect(serializeWorkFile(read)).not.toContain('"name": "Expand"');
  });

  /**
   * The lead of a grace figure was saved as an `InsertGraceNotes` until November 2026, a
   * transformer beside `InsertTemporalSpread`, which now fits it as it fits the roll of a chord.
   * A call naming one group has the options a spread over that group takes. One naming none
   * wrote every figure of its scope, which a spread has to say: without a date it would be the
   * default over the chords.
   */
  test('renames an InsertGraceNotes call to InsertTemporalSpread, saying which figures it wrote', () => {
    const read = parseWorkFile(
      JSON.stringify(
        file([
          { ...call('InsertGraceNotes', { scope: 1, group: 'y1eaaloe' }), id: 'one' },
          { ...call('InsertGraceNotes', { scope: 'global' }), id: 'all' },
        ]),
      ),
    );

    expect(read.provenance).toEqual([
      { id: 'one', name: 'InsertTemporalSpread', options: { scope: 1, group: 'y1eaaloe' } },
      { id: 'all', name: 'InsertTemporalSpread', options: { scope: 'global', graces: 'all' } },
    ]);
    expect(buildChain(read.provenance).unknown).toEqual([]);
    expect(serializeWorkFile(read)).not.toContain('InsertGraceNotes');
    // Read a second time it says the same: the name it now has is left as it is.
    expect(parseWorkFile(serializeWorkFile(read)).provenance).toEqual(read.provenance);
  });

  /**
   * The `Map` and `Set` envelopes, which are the whole reason these are not `JSON.parse` and
   * `JSON.stringify` at the call site.
   *
   * A reviver without a matching replacer turns every envelope in the shipped file into `{}` —
   * and `{}` has no `.get`, so the first guide read throws somewhere else entirely.
   * The espressivo tests never pinned this; the shipped reconstruction holds 87 of them.
   */
  test('a Set and a Map option survive the round trip as themselves', () => {
    const written = serializeWorkFile(
      file([
        call('InsertArticulation', { aspects: new Set(['relativeDuration', 'relativeVelocity']) }),
        call('InsertDynamics', { guides: new Map([['n1', 64]]) }),
      ]),
    );

    // The envelope is in the text, which is what makes the file readable by anything else.
    expect(written).toContain('"dataType": "Set"');
    expect(written).toContain('"dataType": "Map"');

    const provenance = parseWorkFile(written).provenance;
    expect(at(provenance, 0, 'call').options['aspects']).toEqual(
      new Set(['relativeDuration', 'relativeVelocity']),
    );
    expect(at(provenance, 1, 'call').options['guides']).toEqual(new Map([['n1', 64]]));
  });

  test('names the recordings the chain chose between', () => {
    expect(sourcesOf([choice(), rubato()])).toEqual(['take2']);
  });

  test('reads the split form of a choice as well as the joint one', () => {
    // A file that names a source per aspect is still a file whose sources are those names.
    const split = call('MakeChoice', {
      scope: 'global',
      velocity: 'take1',
      timing: 'take2',
      pedalling: 'take2',
    });
    // The timing's first: it is the reading the notes are played from.
    expect(sourcesOf([split])).toEqual(['take2', 'take1']);
  });

  test('names first the reading a choice of one aspect took the timing from', () => {
    const velocity = call('MakeChoice', { prefer: 'take1', aspect: 'velocity' });
    const pedalling = call('MakeChoice', { prefer: 'take3', aspect: 'pedalling', from: 0, to: 720 });
    const timing = call('MakeChoice', { prefer: 'take2', aspect: 'timing' });
    expect(sourcesOf([velocity, pedalling, timing])).toEqual(['take2', 'take1', 'take3']);
  });
});

describe('the chain built from it', () => {
  test('comes back as the chain it went out as', () => {
    const json = serializeWorkFile(file([choice(), rubato()]));
    const read = parseWorkFile(json);
    const { transformers, unknown } = buildChain(read.provenance);

    expect(unknown).toEqual([]);
    // Three of the five the file never asked for. `buildChain` always heads the chain with an
    // `InsertMetadata` of its own — an MPM needs a `<metadata>` whether or not the chain says so
    // — and always adds a `TranslatePhysicalTimeToTicks` and a `RoundNumbers`, neither of which
    // is a decision any file gets to make. Then it sorts into reduction order, which is why they
    // are not where they were put.
    expect(transformers.map((t) => t.name)).toEqual([
      'MakeChoice',
      'InsertRubato',
      'TranslatePhysicalTimeToTicks',
      'InsertMetadata',
      'RoundNumbers',
    ]);
    expect(at(transformers, 1, 'transformer').id).toBe('call-InsertRubato');
    expect(at(transformers, 1, 'transformer').options).toEqual({
      scope: 'global',
      date: 0,
      length: 2880,
    });
  });

  test('takes the title and author off the metadata call, and rebuilds it', () => {
    const metadata = call('InsertMetadata', {
      authors: [{ number: 0, text: 'Niels Pfeffer' }],
      comments: [{ text: 'Träumerei' }],
    });
    const { transformers } = buildChain([metadata, rubato()]);

    // Rebuilt, not reused: the call in the chain is not the one the file described.
    const rebuilt = transformers.filter((t) => t.name === 'InsertMetadata');
    expect(rebuilt).toHaveLength(1);
    expect(at(rebuilt, 0, 'transformer').id).not.toBe(metadata.id);
    expect(at(rebuilt, 0, 'transformer').options).toEqual({
      authors: [{ number: 0, text: 'Niels Pfeffer' }],
      comments: [{ text: 'Träumerei' }],
    });
  });

  /**
   * What replaced `importWork`'s throw.
   *
   * espressivo's importer wrote the name to `console.error` and dropped it, so a chain quietly
   * ran with fewer calls than the file declared. `buildChain` hands the unknown calls back —
   * which is the only reason a reconstruction saved before the six transformers were retired
   * can still be opened here at all, and the only way anything can say what it lost.
   */
  test('reports a call this build cannot run rather than dropping it silently', () => {
    const { transformers, unknown } = buildChain([
      rubato(),
      call('InsertAsynchrony', {}),
      call('InventASonata', {}),
    ]);

    // `InsertAsynchrony` is a real espressivo fitter this build does not have, and
    // `InventASonata` never existed anywhere — a chain can name either, and both have to come
    // back named rather than quietly missing from the result.
    expect(unknown.map((c) => c.name)).toEqual(['InsertAsynchrony', 'InventASonata']);
    expect(transformers.map((t) => t.name)).toEqual([
      'InsertRubato',
      'TranslatePhysicalTimeToTicks',
      'InsertMetadata',
      'RoundNumbers',
    ]);
  });

  /**
   * The calls a run makes for itself, and the reason a file may not make one of them twice.
   *
   * `TranslatePhysicalTimeToTicks` was a button on the tempo desk, and every file written while
   * it was one names it. Injecting it without filtering those out would put two in the chain:
   * harmless to the document, since the second finds every ornament already in ticks, and still
   * wrong, because one call would be credited with all of them and the other with none.
   */
  test('substitutes rather than repeats the injected call', () => {
    const name = 'TranslatePhysicalTimeToTicks';
    const { transformers, unknown } = buildChain([call(name, {}), rubato()]);

    expect(unknown).toEqual([]);
    expect(transformers.map((t) => t.name)).toEqual([
      'InsertRubato',
      'TranslatePhysicalTimeToTicks',
      'InsertMetadata',
      'RoundNumbers',
    ]);
    // Rebuilt, not reused — the same thing the metadata call proves above: it is not in the
    // document at all.
    expect(at(transformers, 1, 'transformer').id).not.toBe(`call-${name}`);
    expect(at(transformers, 1, 'transformer').options).toEqual({
      translatePhysicalModifiers: true,
    });
  });

  /**
   * Three transformers name `TranslatePhysicalTimeToTicks` in `requires`, and a chain missing it
   * does not fit worse: `runFit` throws and nothing renders. Injection is what closes that, so
   * the assertion is that a chain naming none of it validates clean.
   *
   * `InsertRubato` is in the chain as the fourth that used to: it runs before the conversion now,
   * which has to see the rubato, and so must validate without it having run.
   */
  test('a chain that never mentions it still satisfies what requires it', () => {
    const { transformers } = buildChain([
      call('InsertRubato', { scope: 'global', date: 0, length: 2880 }),
      call('InsertPedal', { scope: 'global', date: 0 }),
      call('InsertArticulation', { scope: 'global', date: 0 }),
      call('MakeDefaultArticulation', { scope: 'global' }),
    ]);

    expect(validateChain(transformers)).toEqual([]);
  });

  /**
   * The call the document holds and the chain does not run.
   *
   * `AlignSource` says which sounding event realises which written note, and that is applied to the MEI
   * — before it is converted — rather than to the `Alignment` the fold runs over. So there is
   * nothing left for it to do here, and the two wrong answers are both worth ruling out: running
   * it would need a transformer whose body is empty, and *not knowing about it* would report it
   * as a name this build cannot run, which is the report that is supposed to mean something.
   */
  test('leaves an AlignSource to the document: neither run, nor reported as unknown', () => {
    const { transformers, unknown } = buildChain([
      call('AlignSource', { source: 'take-1', midi: 'take-1.mid' }),
      rubato(),
    ]);

    expect(unknown).toEqual([]);
    expect(transformers.map((t) => t.name)).toEqual([
      'InsertRubato',
      'TranslatePhysicalTimeToTicks',
      'InsertMetadata',
      'RoundNumbers',
    ]);
  });
});
