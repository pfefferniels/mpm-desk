/**
 * A take's analysis past its inversion: the body's tracks (`inversion.ts`) read as movements
 * (`movements.ts`), and those against the roll (`reading.ts`).
 */
import type { Inversion } from './inversion';
import { movementsOf, type MovementOptions, type Movements } from './movements';
import { read, type Reading, type ReadingOptions, type TakeTiming } from './reading';
import type { Roll } from './roll';

interface TakeReading {
    readonly movements: Movements;
    readonly reading: Reading;
}

/** An inverted take's movements, read against the roll. */
export function readTake(
    inversion: Pick<Inversion, 'tracks' | 'voiced'>,
    roll: Roll,
    timing: TakeTiming,
    options: { readonly movements?: MovementOptions; readonly reading?: ReadingOptions } = {},
): TakeReading {
    const movements = movementsOf(inversion.tracks, inversion.voiced, options.movements);
    return { movements, reading: read(roll, timing, movements, options.reading) };
}
