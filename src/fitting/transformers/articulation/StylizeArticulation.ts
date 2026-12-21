import {
  type DefOf,
  ensureDefaultStyle,
  getDefinition,
  getDefinitions,
  getInstructions,
  getStyles,
  type Instruction,
  insertDefinition,
  mapOf,
  type Mpm,
  removeDefinition,
  removeInstruction,
  type Scope,
  scopesOf,
  updateInstruction,
} from '../../instructions/index';
import { Alignment, type AlignedNote } from '../../alignment';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';
import { dbscan, type IPoint } from '../../dbscan';
import { InsertArticulation, makeArticulationDef } from './InsertArticulation';
import { deriveResidual, type Residual } from '../../residual';
import { numberAt, zipWith } from 'espressivo';

type Articulation = Instruction<'articulation'>;

interface StylizeArticulationOptions extends TransformationOptions {
  volumeTolerance: number;
  relativeDurationTolerance: number;
}

/**
 * What an `<articulation>` articulates once the definition it points at has had its say.
 * `absolute` marks an absolute attribute in force, which rules it out of a shared definition.
 */
interface EffectiveArticulation {
  relativeDuration?: number;
  relativeVelocity?: number;
  absolute: boolean;
}

/**
 * Merges the articulations of a document into a few shared definitions: one `<articulationDef>`
 * per cluster of what they articulate, its members pointed at it, and the largest cluster made
 * the map's `defaultArticulation` so that its instructions can go.
 */
export class StylizeArticulation extends AbstractTransformer<StylizeArticulationOptions> {
  readonly name = 'StylizeArticulation';
  requires = [InsertArticulation];

  // [knowledge] `??`, not `||`: a tolerance of 0 asks for exact matches (issue #33).
  constructor(options?: Partial<StylizeArticulationOptions>) {
    super({
      volumeTolerance: options?.volumeTolerance ?? 0.01,
      relativeDurationTolerance: options?.relativeDurationTolerance ?? 0.2,
    });
  }

  /**
   * What an `<articulation>` actually articulates: what it says itself, and where it says
   * nothing, what the `<articulationDef>` its `@name.ref` names says on its behalf.
   */
  private effectiveOf(articulation: Articulation, mpm: Mpm): EffectiveArticulation {
    // [knowledge] Read through to the def: `InsertArticulation` states no modifier on the
    // instruction itself (issue #25).
    const def = getDefinition(mpm, 'articulationDef', articulation.nameRef);

    return {
      relativeDuration: articulation.relativeDuration ?? def?.relativeDuration,
      relativeVelocity: articulation.relativeVelocity ?? def?.relativeVelocity,
      absolute:
        (articulation.absoluteDuration ?? def?.absoluteDuration) !== undefined ||
        (articulation.absoluteDurationChange ?? def?.absoluteDurationChange) !== undefined,
    };
  }

  private findConflicts(
    withinNotes: AlignedNote[],
    clusteredArticulations: Articulation[],
    meanRelativeDuration: number,
    residual: Residual,
  ) {
    const conflictList = new Set<Articulation>();

    // [knowledge] A def without `relativeDuration` stretches nothing; a NaN mean would silently
    // disable the check below.
    if (!Number.isFinite(meanRelativeDuration)) return conflictList;

    for (const articulation of clusteredArticulations) {
      const date = articulation.date;
      let targetNotes = withinNotes.filter((n) => n.date === date);
      if (articulation.noteid) {
        // [knowledge] `@noteid` names one note, as the renderer reads it (issue #53).
        const id = articulation.noteid.replace(/^#/, '');
        targetNotes = targetNotes.filter((n) => n['xml:id'] === id);
      }

      for (const note of targetNotes) {
        // A note no `<tempo>` places can neither run into anything nor be run into.
        const tickDate = residual.of(note)?.tickDate;
        if (tickDate === undefined) continue;

        const newDuration = note.duration * meanRelativeDuration;
        const newEnd = tickDate + newDuration;
        const conflicts = withinNotes.filter((n) => {
          if (n['midi.pitch'] !== note['midi.pitch']) return false;
          const otherTickDate = residual.of(n)?.tickDate;
          if (otherTickDate === undefined) return false;

          return tickDate < otherTickDate && newEnd > otherTickDate;
        });
        if (conflicts.length > 0) {
          conflictList.add(articulation);
        }
      }
    }

    return conflictList;
  }

  /** The clusters this transformer would form over a document's articulations. */
  clustersOf(articulations: readonly Articulation[], mpm: Mpm): IPoint[] {
    return this.generateClusters(articulations.map((a) => this.effectiveOf(a, mpm)));
  }

  /**
   * Where each articulation sits on the two ratio axes as the renderer reads it (an unstated
   * ratio is 1), in the order given; undefined where an absolute duration is in force.
   */
  positionsOf(
    articulations: readonly Articulation[],
    mpm: Mpm,
  ): (readonly [number, number] | undefined)[] {
    return articulations.map((articulation) => {
      const { relativeDuration, relativeVelocity, absolute } = this.effectiveOf(articulation, mpm);
      return absolute ? undefined : [relativeDuration ?? 1, relativeVelocity ?? 1];
    });
  }

  /**
   * One point per articulation, in the same order, labelled with its cluster. An articulation
   * without both relative values, or with an absolute one in force, is returned as noise.
   */
  generateClusters(effective: EffectiveArticulation[]): IPoint[] {
    const coordinates: number[][] = [];
    const placed: number[] = [];
    effective.forEach(({ relativeDuration, relativeVelocity, absolute }, index) => {
      if (relativeDuration === undefined || relativeVelocity === undefined) return;
      if (absolute) return;
      coordinates.push([relativeDuration, relativeVelocity]);
      placed.push(index);
    });

    const points: IPoint[] = effective.map((_, index) => ({ index, value: [], label: -1 }));
    dbscan(coordinates, {
      epsilons: [this.options.relativeDurationTolerance, this.options.volumeTolerance],
    }).forEach((point, i) => {
      const index = numberAt(placed, i, 'the clustered articulations');
      points[index] = { ...point, index };
    });

    return points;
  }

  /**
   * Drops the definitions this scope's articulations pointed at before and that nothing, in any
   * scope or style, references now.
   */
  private removeMergedDefs(mpm: Mpm, scope: Scope, previouslyReferenced: Set<string>) {
    if (previouslyReferenced.size === 0) return;

    const referenced = new Set<string>();
    for (const one of scopesOf(mpm)) {
      for (const articulation of getInstructions(mpm, 'articulation', one)) {
        referenced.add(articulation.nameRef);
      }
      for (const style of getStyles(mpm, 'articulation', one)) {
        if (style.defaultArticulation !== undefined) referenced.add(style.defaultArticulation);
      }
    }

    getDefinitions(mpm, 'articulationDef', scope)
      .filter((def) => previouslyReferenced.has(def.name) && !referenced.has(def.name))
      .forEach((def) => removeDefinition(mpm, 'articulationDef', def.name, scope));
  }

  range(): undefined {
    return undefined;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    // Where each note fell under everything the MPM explains apart from articulation. Derived
    // once: it does not vary by scope.
    const residual = deriveResidual(msm, mpm, { without: ['articulation'] });

    for (const scope of scopesOf(mpm)) {
      // [knowledge] Skip a scope without an `<articulationMap>`: writing would create an empty one.
      if (!mapOf(mpm, 'articulation', scope)) continue;

      const articulations = getInstructions(mpm, 'articulation', scope);
      const effective = articulations.map((a) => this.effectiveOf(a, mpm));
      const points = this.generateClusters(effective);

      // Taken before any rewrite: only these can be orphaned by this transformer.
      const previouslyReferenced = new Set(articulations.map((a) => a.nameRef));

      const clusters: [string, IPoint[]][] = Object.entries(Object.groupBy(points, (p) => p.label))
        .filter(([label]) => label !== '-1')
        .map(([label, cluster = []]) => [label, cluster]);

      const defs = new Map<string, DefOf<'articulationDef'>>(
        clusters.map(([label, cluster]): [string, DefOf<'articulationDef'>] => {
          // Labelled points all carry both coordinates; unplaced ones are label -1.
          const relativeDuration =
            cluster.reduce((acc, p) => acc + numberAt(p.value, 0, 'an articulation point'), 0) /
            cluster.length;
          const relativeVelocity =
            cluster.reduce((acc, p) => acc + numberAt(p.value, 1, 'an articulation point'), 0) /
            cluster.length;

          return [
            label,
            makeArticulationDef(`def_${label}`, {
              relativeDuration,
              relativeVelocity,
            }),
          ];
        }),
      );

      for (const def of defs.values()) insertDefinition(mpm, 'articulationDef', def, scope);

      const labeledArticulations = zipWith(points, articulations, (point, articulation) => ({
        point,
        articulation,
      })).reduce<Record<number, Articulation[]>>((acc, { point, articulation }) => {
        if (point.label === -1) return acc;
        (acc[point.label] ??= []).push(articulation);
        return acc;
      }, {});

      const conflictList = [];
      for (const [label, cluster] of Object.entries(labeledArticulations)) {
        const meanRelativeDuration = defs.get(label)?.relativeDuration;
        if (meanRelativeDuration === undefined) continue;
        conflictList.push(
          ...this.findConflicts(msm.allNotes, cluster, meanRelativeDuration, residual),
        );
      }

      for (const { point, articulation } of zipWith(
        points,
        articulations,
        (point, articulation) => ({ point, articulation }),
      )) {
        if (conflictList.includes(articulation)) continue;
        if (point.label === -1) continue;

        // [knowledge] Remove the two values it states, or they override the cluster's def. A key
        // given as `undefined` removes the attribute.
        updateInstruction(mpm, articulation, {
          nameRef: `def_${point.label}`,
          relativeDuration: undefined,
          relativeVelocity: undefined,
        });
      }

      const bestCluster = clusters.reduce<[string, IPoint[]] | undefined>(
        (prev, curr) => (!prev || curr[1].length > prev[1].length ? curr : prev),
        undefined,
      );

      if (bestCluster) {
        const defName = `def_${bestCluster[0]}`;
        getInstructions(mpm, 'articulation', scope)
          .filter((a) => a.nameRef === defName)
          .forEach((a) => removeInstruction(mpm, a));

        ensureDefaultStyle(mpm, 'articulation', scope, { defaultArticulation: defName });
      } else if (defs.size > 0) {
        ensureDefaultStyle(mpm, 'articulation', scope);
      }

      this.removeMergedDefs(mpm, scope, previouslyReferenced);
    }
  }
}
