import { describe, expect, test } from 'vitest';
import { tempoAt, tempoReadingsOf } from 'espressivo';
import {
  accentuationTuplesOf,
  clearOrnamentFit,
  createMpm,
  ensureDefaultStyle,
  environmentOf,
  exportMPM,
  fillInAt,
  changedIds,
  FrameDomain,
  getDefinition,
  getDefinitions,
  getInstructions,
  getStyles,
  type Fields,
  insertDefinition,
  insertInstruction,
  insertStyle,
  mapOf,
  type Mpm,
  NoteOffShift,
  ornamentFitOf,
  parseMPM,
  performedInstructions,
  removeDefinition,
  removeInstruction,
  scopesOf,
  setOrnamentFit,
  snapshotOf,
  updateInstruction,
} from '../../../src/fitting/instructions/index';
import { at, only } from '../../support/at';

const tempo = (date: number, bpm: number, id = `tempo_${date}`): Fields<'tempo'> => ({
  id,
  date,
  bpm,
  beatLength: 0.25,
});

describe('instructions', () => {
  test('go into the map their type names, sorted by date', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(1440, 90));
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));

    expect(getInstructions(mpm, 'tempo', 'global').map((t) => t.date)).toEqual([0, 1440]);
    expect(exportMPM(mpm)).toContain('<tempoMap>');
  });

  test('are snapshots: reading twice does not hand back the same object', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));

    const [first] = getInstructions(mpm, 'tempo', 'global');
    const [again] = getInstructions(mpm, 'tempo', 'global');

    // Equal, not identical: a per-element cached view would look like data and silently not
    // be, so nothing may rely on reference identity here.
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });

  test('are changed by updateInstruction, which reaches the XML', () => {
    const mpm = createMpm();
    const inserted = insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));

    updateInstruction(mpm, inserted, { bpm: 72, transitionTo: 90 });

    expect(exportMPM(mpm)).toContain('bpm="72"');
    expect(exportMPM(mpm)).toContain('transition.to="90"');
    expect(at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo').bpm).toBe(72);
  });

  test('carry the key they are found by, and their scope', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));

    const inserted = at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo');
    // The key is the `@xml:id` wherever there is one, which every instruction written here has.
    expect(inserted.key).toBe('tempo_0');
    expect(inserted.scope).toBe('global');
    expect(inserted.kind).toBe('tempo');
  });

  test('do not change when the document is written after they were read', () => {
    const mpm = createMpm();
    const inserted = insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));
    const before = snapshotOf(mpm);

    updateInstruction(mpm, inserted, { bpm: 90 });

    // A value, not a view: neither the snapshot read nor the document as it stood is touched.
    expect(inserted.bpm).toBe(60);
    expect(at(getInstructions(before, 'tempo', 'global'), 0, 'tempo').bpm).toBe(60);
    expect(at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo').bpm).toBe(90);
  });

  test('removing takes the element out of the map', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));
    insertInstruction(mpm, 'tempo', 'global', tempo(720, 90));

    removeInstruction(mpm, at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo'));

    expect(getInstructions(mpm, 'tempo', 'global').map((t) => t.date)).toEqual([720]);
    expect(exportMPM(mpm)).not.toContain('bpm="60"');
  });
});

/**
 * The one merge contract in the layer: two transformers describing one element, the second
 * landing inside the first's rather than beside it.
 */
describe('filling in at a date', () => {
  const fillIn = (mpm: Mpm, options: Fields<'dynamics'>) =>
    fillInAt(mpm, 'dynamics', 'global', options);

  test('a second instruction at the same date fills the first in', () => {
    const mpm = createMpm();
    fillIn(mpm, { id: 'dynamics_720', date: 720, volume: 30 });
    fillIn(mpm, { id: 'dynamics_720_1', date: 720, volume: 60, transitionTo: 90 });

    const written = getInstructions(mpm, 'dynamics', 'global');
    expect(written).toHaveLength(1);
    expect(only(written, 'dynamics instruction').volume).toBe(30);
    expect(only(written, 'dynamics instruction').transitionTo).toBe(90);
  });

  test('a value already there wins even when it is 0', () => {
    // "Already has a value" and "already has a truthy value" are different rules, and only
    // the first is the one this mechanism needs. A volume of 0 is not an exotic value here:
    // it is what `InsertDynamics.closeTransition` writes to end a diminuendo al
    // niente, so under the truthy rule the next segment's fit silently replaced the point
    // the previous one had been fitted to reach (issue #46).
    const mpm = createMpm();
    fillIn(mpm, { id: 'dynamics_720', date: 720, volume: 0 });
    fillIn(mpm, { id: 'dynamics_720_1', date: 720, volume: 60, curvature: 0.4 });

    const written = getInstructions(mpm, 'dynamics', 'global');
    expect(written).toHaveLength(1);
    expect(only(written, 'dynamics instruction').volume).toBe(0);
    expect(only(written, 'dynamics instruction').curvature).toBe(0.4);
  });

  test('a date the map does not hold does not merge into the next instruction', () => {
    const mpm = createMpm();
    fillIn(mpm, { id: 'dynamics_720', date: 720, volume: 90 });
    fillIn(mpm, { id: 'dynamics_0', date: 0, volume: 60 });

    expect(getInstructions(mpm, 'dynamics', 'global').map((d) => d.volume)).toEqual([60, 90]);
  });

  test('a <style> switch sharing the date is not filled in', () => {
    const mpm = createMpm();
    insertStyle(
      mpm,
      { id: 'style_0', date: 0, nameRef: 'performance_style' },
      'dynamics',
      'global',
    );
    fillIn(mpm, { id: 'dynamics_0', date: 0, volume: 60 });

    expect(getInstructions(mpm, 'dynamics', 'global')).toHaveLength(1);
    expect(getStyles(mpm, 'dynamics', 'global')).toHaveLength(1);
  });
});

describe('mapOf and the writes', () => {
  test('a write creates the part, the dated and the map; mapOf creates nothing', () => {
    const mpm = createMpm();

    expect(mapOf(mpm, 'tempo', 3)).toBeNull();
    expect(scopesOf(mpm)).toEqual(['global']);

    insertInstruction(mpm, 'tempo', 3, tempo(0, 60));

    expect(scopesOf(mpm)).toEqual(['global', 3]);
    expect(mapOf(mpm, 'tempo', 3)?.entries).toHaveLength(1);
  });

  test("hands back espressivo's own record, which the renderer's readers answer on", () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 120));

    // Not a wrapper: the reading the tempo pass makes of the map is read off it as it stands.
    const map = mapOf(mpm, 'tempo', 'global')!;
    const environment = environmentOf(mpm.record, 'global')!;
    const reading = only(tempoReadingsOf(map, environment, environment), 'tempo reading')!;
    expect(tempoAt(reading, 720)).toBeCloseTo(120, 6);
    expect(reading.kind).toBe('constant');
  });
});

/**
 * What `AbstractTransformer.run` relies on: the instructions a write changed, by id, and a
 * document that refuses an instruction it could not attribute or render.
 */
describe('changes and refusals', () => {
  test('name every instruction a write added', () => {
    const mpm = createMpm();
    const before = mpm.record;
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60, 't1'));

    expect(changedIds(before, mpm.record)).toEqual(['t1']);
  });

  test('an instruction written without an xml:id is refused, and named', () => {
    const mpm = createMpm();
    const before = mpm.record;

    expect(() =>
      insertInstruction(mpm, 'tempo', 'global', { date: 720, bpm: 60, beatLength: 0.25 }),
    ).toThrow('<tempo> has no @xml:id');
    expect(changedIds(before, mpm.record)).toEqual([]);
    expect(getInstructions(mpm, 'tempo', 'global')).toEqual([]);
  });

  test('a non-finite attribute is refused, and named', () => {
    const mpm = createMpm();

    expect(() =>
      insertInstruction(mpm, 'tempo', 'global', {
        id: 't1',
        date: 0,
        bpm: 60,
        beatLength: 0.25,
        meanTempoAt: NaN,
      }),
    ).toThrow('<tempo @meanTempoAt>="NaN"');
    expect(getInstructions(mpm, 'tempo', 'global')).toEqual([]);
  });

  test('name an instruction a write edited, not only one it added', () => {
    const mpm = createMpm();
    const inserted = insertInstruction(mpm, 'tempo', 'global', tempo(0, 60, 't1'));
    const before = mpm.record;

    updateInstruction(mpm, inserted, { bpm: 90 });

    expect(changedIds(before, mpm.record)).toEqual(['t1']);
    expect(changedIds(before, before)).toEqual([]);
  });

  test("name an ornament whose provisional def a write changed", () => {
    const mpm = createMpm();
    const ornament = insertInstruction(mpm, 'ornament', 'global', {
      id: 'o1',
      date: 0,
      nameRef: 'o1',
    });
    const before = mpm.record;

    setOrnamentFit(mpm, ornament, { transitionFrom: -1, transitionTo: 0 });

    expect(changedIds(before, mpm.record)).toEqual(['o1']);
  });
});

describe('style switches', () => {
  test('go before the instructions sharing their date, so the style is in force', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));
    insertInstruction(mpm, 'tempo', 'global', tempo(720, 90));
    insertStyle(
      mpm,
      { id: 'style_0', date: 0, nameRef: 'performance_style' },
      'tempo',
      'global',
    );

    const written = exportMPM(mpm).match(/<tempoMap>(.*?)<\/tempoMap>/s);
    if (written === null) throw new Error('the export holds no <tempoMap>');
    const serialized = at(written, 1, '<tempoMap> body');
    expect(serialized.indexOf('<style')).toBeLessThan(serialized.indexOf('<tempo '));
  });

  test('carry defaultArticulation when given one', () => {
    const mpm = createMpm();
    insertStyle(
      mpm,
      {
        id: 'style_0',
        date: 0,
        nameRef: 'performance_style',
        defaultArticulation: 'legato',
      },
      'articulation',
      'global',
    );

    expect(
      at(getStyles(mpm, 'articulation', 'global'), 0, 'style switch').defaultArticulation,
    ).toBe('legato');
  });

  test('ensureDefaultStyle writes one switch however often it is asked', () => {
    const mpm = createMpm();
    ensureDefaultStyle(mpm, 'articulation', 'global');
    ensureDefaultStyle(mpm, 'articulation', 'global', { defaultArticulation: 'legato' });

    const styles = getStyles(mpm, 'articulation', 'global');
    expect(styles).toHaveLength(1);
    expect(only(styles, 'style switch').defaultArticulation).toBe('legato');
  });
});

describe('definitions', () => {
  test('go into the styleDef of their collection and read back as written', () => {
    const mpm = createMpm();
    insertDefinition(mpm, 'articulationDef', { name: 'legato', relativeDuration: 1.05 }, 'global');

    const defs = getDefinitions(mpm, 'articulationDef', 'global');
    expect(defs).toHaveLength(1);
    expect(only(defs, 'articulationDef').relativeDuration).toBe(1.05);
    expect(exportMPM(mpm)).toContain('<articulationStyles>');
  });

  test('carry their child elements', () => {
    const mpm = createMpm();
    insertDefinition(
      mpm,
      'accentuationPatternDef',
      {
        name: 'downbeat',
        length: 1,
        accentuations: [
          { beat: 1, value: 1, transitionFrom: 1, transitionTo: 0 },
          { beat: 3, value: 0.5, transitionFrom: 0.5, transitionTo: 0 },
        ],
      },
      'global',
    );

    const found = getDefinition(mpm, 'accentuationPatternDef', 'downbeat')!;
    expect(found.accentuations?.map((a) => a.beat)).toEqual([1, 3]);
  });

  test('are values: one of the same name inserted again takes the place of the first', () => {
    const mpm = createMpm();
    insertDefinition(mpm, 'ornamentDef', { name: 'roll' }, 'global');
    const first = getDefinition(mpm, 'ornamentDef', 'roll')!;

    insertDefinition(
      mpm,
      'ornamentDef',
      {
        name: 'roll',
        temporalSpreads: [
          {
            frameStart: { value: -100, suffix: '' },
            frameLength: { value: 200, suffix: '' },
            timeUnit: 'milliseconds',
            noteoffShift: NoteOffShift.Monophonic,
          },
        ],
      },
      'global',
    );

    expect(getDefinitions(mpm, 'ornamentDef', 'global')).toHaveLength(1);
    const found = getDefinition(mpm, 'ornamentDef', 'roll')!;
    expect(found.temporalSpreads?.[0]?.noteoffShift).toBe(NoteOffShift.Monophonic);
    expect(found.temporalSpreads?.[0]?.frameLength?.value).toBe(200);
    expect(found.dynamicsGradients).toBeUndefined();
    expect(exportMPM(mpm)).toContain('noteoff.shift="monophonic"');
    // What was read before is what was there then.
    expect(first.temporalSpreads).toBeUndefined();
  });

  test('can be removed by name', () => {
    const mpm = createMpm();
    insertDefinition(mpm, 'articulationDef', { name: 'a' }, 'global');

    removeDefinition(mpm, 'articulationDef', 'a', 'global');

    expect(getDefinitions(mpm, 'articulationDef', 'global')).toHaveLength(0);
    expect(exportMPM(mpm)).not.toContain('articulationDef');
  });
});

describe('scopes', () => {
  test('a part is created on demand and numbered as Alignment expects', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 1, tempo(0, 60));

    expect(scopesOf(mpm)).toEqual(['global', 1]);
    expect(exportMPM(mpm)).toContain('number="2"');
    expect(exportMPM(mpm)).toContain('midi.channel="1"');
  });

  test('reading without a scope reaches every part', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));
    insertInstruction(mpm, 'tempo', 0, tempo(720, 90));

    expect(getInstructions(mpm, 'tempo').map((t) => t.date)).toEqual([0, 720]);
  });

  test('a part performs the global map where it has none of its own', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));
    // Part 1 exists, with a map of another type; part 2 has no `<part>` at all.
    insertInstruction(mpm, 'dynamics', 0, { id: 'dynamics_0', date: 0, volume: 60 });

    for (const part of [0, 1]) {
      const [inherited] = performedInstructions(mpm, 'tempo', part);
      expect(inherited.bpm).toBe(60);
      // Where it is written, not where it is read from: the call that wrote it is a global one.
      expect(inherited.scope).toBe('global');
    }
    expect(getInstructions(mpm, 'tempo', 0)).toEqual([]);
  });

  test('a part with a map of its own performs that alone, even an empty one', () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', tempo(0, 60));
    insertInstruction(mpm, 'tempo', 0, tempo(720, 90));
    // An empty map of its own: what is left of one once its last instruction is removed.
    removeInstruction(mpm, insertInstruction(mpm, 'tempo', 1, tempo(0, 120, 'tempo_part_1')));
    expect(mapOf(mpm, 'tempo', 1)?.entries).toEqual([]);

    expect(performedInstructions(mpm, 'tempo', 0).map((t) => t.date)).toEqual([720]);
    expect(performedInstructions(mpm, 'tempo', 1)).toEqual([]);
    expect(performedInstructions(mpm, 'tempo', 'global').map((t) => t.date)).toEqual([0]);
  });
});

describe('round trip', () => {
  const source = `<?xml version="1.0"?>
<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0">
  <performance name="test" pulsesPerQuarter="720">
    <global>
      <header>
        <metricalAccentuationStyles>
          <styleDef name="performance_style">
            <accentuationPatternDef name="downbeat" length="1">
              <accentuation beat="1" value="1" transition.from="1" transition.to="0"/>
            </accentuationPatternDef>
          </styleDef>
        </metricalAccentuationStyles>
      </header>
      <dated>
        <metricalAccentuationMap>
          <style date="0" name.ref="performance_style"/>
          <accentuationPattern date="0" name.ref="downbeat" scale="3" loop="true"/>
          <accentuationPattern date="2880" name.ref="downbeat" scale="1.5"/>
        </metricalAccentuationMap>
        <dynamicsMap>
          <dynamics date="0" volume="60" transition.to="90" curvature="0.5"/>
        </dynamicsMap>
        <rubatoMap>
          <rubato date="0" frameLength="720" intensity="1.4" loop="true"/>
        </rubatoMap>
      </dated>
    </global>
  </performance>
</mpm>`;

  test("reads <accentuationPattern>, which mpm-ts's reader dropped", () => {
    const mpm = parseMPM(source);

    const patterns = getInstructions(mpm, 'accentuationPattern', 'global');
    expect(patterns).toHaveLength(2);
    expect(at(patterns, 0, 'accentuationPattern').scale).toBe(3);
    expect(at(patterns, 0, 'accentuationPattern').loop).toBe(true);
    expect(at(patterns, 1, 'accentuationPattern').loop).toBeUndefined();
    expect(at(patterns, 1, 'accentuationPattern').accentuationPatternDefName).toBe('downbeat');
  });

  test('reads the definitions the patterns refer to', () => {
    const mpm = parseMPM(source);

    const def = getDefinition(mpm, 'accentuationPatternDef', 'downbeat')!;
    expect(def.length).toBe(1);
    expect(def.accentuations).toHaveLength(1);
    // `[beat, value, transition.from, transition.to]`, as the renderer reads it.
    expect(at(accentuationTuplesOf(def), 0, 'accentuation')[2]).toBe(1);
  });

  test('reads the other maps and their numbers', () => {
    const mpm = parseMPM(source);

    expect(at(getInstructions(mpm, 'dynamics', 'global'), 0, 'dynamics').volume).toBe(60);
    expect(at(getInstructions(mpm, 'rubato', 'global'), 0, 'rubato').intensity).toBe(1.4);
    expect(getStyles(mpm, 'accentuationPattern', 'global')).toHaveLength(1);
  });

  test('a symbolic level stays the name it was written as', () => {
    const mpm = parseMPM(source.replace('volume="60"', 'volume="forte"'));

    expect(at(getInstructions(mpm, 'dynamics', 'global'), 0, 'dynamics').volume).toBe('forte');
  });

  test('what was read can be written back', () => {
    const mpm = parseMPM(source);

    const again = parseMPM(exportMPM(mpm));
    expect(getInstructions(again, 'accentuationPattern', 'global')).toHaveLength(2);
    expect(exportMPM(again)).toContain('xmlns="http://www.cemfi.de/mpm/ns/1.0"');
  });
});

describe('the provisional ornament def', () => {
  test('is a def named after the ornament', () => {
    const mpm = createMpm();
    const ornament = insertInstruction(mpm, 'ornament', 'global', {
      id: 'o1',
      date: 0,
      nameRef: 'o1',
    });
    setOrnamentFit(mpm, ornament, {
      frameStart: -100,
      frameLength: 200,
      frameDomain: FrameDomain.Milliseconds,
    });

    expect(getDefinition(mpm, 'ornamentDef', 'o1')?.temporalSpreads).toEqual([
      {
        frameStart: { value: -100, suffix: '' },
        frameLength: { value: 200, suffix: '' },
        timeUnit: 'milliseconds',
      },
    ]);
  });

  test('is not part of the instruction, and survives a patch of one', () => {
    const mpm = createMpm();
    const ornament = insertInstruction(mpm, 'ornament', 'global', {
      id: 'o1',
      date: 0,
      nameRef: 'roll',
    });
    setOrnamentFit(mpm, ornament, {
      frameStart: -100,
      frameLength: 200,
      frameDomain: FrameDomain.Milliseconds,
    });

    updateInstruction(mpm, ornament, { scale: 0.5 });

    expect(ornamentFitOf(mpm, ornament).frameStart).toBe(-100);
    expect(at(getInstructions(mpm, 'ornament', 'global'), 0, 'ornament')).not.toHaveProperty(
      'frameStart',
    );
  });

  test('comes off entirely when a real definition holds it', () => {
    const mpm = createMpm();
    const ornament = insertInstruction(mpm, 'ornament', 'global', {
      id: 'o1',
      date: 0,
      nameRef: 'roll',
    });
    setOrnamentFit(mpm, ornament, {
      transitionFrom: 0,
      transitionTo: 1,
      frameStart: -100,
      frameLength: 200,
      frameDomain: FrameDomain.Ticks,
      noteOffShift: NoteOffShift.True,
      intensity: 0.5,
    });

    clearOrnamentFit(mpm, ornament);

    expect(ornamentFitOf(mpm, ornament)).toEqual({});
    expect(exportMPM(mpm)).toContain('<ornament');
    for (const gone of ['ornamentDef', 'transition.from', 'frame.start', 'noteoff.shift']) {
      expect(exportMPM(mpm)).not.toContain(gone);
    }
  });
});
