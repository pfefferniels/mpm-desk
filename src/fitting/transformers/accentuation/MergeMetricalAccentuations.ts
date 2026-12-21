import {
  accentuationTuplesOf,
  type DefOf,
  DEFAULT_PATTERN_LENGTH,
  getDefinitions,
  getInstructions,
  insertDefinition,
  type Mpm,
  removeDefinition,
  updateInstruction,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import { AbstractTransformer, type ScopedTransformationOptions } from '../Transformer';
import { InsertMetricalAccentuation } from './InsertMetricalAccentuation';
import { elementAt } from 'espressivo';

interface MergeMetricalAccentuationsOptions extends ScopedTransformationOptions {
  names: string[];
  into: string;
}

/** One accentuation's four numbers while they are being averaged, before they are a def. */
interface MergedAccentuation {
  beat: number;
  value: number;
  transitionFrom: number;
  transitionTo: number;
}

export class MergeMetricalAccentuations extends AbstractTransformer<MergeMetricalAccentuationsOptions> {
  readonly name = 'MergeMetricalAccentuations';
  requires = [InsertMetricalAccentuation];

  constructor(options?: MergeMetricalAccentuationsOptions) {
    super(
      options || {
        names: [],
        into: '',
        scope: 'global',
      },
    );
  }

  range(): undefined {
    return undefined;
  }

  protected transform(_: Alignment, mpm: Mpm): void {
    const allDefs = getDefinitions(mpm, 'accentuationPatternDef', this.options.scope);
    if (allDefs.length <= 1) return;

    const toMerge = allDefs.filter((a) => this.options.names.includes(a.name));
    if (toMerge.length <= 1) return;

    const mergedPattern = this.mergePatterns(toMerge, this.options.into);

    // [knowledge] Remove before inserting, so that an `into` equal to a merged name survives.
    toMerge.forEach((def) =>
      removeDefinition(mpm, 'accentuationPatternDef', def.name, this.options.scope),
    );
    insertDefinition(mpm, 'accentuationPatternDef', mergedPattern, this.options.scope);

    for (const instruction of getInstructions(mpm, 'accentuationPattern', this.options.scope)) {
      if (!this.options.names.includes(instruction.accentuationPatternDefName)) continue;
      updateInstruction(mpm, instruction, { accentuationPatternDefName: this.options.into });
    }
  }

  /**
   * The running mean of the patterns' accentuations, beat by beat, as a new definition named
   * `into`. Only the first pattern's beats are kept; the others only move their values.
   */
  private mergePatterns(
    patterns: DefOf<'accentuationPatternDef'>[],
    into: string,
  ): DefOf<'accentuationPatternDef'> {
    if (patterns.length <= 1) {
      throw new Error('Cannot merge less than two patterns');
    }

    const prototype = elementAt(patterns, 0, 'the patterns to merge');
    const rest = patterns.slice(1);
    const children: MergedAccentuation[] = accentuationTuplesOf(prototype).map(
      ([beat, value, transitionFrom, transitionTo]) => ({
        beat,
        value,
        transitionFrom,
        transitionTo,
      }),
    );

    let n = 1;
    for (const pattern of rest) {
      for (const [beat, value, transitionFrom, transitionTo] of accentuationTuplesOf(pattern)) {
        const merged = children.find((a) => a.beat === beat);
        if (!merged) continue;

        merged.value = (merged.value * n + value) / (n + 1);
        merged.transitionFrom = (merged.transitionFrom * n + transitionFrom) / (n + 1);
        merged.transitionTo = (merged.transitionTo * n + transitionTo) / (n + 1);
      }
      n++;
    }

    return {
      name: into,
      length: prototype.length ?? DEFAULT_PATTERN_LENGTH,
      accentuations: children,
    };
  }
}
