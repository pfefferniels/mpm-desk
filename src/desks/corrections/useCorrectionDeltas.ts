import { useMemo } from 'react';
import type { AlignedNote, AlignedPedal, Alignment } from '../../fitting/alignment';
import { isCallOf } from '../../fitting/calls';
import { expansion, inverseExpansion } from '../../fitting/expansion';
import type { Scope } from '../../fitting/instructions/index';
import {
    isExpansion,
    type ExpansionOptions,
    type ModifyOptions,
    type ShiftOptions,
} from '../../fitting/transformers/modification/Modify';
import { useCallSelection } from '../../hooks/CallSelection';
import type { Call } from '../../model/Work';

type Aspect = ModifyOptions['aspect'];

/** An event's value in one aspect, as the alignment has it now. */
const valueOf = (event: AlignedNote | AlignedPedal, aspect: Aspect): number =>
    aspect === 'onset'
        ? event['milliseconds.date']
        : aspect === 'duration'
          ? event['milliseconds.date.end'] - event['milliseconds.date']
          : 'velocity' in event
            ? event.velocity
            : NaN;

/** The ids of this desk's events a correction reaches, read as `Modify` reads its selector. */
const reachOf = (options: ModifyOptions, msm: Alignment, part: Scope): ReadonlySet<string> => {
    if ('noteIDs' in options && options.noteIDs) return new Set(options.noteIDs);
    if ('pedalIDs' in options && options.pedalIDs)
        return new Set(options.aspect === 'velocity' ? [] : options.pedalIDs);
    if ('from' in options && options.from !== undefined && options.to !== undefined)
        return new Set(msm.in(part).notesInRange(options.from, options.to).map((n) => n['xml:id']));

    const ids = new Set(msm.in(part).notes().map((n) => n['xml:id']));
    if (options.aspect !== 'velocity' && (options.scope ?? 'global') === 'global')
        for (const pedal of msm.pedals) ids.add(pedal['xml:id']);
    return ids;
};

/**
 * By `xml:id` of a note or pedal, how far the chain's `Modify` shifts and expansions moved each
 * event in one aspect, read off the calls (the alignment keeps no earlier value).
 *
 * An expansion's share is found by inverting its map from the current value, after taking off the
 * later shifts; one whose map does not rise throughout cannot be inverted, and the event keeps
 * only the delta of its shifts.
 *
 * @param pending a sent shift not yet in `msm`, subtracted, since its sender already draws the
 *   event at its corrected value.
 * @param unfitted the id of a sent expansion not yet in `msm`, left out until the fit answers.
 * @param stale an edited call as `msm` still has it, read in place of the edit until the fit
 *   answers.
 */
const correctionDeltas = (
    edited: readonly Call[],
    msm: Alignment,
    part: Scope,
    aspect: Aspect,
    pending?: ShiftOptions,
    unfitted?: string,
    stale?: Call,
): Map<string, number> => {
    const calls = stale ? edited.map((call) => (call.id === stale.id ? stale : call)) : edited;
    const deltas = new Map<string, number>();

    // A global call reaches every part; absent `scope` means global.
    const here = (scope: Scope | undefined) => scope === undefined || scope === 'global' || scope === part;

    const add = (id: string, change: number) => {
        const next = (deltas.get(id) ?? 0) + change;
        if (next === 0) deltas.delete(id);
        else deltas.set(id, next);
    };

    const apply = (options: ShiftOptions, sign: 1 | -1) => {
        if (options.aspect !== aspect || !here(options.scope)) return;
        for (const id of reachOf(options, msm, part)) add(id, sign * options.change);
    };

    const expansions: ExpansionOptions[] = [];
    for (const { id, options } of calls.filter(isCallOf('Modify'))) {
        if (!isExpansion(options)) apply(options, 1);
        else if (id !== unfitted && options.aspect === aspect && here(options.scope))
            expansions.push(options);
    }
    if (pending) apply(pending, -1);

    if (expansions.length === 0) return deltas;

    const reach = expansions.map((options) => reachOf(options, msm, part));
    /** The expansions that reached an event, in the order they ran. */
    const reaching = (id: string) => expansions.filter((_, k) => reach[k].has(id));

    // Where the first note is now, and how far the expansions that reached it moved it: an onset
    // is mapped from the first note's onset, as `Modify` maps it.
    let zero = 0;
    let moved = 0;
    if (aspect === 'onset') {
        const first = msm.allNotes
            .filter((note) => Number.isFinite(note['milliseconds.date']))
            .reduce<AlignedNote | undefined>(
                (earliest, note) =>
                    !earliest || note['milliseconds.date'] < earliest['milliseconds.date'] ? note : earliest,
                undefined,
            );
        if (!first) return deltas;
        zero = first['milliseconds.date'];
        moved = reaching(first['xml:id']).reduce((at, options) => expansion(options.points)?.(at) ?? at, 0);
    }

    const events = new Map<string, AlignedNote | AlignedPedal>();
    for (const note of msm.in(part).notes()) if (!events.has(note['xml:id'])) events.set(note['xml:id'], note);
    if (aspect !== 'velocity') for (const pedal of msm.pedals) events.set(pedal['xml:id'], pedal);

    for (const [id, event] of events) {
        const undo = reaching(id).reverse();
        if (undo.length === 0) continue;
        const now = valueOf(event, aspect);
        if (!Number.isFinite(now)) continue;

        let value = now - (deltas.get(id) ?? 0) - zero + moved;
        let back = true;
        for (const options of undo) {
            const inverse = inverseExpansion(options.points);
            if (!inverse) {
                back = false;
                break;
            }
            value = inverse(value);
        }
        if (!back) continue;

        const recorded = aspect === 'onset' ? value + zero - moved : value;
        const total = now - recorded;
        if (Math.abs(total) < 1e-9) deltas.delete(id);
        else deltas.set(id, total);
    }

    return deltas;
};

/** {@link correctionDeltas} over the calls the editor holds. */
export const useCorrectionDeltas = (
    msm: Alignment,
    part: Scope,
    aspect: Aspect,
    pending?: ShiftOptions,
    unfitted?: string,
    stale?: Call,
): Map<string, number> => {
    const { calls } = useCallSelection();

    return useMemo(
        () => correctionDeltas(calls, msm, part, aspect, pending, unfitted, stale),
        [calls, msm, part, aspect, pending, unfitted, stale],
    );
};
