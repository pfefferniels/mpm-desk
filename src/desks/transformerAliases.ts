import { correspondingDesks } from './DeskSwitch';

// [knowledge] A `Map`, not an object literal: a call named after an `Object.prototype` member
// must not read back an inherited function.
/** Maps the saved name of a call that another transformer's desk serves to that transformer. */
export const TRANSFORMER_ALIASES: ReadonlyMap<string, string> = new Map([
    ['TranslatePhysicalTimeToTicks', 'InsertTempo'],
    ['CorrectPedal', 'Modify'],
    ['CombineAdjacentRubatos', 'InsertRubato'],
    ['MergeMetricalAccentuations', 'InsertMetricalAccentuation'],
    ['MakeDefaultArticulation', 'InsertArticulation'],
]);

// [knowledge] Here rather than in `App`, so that `DeskSwitch.test.ts` can check every transformer.
/**
 * The registry key of the desk a call was made on, or `undefined` where no desk makes it, or
 * only an edit-only one does and `editable` is false.
 */
export const deskOfCall = (name: string, editable: boolean): string | undefined => {
    const claimed = TRANSFORMER_ALIASES.get(name) ?? name;
    const entry = correspondingDesks.find(
        ({ transformerName, editOnly }) => transformerName === claimed && (editable || !editOnly),
    );
    return entry && (entry.displayName ?? entry.aspect);
};
