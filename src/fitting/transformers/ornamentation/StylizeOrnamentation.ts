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
   * frame's own unit, which in a chain is ticks. `InsertTemporalSpread` measures its frames off
   * the recording in milliseconds, but `TranslatePhysicalTimeToTicks` runs in every chain before
   * this and puts each frame a tempo covers into ticks; only one no tempo covers is still in
   * milliseconds here.
   */
  tickTolerance: number;

  /**
   * Used as epsilon for transition.from and transition.to of the dynamicsGradients
   */
  gradientTolerance: number;

  /**
   * Used as epsilon for intensity of the temporalSpread
   */
  intensityTolerance: number;
}

/**
 * One `<ornament>` together with what the fitters measured for it.
 *
 * The fit is read once, at the top of the run, because everything below reads from it and
 * nothing from the instruction: the frame, the ramp, the intensity and the note-off shift are
 * `<ornamentDef>` fields, kept in the ornament's provisional def, not `<ornament>` attributes.
 * The instruction is carried alongside for the two things only it can answer — which element
 * this is, and what `@name.ref` to write once a shared definition exists.
 */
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
 * One `<ornamentDef>` the tolerances call for, and the ornaments it would cover.
 *
 * A `name` of null is a group the clustering could not hold together — the noise of either
 * level. Those ornaments get a definition each rather than one between them, and the name for
 * each is the caller's to make.
 */
interface StyleGroup {
  name: string | null;
  members: FittedOrnament[];
}

/** What the Styles desk plots: a point per framed ornament, and the styles they make. */
export interface OrnamentStyles {
  /**
   * The units the points' frames are in, each once, for the desk to label its axes with: ticks
   * for a frame the hinge translated, milliseconds for one it could not place on a tempo. The
   * clustering measures the numbers as they stand, so where both appear they share one plane.
   */
  units: readonly FrameDomain[];

  /**
   * One point per ornament, in the four dimensions the clustering measures, labelled by the
   * definition it lands in. A label of -1 is an ornament that ends up with a definition to
   * itself.
   */
  points: readonly IPoint[];

  /** How many `<ornamentDef>`s these tolerances call for, the solitary ones included. */
  definitions: number;

  /**
   * Which of the points are grace figures, by `IPoint.index`: the ornaments that name a
   * principal. Clustered with the rolls, on the frame alone, and told apart only for the eye.
   */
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

/**
 * The note-off shift as a number dbscan can measure.
 *
 * Its epsilon is zero, so all this has to do is keep the three readings apart — and put an
 * absent shift on `false`'s coordinate, which is the reading MPM gives it and the one
 * {@link StylizeOrnamentation.temporalSpreadOf} writes into the def.
 */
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

/**
 * Those of them the clustering can key on. An ornament with a velocity ramp and no roll is
 * exactly what `InsertDynamicsGradient` fits, and it has no frame to be measured against.
 */
const framed = (ornaments: FittedOrnament[]): FittedOrnament[] =>
  ornaments.filter(
    ({ fit }) => fit.frameStart !== undefined && fit.frameLength !== undefined,
  );

/**
 * The ornaments each cluster label covers, in the order `Object.entries` walks them: the
 * numbered clusters ascending, then the noise. That is the order the definitions reach the
 * document in.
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

  /**
   * Nothing, though two fitters feed it: `InsertDynamicsGradient` and `InsertTemporalSpread`
   * each write a provisional def for this to collect, the second for a roll and a grace figure.
   * `requires` asks for *every* name it lists, and this named both, so a chain could not stylize
   * its rolls or its grace figures without also fitting a gradient. Either one is enough, and with
   * none of them there is nothing here to define and nothing to get wrong. Where each belongs
   * relative to this is the registry's to say (`Order.ts`), which `requires` never decided.
   */
  requires = [];

  /**
   * All three tolerances are read, and read with `??`. Hardcoding any of them discards the
   * caller's value, so that `new StylizeOrnamentation({ intensityTolerance: 0.9 })` clusters
   * at 0.3 (issue #33). `??` rather than `||` for the same reason as in
   * `StylizeArticulation`: `0` means "exact matches only", which is what the `noteoff.shift`
   * dimension of `generateClusters` already asks for.
   */
  constructor(options?: Partial<StylizeOrnamentationOptions>) {
    super({
      tickTolerance: options?.tickTolerance ?? 10,
      intensityTolerance: options?.intensityTolerance ?? 0.3,
      gradientTolerance: options?.gradientTolerance ?? 0.1,
    });
  }

  /**
   * The styles this transformer's tolerances would make over a scope's ornaments.
   *
   * For the Styles desk, which plots them so the tolerances can be chosen by eye. Every one of
   * the three moves a point between definitions here, because this is the same two-level
   * partition {@link transform} writes from — clustering alone would answer for two of them and
   * leave the gradient tolerance changing nothing on screen.
   */
  stylesOf(mpm: Mpm, scope: Scope): OrnamentStyles {
    const ornaments = framed(fittedOrnamentsOf(mpm, scope));

    const definitions = this.styleGroups(ornaments, scope).flatMap(({ name, members }) =>
      name === null ? members.map((member) => [member]) : [members],
    );

    // Only the shared definitions are numbered. An ornament standing alone is drawn as noise,
    // which is what it is: it shares its style with nothing.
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
   * tolerances call for.
   *
   * The outer clustering's noise is not sub-clustered. Ornaments whose rolls have nothing in
   * common are not to be merged on their ramps alone.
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

      // An ornament can carry a velocity ramp and no roll — that is exactly what
      // `InsertDynamicsGradient` fits. Clustering keys on the frame, so those fall out here
      // and would be left on their provisional defs. They get definitions of their own, keyed
      // on the only thing they have.
      const gradientOnly = ornaments.filter(
        ({ fit }) =>
          fit.frameStart === undefined &&
          fit.frameLength === undefined &&
          fit.transitionFrom !== undefined &&
          fit.transitionTo !== undefined,
      );

      if (filteredOrnaments.length === 0 && gradientOnly.length === 0) continue;

      // Which ornaments this run actually gave a definition to. The cleanup below is
      // restricted to these: an ornament that was skipped keeps its provisional def, so it
      // still describes something.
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

      // The provisional defs folded into a shared one go — but only those of the ornaments
      // that got one.
      defined.forEach((ornament) => clearOrnamentFit(mpm, ornament));
    }
  }

  /**
   * One definition for a cluster of ornaments: each value the mean of the group's.
   *
   * Averaged from the fits themselves rather than from the clustering's coordinate vectors.
   * `generateClusters` builds a **four**-dimensional point ending in the note-off shift, so
   * reading the two `transition.*` by position takes the gradient one place short:
   * `transitionFrom` comes back as the note-off shift and `transitionTo` as `transitionFrom`,
   * mirroring every clustered crescendo (39/51.5/64 refitting as 64/51.5/39). Read by name, the
   * two cannot come apart.
   */
  private mergedDef(ornaments: FittedOrnament[], name: string): DefOf<'ornamentDef'> {
    const mean = (of: (fit: OrnamentFit) => number | undefined) => {
      const values = ornaments
        .map(({ fit }) => of(fit))
        .filter((value): value is number => value !== undefined);
      if (values.length === 0) return undefined;
      return values.reduce((sum, value) => sum + value, 0) / values.length;
    };

    const transitionFrom = mean((fit) => fit.transitionFrom);
    const transitionTo = mean((fit) => fit.transitionTo);

    // Neither the unit nor the note-off shift is a number to average. `generateClusters` keys
    // on the note-off shift with an epsilon of zero, so the group is uniform in it and the
    // first ornament speaks for all.
    const first = elementAt(ornaments, 0, 'the ornament cluster').fit;

    return this.buildDef(
      name,
      // Only if the group actually carries one. Defaulting the two ends to zero would
      // describe a ramp nobody measured.
      transitionFrom !== undefined && transitionTo !== undefined
        ? { transitionFrom, transitionTo }
        : undefined,
      this.temporalSpreadOf({
        frameStart: mean((fit) => fit.frameStart),
        frameLength: mean((fit) => fit.frameLength),
        noteOffShift: first.noteOffShift,
        frameDomain: first.frameDomain,
        // `?? 1`, not `|| 1`: an intensity of 0 is a legal value, not a missing one.
        intensity: mean((fit) => fit.intensity ?? 1),
      }),
    );
  }

  /**
   * The `<temporalSpread>` a fit describes, as the five values espressivo builds one from, or
   * nothing where it describes no roll.
   *
   * Every field a spread needs is optional on the fit, so this is the one place that says what
   * each absence means. The frame's two ends *are* the roll: an ornament with no frame is a
   * velocity ramp, and writing a `<temporalSpread>` for it would describe a roll nobody
   * measured.
   *
   * The other three have a reading when absent, and stating it says what silence would have
   * said: a fit without a unit is in ticks, a missing `@noteoff.shift` is false and a missing
   * `@intensity` is 1. `false` is also what `generateClusters` gives the shift, coding absent and
   * `false` onto one coordinate, so within a cluster the two are indistinguishable and the def
   * has to pick the one dbscan saw. {@link buildDef} leaves each out again where it holds the
   * default.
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
   * The `<ornamentDef>` a name and these two transformers make: the spread as a v3 frame, each
   * bound in the unit the fit measured it in, and every attribute that holds MPM's default left
   * out — an intensity of 1, a `false` note-off shift, a ramp starting at 0 or going nowhere.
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
   * Definitions for the ornaments that carry a ramp and no roll.
   *
   * Same shape as the framed path, one dimension shorter: sub-cluster on the gradient alone,
   * give each cluster one definition holding the mean, and leave the noise points with a
   * definition each. Without this the whole family reached the document as `@name.ref`
   * pointing at nothing — well-formed, and silent.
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

  /**
   * The definition one ornament asks for, on its own — the shape a cluster of size one gets.
   *
   * Pure: naming happens where inserting does. Stamping `ornament["name.ref"] = defName` here,
   * before the callers have decided whether to insert the definition at all, would leave every
   * skipped one naming a definition that was never written.
   */
  private asDef({ instruction, fit }: FittedOrnament): DefOf<'ornamentDef'> {
    // `transitionTo` is compared against undefined rather than tested for truth. Zero is a
    // legal end for a ramp — and it is the end of `InsertDynamicsGradient`'s own default
    // crescendo, `{ from: -1, to: 0 }` — so a truthiness test would drop the gradient from
    // every crescendo fitted by default.
    const gradient =
      fit.transitionFrom !== undefined && fit.transitionTo !== undefined
        ? { transitionFrom: fit.transitionFrom, transitionTo: fit.transitionTo }
        : undefined;

    // Named after the ornament it was made for, the way a clustered definition is named after
    // its cluster. One ornament, one definition, and an instruction id is unique in the document
    // — so this is unique too, and it makes the same document twice (issue #48).
    return this.buildDef(
      `def_${String(instruction.scope)}_${instruction.id ?? String(instruction.date)}`,
      gradient,
      this.temporalSpreadOf(fit),
    );
  }

  /** Insert the definition and point the ornament at it: two halves that must not come apart. */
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
   * Point an ornament at the definition just written for it, and record that this run is the
   * one that defined it — which is what licenses taking its provisional def away afterwards.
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
