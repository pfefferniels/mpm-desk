import {
  ensureDefaultStyle,
  getInstructions,
  insertDefinition,
  Mpm,
} from '../../instructions/index';
import { Alignment, type AlignedNote } from '../../alignment';
import { AbstractTransformer, type ScopedTransformationOptions } from '../Transformer';
import { TranslatePhysicalTimeToTicks } from '../tempo/index';
import { deriveResidual } from '../../residual';
import { makeArticulationDef } from './InsertArticulation';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface MakeDefaultArticulationOptions extends ScopedTransformationOptions {}

/** Writes the scope's default articulation, fitted to the notes no `<articulation>` covers. */
export class MakeDefaultArticulation extends AbstractTransformer<MakeDefaultArticulationOptions> {
  readonly name = 'MakeDefaultArticulation';
  requires = [TranslatePhysicalTimeToTicks];

  constructor(options?: MakeDefaultArticulationOptions) {
    super(
      options || {
        scope: 'global',
      },
    );
  }

  range(): undefined {
    return undefined;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    // [knowledge] Take the notes from this call's scope only, or a part's default averages in
    // the other parts' notes (issue #44).
    const notes: AlignedNote[] = msm.in(this.options.scope).notes();
    for (const articulation of getInstructions(mpm, 'articulation', this.options.scope)) {
      if (articulation.noteid) {
        // [knowledge] One note reference, as the renderer reads it, not a list (issue #53).
        const noteId = articulation.noteid.slice(1);
        const toDelete = notes.findIndex((n) => n['xml:id'] === noteId);
        if (toDelete !== -1) {
          notes.splice(toDelete, 1);
        }
      } else {
        // An <articulation> without @noteid applies to every note at its date.
        for (const note of msm.in(this.options.scope).notesAtDate(articulation.date)) {
          const toDelete = notes.indexOf(note);
          if (toDelete !== -1) {
            notes.splice(toDelete, 1);
          }
        }
      }
    }

    if (notes.length === 0) return;

    // [knowledge] Hold articulation out, including any earlier default this call replaces, or
    // the default is measured against itself.
    const residual = deriveResidual(msm, mpm, { without: ['articulation'] });

    // [knowledge] Reject undefined and non-finite ratios explicitly: a grace note's zero duration
    // gives Infinity, and an empty list gives a NaN mean.
    const relativeDurations = notes
      .map((note) => {
        const tickDuration = residual.of(note)?.tickDuration;
        if (tickDuration === undefined || note.duration === 0) return undefined;
        return tickDuration / note.duration;
      })
      .filter((ratio): ratio is number => ratio !== undefined && Number.isFinite(ratio));

    if (relativeDurations.length === 0) return;

    const mean = relativeDurations.reduce((acc, curr) => acc + curr, 0) / relativeDurations.length;

    const def = makeArticulationDef('default articulation', { relativeDuration: mean });
    insertDefinition(mpm, 'articulationDef', def, this.options.scope);

    ensureDefaultStyle(mpm, 'articulation', this.options.scope, {
      defaultArticulation: def.name,
    });
  }
}
