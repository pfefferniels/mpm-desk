import { describe, test, expect } from 'vitest';
import {
  registerTransformer,
  createTransformer,
  getTransformerOrder,
  isRegistered,
  clearRegistry,
} from '../../src/fitting/transformers/TransformerRegistry';
import {
  AbstractTransformer,
  type TransformationOptions,
  type Transformer,
} from '../../src/fitting/transformers/Transformer';
import { at, only } from '../support/at';
import * as transformers from '../../src/fitting/transformers/index';
import { buildChain } from '../../src/fitting/chain';
import { parseWorkFile, serializeWorkFile } from '../../src/model/Work';

// [knowledge] This import registers every built-in transformer, which the first describe reads.
import { validate } from '../../src/fitting/transformers/Order';

describe('TransformerRegistry', () => {
  describe('built-in registration', () => {
    test('built-in transformers are pre-registered', () => {
      expect(isRegistered('MakeChoice')).toBe(true);
      expect(isRegistered('InsertTempo')).toBe(true);
      expect(isRegistered('InsertArticulation')).toBe(true);
      expect(isRegistered('InsertPedal')).toBe(true);
      expect(isRegistered('InsertRubato')).toBe(true);
      expect(isRegistered('StylizeOrnamentation')).toBe(true);
      expect(isRegistered('InsertMetadata')).toBe(true);
    });

    /** The registered set, pinned exactly: changing it is a deliberate decision. */
    test('the reduction order is exactly the fitters this build has', () => {
      expect(getTransformerOrder()).toEqual([
        'ProcessVoices',
        'MakeChoice',
        'CorrectPedal',
        'Modify',
        'InsertDynamicsGradient',
        'InsertTemporalSpread',
        'InsertTempo',
        'InsertRubato',
        'CombineAdjacentRubatos',
        'TranslatePhysicalTimeToTicks',
        'StylizeOrnamentation',
        'InsertDynamics',
        'InsertMetricalAccentuation',
        'MergeMetricalAccentuations',
        'InsertArticulation',
        'StylizeArticulation',
        'MakeDefaultArticulation',
        'InsertPedal',
        'InsertMetadata',
        'Describe',
        'Take',
        'RoundNumbers',
      ]);
    });

    /** The ordering facts the chain is built on, as relations that survive an inserted fitter. */
    test('the order puts each fitter after what it reads', () => {
      const order = getTransformerOrder();
      // `MakeChoice` edits the observations, so it has to precede everything that reads them.
      expect(order.indexOf('MakeChoice')).toBeLessThan(order.indexOf('InsertTempo'));
      // The tempo has to be in the document before physical time can be converted against it.
      expect(order.indexOf('InsertTempo')).toBeLessThan(
        order.indexOf('TranslatePhysicalTimeToTicks'),
      );
      // A roll and a grace figure's lead are measured on onsets in the recording's own domain.
      expect(order.indexOf('InsertTemporalSpread')).toBeLessThan(order.indexOf('InsertTempo'));
      // A rubato warps the grid an ornament's notes are written on
      for (const name of ['InsertRubato', 'CombineAdjacentRubatos'])
        expect(order.indexOf(name)).toBeLessThan(order.indexOf('TranslatePhysicalTimeToTicks'));
      // Frames are clustered in ticks; an ornament is defined before dynamics fit its residual
      expect(order.indexOf('TranslatePhysicalTimeToTicks')).toBeLessThan(
        order.indexOf('StylizeOrnamentation'),
      );
      expect(order.indexOf('StylizeOrnamentation')).toBeLessThan(order.indexOf('InsertDynamics'));
      // What still names the conversion in `requires` comes after it.
      for (const name of ['InsertArticulation', 'MakeDefaultArticulation', 'InsertPedal'])
        expect(order.indexOf('TranslatePhysicalTimeToTicks')).toBeLessThan(order.indexOf(name));
    });

    test('every transformer the module exports is registered', () => {
      // Widened to `unknown`: the barrel also exports helpers, whose union a constructor
      // predicate cannot narrow without an assertion.
      const exported = Object.values<unknown>(transformers).filter(
        (value): value is new () => Transformer =>
          typeof value === 'function' && value.prototype instanceof AbstractTransformer,
      );
      expect(exported.length).toBe(20);
      for (const constructor of exported) {
        const name = new constructor().name;
        expect(isRegistered(name), `${name} is exported but not registered`).toBe(true);
        expect(createTransformer(name)?.name).toBe(name);
      }
    });
  });

  describe('createTransformer', () => {
    test('creates a known transformer', () => {
      const t = createTransformer('InsertRubato');
      expect(t).not.toBeNull();
      expect(t!.name).toBe('InsertRubato');
    });

    test('returns null for unknown name', () => {
      expect(createTransformer('NonExistentTransformer')).toBeNull();
    });
  });

  describe('roundtrip through the work file', () => {
    test('a call survives being written down and read back', () => {
      // `buildChain` rebuilds a call from its name, so the roundtrip needs it registered
      const transformer = createTransformer('InsertRubato')!;
      transformer.options = { scope: 'global', date: 0, length: 720 };

      const json = serializeWorkFile({
        name: 'test',
        mei: 'test.mei',
        mpm: 'test.mpm',
        provenance: [
          // Spread: `TransformationOptions` has no index signature, so only a fresh object
          // literal is assignable to a call's `Record<string, unknown>`.
          { id: transformer.id, name: transformer.name, options: { ...transformer.options } },
        ],
      });
      const { transformers: chain, unknown } = buildChain(parseWorkFile(json).provenance);

      expect(unknown).toEqual([]);
      // `buildChain` always adds `InsertMetadata`, `TranslatePhysicalTimeToTicks` and
      // `RoundNumbers`, sorted among the rest.
      expect(chain.map((t) => t.name)).toEqual([
        'InsertRubato',
        'TranslatePhysicalTimeToTicks',
        'InsertMetadata',
        'RoundNumbers',
      ]);
      expect(at(chain, 0, 'transformer').id).toBe(transformer.id);
      expect(at(chain, 0, 'transformer').options).toEqual(transformer.options);
    });
  });

  describe('custom transformer registration (isolated)', () => {
    test('register with after positioning', () => {
      clearRegistry();

      class Alpha extends AbstractTransformer<TransformationOptions> {
        name = 'Alpha';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }
      class Beta extends AbstractTransformer<TransformationOptions> {
        name = 'Beta';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }
      class Custom extends AbstractTransformer<TransformationOptions> {
        name = 'Custom';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }

      registerTransformer(Alpha);
      registerTransformer(Beta);
      registerTransformer(Custom, { after: 'Alpha' });

      const order = getTransformerOrder();
      expect(order).toEqual(['Alpha', 'Custom', 'Beta']);
    });

    test('register with before positioning', () => {
      clearRegistry();

      class Alpha extends AbstractTransformer<TransformationOptions> {
        name = 'Alpha';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }
      class Beta extends AbstractTransformer<TransformationOptions> {
        name = 'Beta';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }
      class Custom extends AbstractTransformer<TransformationOptions> {
        name = 'Custom';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }

      registerTransformer(Alpha);
      registerTransformer(Beta);
      registerTransformer(Custom, { before: 'Beta' });

      const order = getTransformerOrder();
      expect(order).toEqual(['Alpha', 'Custom', 'Beta']);
    });

    test('re-registration of same name is idempotent', () => {
      clearRegistry();

      class Alpha extends AbstractTransformer<TransformationOptions> {
        name = 'Alpha';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }

      registerTransformer(Alpha);
      registerTransformer(Alpha);

      expect(getTransformerOrder()).toEqual(['Alpha']);
    });

    test('throws on unknown anchor name', () => {
      clearRegistry();

      class Custom extends AbstractTransformer<TransformationOptions> {
        name = 'Custom';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }

      expect(() => {
        registerTransformer(Custom, { after: 'DoesNotExist' });
      }).toThrow('anchor not found in order');
    });
  });

  // What a chain has to look like for the pipeline to order, save and run it.
  describe('validate (isolated)', () => {
    class Alpha extends AbstractTransformer<TransformationOptions> {
      name = 'Alpha';
      requires = [];
      constructor() {
        super({});
      }
      range() {
        return undefined;
      }
      protected transform() {
        /* no-op */
      }
    }
    class NeedsAlpha extends AbstractTransformer<TransformationOptions> {
      name = 'NeedsAlpha';
      requires = [Alpha];
      constructor() {
        super({});
      }
      range() {
        return undefined;
      }
      protected transform() {
        /* no-op */
      }
    }

    test('an unregistered name is reported, with its position in the chain', () => {
      clearRegistry();
      registerTransformer(Alpha);

      class Stranger extends AbstractTransformer<TransformationOptions> {
        name = 'Stranger';
        requires = [];
        constructor() {
          super({});
        }
        range() {
          return undefined;
        }
        protected transform() {
          /* no-op */
        }
      }

      // `buildChain` would drop an unregistered call silently
      const messages = validate([new Alpha(), new Stranger()]);
      expect(messages).toHaveLength(1);
      expect(only(messages, 'message').index).toBe(1);
      expect(only(messages, 'message').message).toContain('Stranger');
    });

    test('a requirement is reported only when the chain does not already satisfy it', () => {
      clearRegistry();
      registerTransformer(Alpha);
      registerTransformer(NeedsAlpha);

      expect(validate([new NeedsAlpha()])).toHaveLength(1);
      expect(validate([new Alpha(), new NeedsAlpha()])).toEqual([]);
    });

    test('a requirement met only later in the chain is still missing', () => {
      clearRegistry();
      registerTransformer(Alpha);
      registerTransformer(NeedsAlpha);

      // `requires` is about what has already run, not about mere presence.
      expect(validate([new NeedsAlpha(), new Alpha()])).toHaveLength(1);
    });
  });
});
