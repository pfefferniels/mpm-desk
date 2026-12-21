/**
 * `<style>` switches and the `<styleDef>`s they name.
 *
 * The convention is this module's: one `<styleDef>` per collection, named
 * {@link DEFAULT_STYLE_NAME}, and one `<style date="0">` switch per map that names it.
 */
import {
  insertDef,
  ornamentDefinitionOf,
  removeDef,
  type AccentuationTuple,
  type NamedDefRecord,
  type OrnamentDefinition,
  type StyleSwitchRecord,
} from 'espressivo';
import { datedEntriesOf } from './read';
import { nodeOf, plain } from './record';
import {
  environmentOf,
  ensurePerformance,
  mapOf,
  type Mpm,
  placeOf,
  scopesOf,
  unwrap,
} from './scope';
import {
  DEFAULT_STYLE_NAME,
  type DefNodeOf,
  type DefOf,
  type DefinitionType,
  type InstructionType,
  type Scope,
  type Style,
  styleCollections,
} from './types';
import { insertNode, replaceNode } from './write';

const switchesOf = (mpm: Mpm, kind: InstructionType, scope: Scope): StyleSwitchRecord[] => {
  const map = mapOf(mpm, kind, scope);
  if (!map) return [];
  return datedEntriesOf(map)
    .map(({ node }) => node)
    .filter((node): node is StyleSwitchRecord => node.kind === 'style');
};

const styleOf = (node: StyleSwitchRecord): Style => ({ id: '', date: 0, nameRef: '', ...plain(node) });

/**
 * Add a `<style>` switch to an instruction map.
 *
 * It goes in *before* anything else at its date, so the style is in force for the instructions
 * that share it. Appended to the end of the map regardless of date, a switch leaves the
 * renderer's backwards scan for the style in force finding nothing, and every `@name.ref` in that
 * map unresolvable.
 */
export const insertStyle = (mpm: Mpm, style: Style, kind: InstructionType, scope: Scope): Style => {
  const node = nodeOf('style', style);
  insertNode(mpm, kind, scope, node);
  return styleOf(node);
};

/**
 * The `<style date="0">` switch that puts this module's own `<styleDef>` in scope for a map,
 * creating it only if the map has none.
 *
 * A `<style>` switch is what makes a `@name.ref` resolvable: without one in the map, the
 * renderer's backwards scan finds no style and every definition the header holds is unreachable.
 * Six transformers need one, and having each write the same literal itself is a latent duplicate,
 * since nothing deduplicates a switch. Asking for the switch rather than inserting one makes that
 * unrepresentable, and lets the second caller amend what the first wrote instead of shadowing it.
 *
 * @param extras fields to set on the switch, whether it was just created or already there.
 * `defaultArticulation` is the only one any caller has ever needed.
 */
export const ensureDefaultStyle = (
  mpm: Mpm,
  kind: InstructionType,
  scope: Scope,
  extras: Pick<Style, 'defaultArticulation'> = {},
): Style => {
  const existing = switchesOf(mpm, kind, scope).find(
    (node) => node.date === 0 && node.nameRef === DEFAULT_STYLE_NAME,
  );
  if (!existing) {
    // One switch per map, at date 0, so the map it is in names it (issue #48).
    const id = `style_${kind}_${String(scope)}`;
    return insertStyle(mpm, { id, date: 0, nameRef: DEFAULT_STYLE_NAME, ...extras }, kind, scope);
  }
  if (extras.defaultArticulation === undefined) return styleOf(existing);
  const amended = { ...existing, defaultArticulation: extras.defaultArticulation };
  replaceNode(mpm, existing, amended);
  return styleOf(amended);
};

/** The `<style>` switches of a map, in date order. */
export const getStyles = (mpm: Mpm, kind: InstructionType, scope: Scope): Style[] =>
  switchesOf(mpm, kind, scope).map(styleOf);

/** The definitions of a kind a scope's header holds, in document order. */
const definitionsIn = <T extends DefinitionType>(
  mpm: Mpm,
  kind: T,
  scope: Scope,
): DefNodeOf<T>[] => {
  const collection = environmentOf(mpm.record, scope)?.styleCollections.get(styleCollections[kind]);
  return (collection?.styleDefs ?? []).flatMap((styleDef) =>
    styleDef.defs.filter((def): def is DefNodeOf<T> => def.kind === kind),
  );
};

const defOf = <T extends DefinitionType>(node: DefNodeOf<T>): DefOf<T> =>
  ({ name: '', ...plain(node) }) as DefOf<T>;

/**
 * Put a definition into the `<styleDef>` of its collection, replacing any of the same name: the
 * old one goes, and the new one is appended, as meico's `addDef` replaces one.
 */
export const insertDefinition = <T extends DefinitionType>(
  mpm: Mpm,
  kind: T,
  definition: DefOf<T>,
  scope: Scope,
): void => {
  ensurePerformance(mpm);
  if (getDefinitions(mpm, kind, scope).some((def) => def.name === definition.name)) {
    removeDefinition(mpm, kind, definition.name, scope);
  }
  mpm.record = unwrap(
    insertDef(
      mpm.record,
      placeOf(scope, true),
      styleCollections[kind],
      DEFAULT_STYLE_NAME,
      nodeOf(kind, definition) as NamedDefRecord,
    ),
  );
};

/** The definitions of a kind, in a scope or in every one. */
export const getDefinitions = <T extends DefinitionType>(
  mpm: Mpm,
  kind: T,
  scope?: Scope,
): DefOf<T>[] =>
  (scope !== undefined ? [scope] : scopesOf(mpm)).flatMap((one) =>
    definitionsIn(mpm, kind, one).map(defOf),
  );

/** The first definition of this kind with this name, in any scope. */
export const getDefinition = <T extends DefinitionType>(
  mpm: Mpm,
  kind: T,
  name: string,
): DefOf<T> | null => getDefinitions(mpm, kind).find((def) => def.name === name) ?? null;

/**
 * The `<ornamentDef>` of this name, in any scope, as the renderer reads it: its frame, intensity,
 * note-off shift and ramp resolved, every absence read as MPM reads it.
 */
export const ornamentDefinition = (mpm: Mpm, name: string): OrnamentDefinition | null => {
  for (const scope of scopesOf(mpm)) {
    const def = definitionsIn(mpm, 'ornamentDef', scope).find((one) => one.name === name);
    if (def) return ornamentDefinitionOf(def);
  }
  return null;
};

/** Remove the definition of this name from the `<styleDef>` of its collection in a scope. */
export const removeDefinition = (
  mpm: Mpm,
  kind: DefinitionType,
  name: string,
  scope: Scope,
): void => {
  mpm.record = unwrap(
    removeDef(mpm.record, placeOf(scope, false), styleCollections[kind], DEFAULT_STYLE_NAME, name),
  );
};

/** MPM's `@length` on an `<accentuationPatternDef>` that states none, in beats. */
export const DEFAULT_PATTERN_LENGTH = 4;

/**
 * A pattern's accentuations as the renderer reads them: by beat, each with its value and the two
 * ends of its transition — `@transition.from` the value where absent, `@transition.to` the
 * `@transition.from` where absent.
 */
export const accentuationTuplesOf = (def: DefOf<'accentuationPatternDef'>): AccentuationTuple[] =>
  (def.accentuations ?? []).flatMap(({ beat, value = 0, transitionFrom, transitionTo }) => {
    if (beat === undefined) return [];
    const from = transitionFrom ?? value;
    return [[beat, value, from, transitionTo ?? from] satisfies AccentuationTuple];
  })
    .sort((a, b) => a[0] - b[0]);
