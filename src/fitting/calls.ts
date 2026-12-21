/**
 * A saved call, read as the transformer it names.
 *
 * The narrowing trusts the name: the options are typed, not validated.
 */
import type { Call } from '../model/Work';
import type { RegisteredTransformer } from './transformers/Order';

/** The name a registered transformer is saved under: its current one, never an alias. */
type TransformerName = RegisteredTransformer['name'];

/** The options the transformer saved as `N` takes. */
type OptionsOf<N extends TransformerName> = Extract<
    RegisteredTransformer,
    { name: N }
>['options'];

/** A call naming `N`, with that transformer's options. */
type CallOf<N extends TransformerName> = Call & { name: N; options: OptionsOf<N> };

/** A predicate, for `filter` and `find`, picking out the calls that name `name`. */
export const isCallOf =
    <N extends TransformerName>(name: N) =>
    (call: Call): call is CallOf<N> =>
        call.name === name;
