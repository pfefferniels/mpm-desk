/**
 * `<style>` switches and the `<styleDef>`s they name.
 *
 * The convention is this module's: one `<styleDef>` per collection, named
 * {@link DEFAULT_STYLE_NAME}, and one `<style date="0">` switch per map that names it.
 */
import {
  insertDef,
  removeDef,
  type AccentuationPatternDefRecord,
  type ArticulationDefRecord,
  type DefRecord,
  type NamedDefRecord,
  type OrnamentDefRecord,
  type StyleSwitchRecord,
} from 'espressivo';
import {
  accentuationPatternDefOf,
  accentuationPatternDefRecord,
  articulationDefOf,
  articulationDefRecord,
  ornamentDefOf,
  ornamentDefRecord,
  styleOf,
  styleRecord,
} from './convert';
import { datedEntriesOf } from './read';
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
  type DefOf,
  type DefinitionType,
  type InstructionType,
  type Scope,
  type Style,
  styleCollections,
} from './types';
import { insertNode, replaceNode } from './write';

/** How each definition type is written and read. */
const DEFINITIONS: {
  readonly [T in DefinitionType]: {
    readonly toRecord: (def: DefOf<T>) => NamedDefRecord;
    readonly fromRecord: (record: DefRecordOf<T>) => DefOf<T>;
  };
} = {
  articulationDef: { toRecord: articulationDefRecord, fromRecord: articulationDefOf },
  ornamentDef: { toRecord: ornamentDefRecord, fromRecord: ornamentDefOf },
  accentuationPatternDef: {
    toRecord: accentuationPatternDefRecord,
    fromRecord: accentuationPatternDefOf,
  },
};

interface DefRecordOfType {
  articulationDef: ArticulationDefRecord;
  ornamentDef: OrnamentDefRecord;
  accentuationPatternDef: AccentuationPatternDefRecord;
}
type DefRecordOf<T extends DefinitionType> = DefRecordOfType[T];

const isDefOf = <T extends DefinitionType>(type: T, def: DefRecord): def is DefRecordOf<T> =>
  def.kind === type;

/** The `<style>` switches of a map, in date order. */
const switchesOf = (mpm: Mpm, instructionType: InstructionType, scope: Scope) => {
  const map = mapOf(mpm, instructionType, scope);
  if (!map) return [];
  return datedEntriesOf(map)
    .map(({ node }) => node)
    .filter((node): node is StyleSwitchRecord => node.kind === 'style');
};

/**
 * Add a `<style>` switch to an instruction map.
 *
 * It goes in *before* anything else at its date, so the style is in force for the instructions
 * that share it. Appended to the end of the map regardless of date, a switch leaves the
 * renderer's backwards scan for the style in force finding nothing, and every `@name.ref` in that
 * map unresolvable.
 */
export const insertStyle = (
  mpm: Mpm,
  style: Style,
  instructionType: InstructionType,
  scope: Scope,
): Style => {
  const node = styleRecord(style);
  insertNode(mpm, instructionType, scope, node);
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
  instructionType: InstructionType,
  scope: Scope,
  extras: Pick<Style, 'defaultArticulation'> = {},
): Style => {
  const existing = switchesOf(mpm, instructionType, scope).find(
    (node) => node.date === 0 && node.nameRef === DEFAULT_STYLE_NAME,
  );

  if (!existing) {
    return insertStyle(
      mpm,
      {
        // One switch per map, at date 0, so the map it is in names it (issue #48).
        'xml:id': `style_${instructionType}_${String(scope)}`,
        date: 0,
        'name.ref': DEFAULT_STYLE_NAME,
        ...extras,
      },
      instructionType,
      scope,
    );
  }

  if (extras.defaultArticulation === undefined) return styleOf(existing);
  const amended: StyleSwitchRecord = {
    ...existing,
    defaultArticulation: extras.defaultArticulation,
  };
  replaceNode(mpm, existing, amended);
  return styleOf(amended);
};

export const getStyles = (mpm: Mpm, instructionType: InstructionType, scope: Scope): Style[] =>
  switchesOf(mpm, instructionType, scope).map(styleOf);

/** The definitions of a type a scope's header holds, in document order. */
const definitionsIn = <T extends DefinitionType>(
  mpm: Mpm,
  type: T,
  scope: Scope,
): DefRecordOf<T>[] => {
  const collection = environmentOf(mpm.record, scope)?.styleCollections.get(styleCollections[type]);
  if (!collection) return [];
  return collection.styleDefs.flatMap((styleDef) =>
    styleDef.defs.filter((def): def is DefRecordOf<T> => isDefOf(type, def)),
  );
};

/**
 * Put a definition into the `<styleDef>` of its collection, replacing any of the same name: the
 * old one goes, and the new one is appended, as meico's `addDef` replaces one.
 */
export const insertDefinition = <T extends DefinitionType>(
  mpm: Mpm,
  type: T,
  definition: DefOf<T>,
  scope: Scope,
): void => {
  ensurePerformance(mpm);
  if (definitionsIn(mpm, type, scope).some((def) => def.name === definition.name)) {
    removeDefinition(mpm, type, definition.name, scope);
  }
  mpm.record = unwrap(
    insertDef(
      mpm.record,
      placeOf(scope, true),
      styleCollections[type],
      DEFAULT_STYLE_NAME,
      DEFINITIONS[type].toRecord(definition),
    ),
  );
};

export const getDefinitions = <T extends DefinitionType>(
  mpm: Mpm,
  type: T,
  scope?: Scope,
): DefOf<T>[] => {
  const scopes: Scope[] = scope !== undefined ? [scope] : scopesOf(mpm);
  const { fromRecord } = DEFINITIONS[type];
  return scopes.flatMap((one) => definitionsIn(mpm, type, one).map((def) => fromRecord(def)));
};

/** The first definition of this type with this name, in any scope. */
export const getDefinition = <T extends DefinitionType>(
  mpm: Mpm,
  type: T,
  name: string,
): DefOf<T> | null => getDefinitions(mpm, type).find((def) => def.name === name) ?? null;

/** Remove the definition of this name from the `<styleDef>` of its collection in a scope. */
export const removeDefinition = <T extends DefinitionType>(
  mpm: Mpm,
  type: T,
  name: string,
  scope: Scope,
): void => {
  mpm.record = unwrap(
    removeDef(mpm.record, placeOf(scope, false), styleCollections[type], DEFAULT_STYLE_NAME, name),
  );
};
