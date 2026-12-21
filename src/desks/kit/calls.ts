import { isCallOf, type CallOf, type OptionsOf, type TransformerName } from '../../fitting/calls';
import { useCallSelection } from '../../hooks/CallSelection';
import type { Call } from '../../model/Work';

/** Whether a call's options make it the desk's own; every call of the name, where absent. */
type Mine<N extends TransformerName> = (options: OptionsOf<N>) => boolean;

/** The calls in `calls` naming `name` whose options are `mine`, in chain order. */
export const callsOf = <N extends TransformerName>(
    calls: readonly Call[],
    name: N,
    mine: Mine<N> = () => true,
): CallOf<N>[] => calls.filter(isCallOf(name)).filter((call) => mine(call.options));

/**
 * The call of the chain that a desk's Insert and Remove act on, where it holds one: the first
 * naming `name` whose options are `mine`.
 */
export const useOwnCall = <N extends TransformerName>(name: N, mine?: Mine<N>): CallOf<N> | undefined =>
    callsOf(useCallSelection().calls, name, mine)[0];
