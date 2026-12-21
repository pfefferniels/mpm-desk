/**
 * The MPM layer: espressivo's document as a value, and the routing that puts a {@link Scope} and
 * an instruction type in front of it.
 *
 * A transformer is handed an `Mpm` cell holding espressivo's record. What this module adds is
 * functions — a scope resolved to a place, a map read back as a list of options, writes that
 * replace the cell's record, the sweep that says what a transformer just did, and the one merge
 * contract two pairs of transformers share.
 */
export * from './types';
export * from './scope';
export * from './read';
export * from './write';
export * from './styles';
export * from './ornamentDraft';
export * from './silentOrnaments';
export { accentuationTuplesOf, DEFAULT_PATTERN_LENGTH } from './convert';
