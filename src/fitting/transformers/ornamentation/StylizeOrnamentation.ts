import {
  clearOrnamentFit,
  ensureDefaultStyle,
  FrameDomain,
  getInstructions,
  type Instruction,
  insertDefinition,
  type Mpm,
  NoteOffShift,
  type DefOf,
  type OrnamentFit,
  ornamentFitOf,
  type Scope,
  scopesOf,
  updateInstruction,
  writable,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';
import { dbscan, type IPoint } from '../../dbscan';
import { elementAt, zipWith } from 'espressivo';

export interface StylizeOrnamentationOptions extends TransformationOptions {
  /**
   * The epsilon for both `frame.offset` and `frameLength` of the `<temporalSpread>`, in the
   * frame's own unit: ticks, or milliseconds for a frame no tempo covers.
   */
  tickTolerance: number;

  /** The epsilon for `transition.from` and `transition.to` of the dynamics gradients. */
  gradientTolerance: number;

  /** The epsilon for the intensity of the `<temporalSpread>`. */
  intensityTolerance: number;
}

/** One `<ornament>` together with the fit its provisional def holds. */
interface FittedOrnament {
  instruction: Instruction<'ornament'>;
  fit: OrnamentFit;
}

/** The two ends of a `<dynamicsGradient>`, once a caller has decided there is one. */
interface GradientValues {
  transitionFrom: number;
  transitionTo: number;
}

/**
 * One `<ornamentDef>` the tolerances call for, and the ornaments it would cover. A `name` of null
 * is clustering noise: each of those ornaments gets a definition of its own.
 */
interface StyleGroup {
  name: string | null;
  members: FittedOrnament[];
}

/** What the Styles desk plots: a point per framed ornament, and the styles they make. */
export interface OrnamentStyles {
  /** The units of the points' frames, each once: ticks, or milliseconds where no tempo covers. */
  units: readonly FrameDomain[];

  /**
   * One point per ornament, in the four dimensions the clustering measures, labelled by the
   * definition it lands in; -1 for an ornament with a definition of its own.
   */
  points: readonly IPoint[];

  /** How many `<ornamentDef>`s these tolerances call for, the solitary ones included. */
  definitions: number;

  /** Which points are grace figures (ornaments that name a principal), by `IPoint.index`. */
  figures: ReadonlySet<number>;
}

/** The five values a `<temporalSpread>` is built from, with every absence already resolved. */
interface SpreadValues {
  frameStart: number;
  frameLength: number;
  frameDomain: FrameDomain;
  intensity: number;
  noteOffShift: NoteOffShift;
}

/** The note-off shift as a dbscan coordinate; an absent shift shares `false`'s, as in MPM. */
const noteOffShiftCoordinate = (shift: NoteOffShift | undefined): number => {
  if (shift === NoteOffShift.Monophonic) return -1;
  return shift === NoteOffShift.True ? 1 : 0;
};

/** The four dimensions {@link StylizeOrnamentation.generateClusters} measures an ornament in. */
const coordinatesOf = ({ fit }: FittedOrnament): number[] => [
  fit.frameStart as number,
  fit.frameLength as number,
  fit.intensity || 1,
  noteOffShiftCoordinate(fit.noteOffShift),
];

/** Every `<ornament>` in a scope, paired with what the fitters measured for it. */
const fittedOrnamentsOf = (mpm: Mpm, scope: Scope): FittedOrnament[] =>
  getInstructions(mpm, 'ornament', scope).map((instruction) => ({
    instruction,
    fit: ornamentFitOf(mpm, instruction),
  }));

/** Those of them with a frame, which the clustering keys on. */
const framed = (ornaments: FittedOrnament[]): FittedOrnament[] =>
  ornaments.filter(
    ({ fit }) => fit.frameStart !== undefined && fit.frameLength !== undefined,
  );

/**
 * The ornaments each cluster label covers, numbered clusters ascending, then the noise: the order
 * the definitions reach the document in.
 */
const byLabel = (
  clusters: IPoint[],
  ornaments: FittedOrnament[],
): Record<string, FittedOrnament[]> =>
  zipWith(clusters, ornaments, (cluster, ornament) => ({ cluster, ornament })).reduce<
    Record<string, FittedOrnament[]>
  >((acc, { cluster, ornament }) => {
    (acc[cluster.label.toString()] ??= []).push(ornament);
    return acc;
  }, {});

export class StylizeOrnamentation extends AbstractTransformer<StylizeOrnamentationOptions> {
  readonly name = 'StylizeOrnamentation';

  // [knowledge] Empty: either ornament fitter alone is enough, and `requires` would demand every
  // transformer listed.
  requires = [];

  // [knowledge] Read every tolerance with `??`: 0 means exact matches only (issue #33).
  constructor(options?: Partial<StylizeOrnamentationOptions>) {
    super({
      tickTolerance: options?.tickTolerance ?? 10,
      intensityTolerance: options?.intensityTolerance ?? 0.3,
      gradientTolerance: options?.gradientTolerance ?? 0.1,
    });
  }

  /**
   * The styles this transformer's tolerances would make over a scope's ornaments: the same
   * two-level partition {@link transform} writes from.
   */
  stylesOf(mpm: Mpm, scope: Scope): OrnamentStyles {
    const ornaments = framed(fittedOrnamentsOf(mpm, scope));

    const definitions = this.styleGroups(ornaments, scope).flatMap(({ name, members }) =>
      name === null ? members.map((member) => [member]) : [members],
    );

    // Only shared definitions are numbered; a solitary ornament is drawn as noise.
    const labels = new Map<FittedOrnament, number>();
    let shared = 0;
    definitions.forEach((members) => {
      const label = members.length > 1 ? shared++ : -1;
      members.forEach((member) => labels.set(member, label));
    });

    return {
      points: ornaments.map((ornament, index) => ({
        index,
        value: coordinatesOf(ornament),
        label: labels.get(ornament) ?? -1,
      })),
      definitions: definitions.length,
      figures: new Set(
        ornaments.flatMap(({ instruction }, index) =>
          instruction.noteid === undefined ? [] : [index],
        ),
      ),
      // A fit without a unit is in ticks, as `temporalSpreadOf` reads it.
      units: [...new Set(ornaments.map(({ fit }) => fit.frameDomain ?? FrameDomain.Ticks))],
    };
  }

  /**
   * The frame clusters, each sub-clustered by its gradient: one entry per definition the
   * tolerances call for. Frame noise is not sub-clustered.
   */
  private styleGroups(ornaments: FittedOrnament[], scope: Scope): StyleGroup[] {
    return Object.entries(byLabel(this.generateClusters(ornaments), ornaments)).flatMap<StyleGroup>(
      ([label, group]) =>
        label === '-1'
          ? [{ name: null, members: group }]
          : Object.entries(byLabel(this.generateSubClusters(group), group)).map(
              ([subLabel, subgroup]) => ({
                name: subLabel === '-1' ? null : `def_${scope}_${label}_${subLabel}`,
                members: subgroup,
              }),
            ),
    );
  }

  generateClusters(ornaments: FittedOrnament[]): IPoint[] {
    return dbscan(ornaments.map(coordinatesOf), {
      epsilons: [
        this.options.tickTolerance,
        this.options.tickTolerance,
        this.options.intensityTolerance,
        0,
      ],
    });
  }

  generateSubClusters(ornaments: FittedOrnament[]): IPoint[] {
    const points = ornaments.map(({ fit }) => {
      return [fit.transitionFrom || 0, fit.transitionTo || 0];
    });
    return dbscan(points, {
      epsilons: [this.options.gradientTolerance, this.options.gradientTolerance],
    });
  }

  range(): undefined {
    return undefined;
  }

  protected transform(_msm: Alignment, mpm: Mpm): void {
    for (const scope of scopesOf(mpm)) {
      const ornaments = fittedOrnamentsOf(mpm, scope);
      const filteredOrnaments = framed(ornaments);

      // Ornaments with a ramp and no frame fall out of the frame clustering and are defined
      // separately.
      const gradientOnly = ornaments.filter(
        ({ fit }) =>
          fit.frameStart === undefined &&
          fit.frameLength === undefined &&
          fit.transitionFrom !== undefined &&
          fit.transitionTo !== undefined,
      );

      if (filteredOrnaments.length === 0 && gradientOnly.length === 0) continue;

      // [knowledge] Clear provisional defs only for ornaments this run defined: a skipped
      // ornament still needs its own.
      const defined: Instruction<'ornament'>[] = [];

      for (const { name, members } of this.styleGroups(filteredOrnaments, scope)) {
        if (name === null) {
          members.forEach((ornament) => this.defineAndName(mpm, scope, ornament, defined));
          continue;
        }

        const def = this.mergedDef(members, name);
        insertDefinition(mpm, 'ornamentDef', def, scope);
        members.forEach((ornament) => this.nameAfter(mpm, ornament, def, defined));
      }

      this.defineGradientOnly(mpm, scope, gradientOnly, defined);

      ensureDefaultStyle(mpm, 'ornament', scope);

      defined.forEach((ornament) => clearOrnamentFit(mpm, ornament));
    }
  }

  /** One definition for a cluster of ornaments: each value the mean of the group's. */
  private mergedDef(ornaments: FittedOrnament[], name: string): DefOf<'ornamentDef'> {
    const mean = (of: (fit: OrnamentFit) => number | undefined) => {
      const values = ornaments
        .map(({ fit }) => of(fit))
        .filter((value): value is number => value !== undefined);
      if (values.length === 0) return undefined;
      return values.reduce((sum, value) => sum + value, 0) / values.length;
    };

    // [knowledge] Average the fits by field name, not the clustering's coordinate vectors:
    // reading those by position mirrors every crescendo.
    const transitionFrom = mean((fit) => fit.transitionFrom);
    const transitionTo = mean((fit) => fit.transitionTo);

    // Neither the unit nor the note-off shift averages; the shift is uniform within a cluster.
    const first = elementAt(ornaments, 0, 'the ornament cluster').fit;

    return this.buildDef(
      name,
      // Only if the group carries a ramp: zeros would describe one nobody measured.
      transitionFrom !== undefined && transitionTo !== undefined
        ? { transitionFrom, transitionTo }
        : undefined,
      this.temporalSpreadOf({
        frameStart: mean((fit) => fit.frameStart),
        frameLength: mean((fit) => fit.frameLength),
        noteOffShift: first.noteOffShift,
        frameDomain: first.frameDomain,
        // [knowledge] `?? 1`, not `|| 1`: an intensity of 0 is legal.
        intensity: mean((fit) => fit.intensity ?? 1),
      }),
    );
  }

  /**
   * The `<temporalSpread>` a fit describes, as the five values espressivo builds one from, or
   * nothing where it has no frame. An absent unit reads as ticks, an absent note-off shift as
   * false and an absent intensity as 1.
   */
  private temporalSpreadOf(
    fit: Pick<
      OrnamentFit,
      'frameStart' | 'frameLength' | 'noteOffShift' | 'frameDomain' | 'intensity'
    >,
  ): SpreadValues | undefined {
    const frameStart = fit.frameStart;
    const frameLength = fit.frameLength;

    if (frameStart === undefined || frameLength === undefined) return undefined;

    return {
      frameStart,
      frameLength,
      noteOffShift: fit.noteOffShift ?? NoteOffShift.False,
      frameDomain: fit.frameDomain ?? FrameDomain.Ticks,
      intensity: fit.intensity ?? 1,
    };
  }

  /**
   * The `<ornamentDef>` for a name, gradient and spread, each frame bound in the unit it was
   * measured in, and every attribute that holds MPM's default left out.
   */
  private buildDef(
    name: string,
    gradient: GradientValues | undefined,
    spread: SpreadValues | undefined,
  ): DefOf<'ornamentDef'> {
    const suffix = spread?.frameDomain === FrameDomain.Milliseconds ? 'ms' : 'ticks';
    const unlessDefault = <V>(value: V, fallback: V): V | undefined =>
      value === fallback ? undefined : value;
    return {
      name,
      dynamicsGradients: gradient
        ? [
            {
              transitionFrom: unlessDefault(gradient.transitionFrom, 0),
              transitionTo: unlessDefault(gradient.transitionTo, gradient.transitionFrom),
            },
          ]
        : [],
      temporalSpreads: spread
        ? [
            {
              frameOffset: { value: writable(spread.frameStart), suffix },
              frameLength: { value: writable(spread.frameLength), suffix },
              intensity: unlessDefault(spread.intensity, 1),
              noteoffShift: unlessDefault(spread.noteOffShift, NoteOffShift.False),
            },
          ]
        : [],
    };
  }

  /**
   * Definitions for the ornaments that carry a ramp and no roll: one per gradient cluster,
   * holding the mean, and one each for the noise.
   */
  private defineGradientOnly(
    mpm: Mpm,
    scope: Scope,
    ornaments: FittedOrnament[],
    defined: Instruction<'ornament'>[],
  ) {
    if (ornaments.length === 0) return;

    const clusters = byLabel(this.generateSubClusters(ornaments), ornaments);

    for (const [label, group] of Object.entries(clusters)) {
      if (label === '-1') {
        group.forEach((ornament) => this.defineAndName(mpm, scope, ornament, defined));
        continue;
      }

      const sums = group.reduce(
        (acc, { fit }) => ({
          from: acc.from + (fit.transitionFrom as number),
          to: acc.to + (fit.transitionTo as number),
        }),
        { from: 0, to: 0 },
      );

      const def = this.buildDef(
        `def_${scope}_gradient_${label}`,
        {
          transitionFrom: sums.from / group.length,
          transitionTo: sums.to / group.length,
        },
        undefined,
      );

      insertDefinition(mpm, 'ornamentDef', def, scope);
      group.forEach((ornament) => this.nameAfter(mpm, ornament, def, defined));
    }
  }

  /** The definition one ornament asks for on its own. Pure: the caller inserts and names it. */
  private asDef({ instruction, fit }: FittedOrnament): DefOf<'ornamentDef'> {
    // [knowledge] Test against undefined, not truth: 0 is a legal end (the default crescendo's).
    const gradient =
      fit.transitionFrom !== undefined && fit.transitionTo !== undefined
        ? { transitionFrom: fit.transitionFrom, transitionTo: fit.transitionTo }
        : undefined;

    // [knowledge] Named after the ornament's unique id, so a chain writes the same document
    // (issue #48).
    return this.buildDef(
      `def_${String(instruction.scope)}_${instruction.id ?? String(instruction.date)}`,
      gradient,
      this.temporalSpreadOf(fit),
    );
  }

  /** Inserts the definition and points the ornament at it: two halves that must not come apart. */
  private defineAndName(
    mpm: Mpm,
    scope: Scope,
    ornament: FittedOrnament,
    defined: Instruction<'ornament'>[],
  ) {
    const def = this.asDef(ornament);
    insertDefinition(mpm, 'ornamentDef', def, scope);
    this.nameAfter(mpm, ornament, def, defined);
  }

  /**
   * Points an ornament at the definition just written for it, and records that this run defined
   * it, which licenses clearing its provisional def.
   */
  private nameAfter(
    mpm: Mpm,
    ornament: FittedOrnament,
    def: DefOf<'ornamentDef'>,
    defined: Instruction<'ornament'>[],
  ) {
    updateInstruction(mpm, ornament.instruction, { nameRef: def.name });
    defined.push(ornament.instruction);
  }
}
