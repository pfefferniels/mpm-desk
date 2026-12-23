/* eslint-disable react-hooks/refs -- deliberate, and the only file that may; see below. */
import { useRef } from "react";

/**
 * A ref that always holds the latest `value`, written during render. Read `.current` outside
 * render only: in event handlers, effects or getters.
 */
// [knowledge] The one file allowed to write a ref during render: stable callbacks read the current
// value through it, and one file keeps the exception reviewable.
export function useLatest<T>(value: T) {
    const ref = useRef(value);
    ref.current = value;
    return ref;
}
