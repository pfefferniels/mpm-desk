/** Which `<ornament>`s the renderer passes over. */
import { findStyleDef, globalEnvironmentOf, ORNAMENTATION_STYLE } from 'espressivo';
import { datedEntriesOf, getInstructions } from './read';
import { environmentOf, type Mpm, performanceOf, scopesOf } from './scope';
import { mapNames, type Instruction, type Scope } from './types';

/**
 * The ornaments in scope that reach no definition, in date order, resolved as the renderer
 * resolves them: `@name.ref`, the `<style>` switch in force, then the part's styles before the
 * global ones.
 *
 * @param scope the part to ask about; the whole document if omitted
 */
export const silentOrnaments = (mpm: Mpm, scope?: Scope): Instruction<'ornament'>[] => {
  const performance = performanceOf(mpm.record);
  if (!performance) return [];
  const global = globalEnvironmentOf(performance);
  const scopes: Scope[] = scope !== undefined ? [scope] : scopesOf(mpm);

  return scopes.flatMap((one) => {
    const environment = environmentOf(mpm.record, one);
    const map = environment?.maps.get(mapNames.ornament);
    if (!environment || !map) return [];

    // The style in force at each ornament: the nearest switch at or before it.
    const styleOf = new Map<unknown, string | null>();
    let style: string | null = null;
    for (const { node } of datedEntriesOf(map)) {
      if (node.kind === 'style') style = node.nameRef;
      else if (node.kind === 'ornament') styleOf.set(node.id ?? node.ref, style);
    }

    return getInstructions(mpm, 'ornament', one).filter((ornament) => {
      const styleDef = findStyleDef(
        ORNAMENTATION_STYLE,
        styleOf.get(ornament.key) ?? null,
        environment,
        global,
      )?.styleDef;
      return !styleDef?.defs.some(
        (def) => def.kind === 'ornamentDef' && def.name === ornament.nameRef,
      );
    });
  });
};
