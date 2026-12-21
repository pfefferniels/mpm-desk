/**
 * Which `<ornament>`s the renderer passes over.
 *
 * An ornament carries no performance data of its own. The roll and the ramp live on the
 * `<ornamentDef>` its `@name.ref` points at, so an ornament whose reference reaches no definition
 * is well-formed, plainly visible in the markup, and silent. That is the state the fitters leave
 * their ornaments in: `InsertTemporalSpread` and `InsertDynamicsGradient` point each at a
 * provisional def of its own (see `ornamentFit.ts`) that no `<style>` puts in scope, and
 * `StylizeOrnamentation` is what turns those into shared definitions, in scope, and repoints the
 * ornaments at them. Until it has run, an arpeggiation desk shows a fit that changes
 * nothing in the sound.
 */
import { findStyleDef, globalEnvironmentOf, ORNAMENTATION_STYLE } from 'espressivo';
import { datedEntriesOf, getInstructions } from './read';
import { environmentOf, type Mpm, performanceOf, scopesOf } from './scope';
import { mapNames, type Instruction, type Scope } from './types';

/**
 * The ornaments in scope that reach no definition, in date order.
 *
 * Resolution takes three steps, as the renderer takes them: a `@name.ref`, the `<style>` switch
 * in force at the ornament's position, and an `<ornamentDef>` of that name in the style that
 * switch names — the part's own `ornamentationStyles` first, wholesale, then the global one.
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
