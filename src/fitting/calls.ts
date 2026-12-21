/**
 * Calls typed by the transformer they name.
 *
 * The narrowing trusts the name: the options are typed, not validated.
 */
import { v4 } from 'uuid';
import type { Call } from '../model/Work';
import type { RegisteredTransformer } from './transformers/Order';

/** The name a registered transformer is saved under. */
export type TransformerName = RegisteredTransformer['name'];

/** The options the transformer saved as `N` takes. */
export type OptionsOf<N extends TransformerName> = Parameters<
    Extract<RegisteredTransformer, { name: N }>['run']
>[0];

/** A call naming `N`, with that transformer's options. */
export type CallOf<N extends TransformerName> = Call & { name: N; options: OptionsOf<N> };

/** A new call of `name`, under a fresh id. */
export const call = <N extends TransformerName>(name: N, options: OptionsOf<N>): CallOf<N> => ({
    id: v4(),
    name,
    // A work file holds options as a record; an options interface has no index signature.
    options: options as OptionsOf<N> & Call['options'],
});

/** A predicate, for `filter` and `find`, picking out the calls that name `name`. */
export const isCallOf =
    <N extends TransformerName>(name: N) =>
    (call: Call): call is CallOf<N> =>
        call.name === name;
