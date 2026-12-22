/** An ornament sign a played figure could be written as. */
export type FigureSign =
    | { name: "trill" }
    | { name: "mordent"; form: "upper" | "lower" }
    | { name: "turn" };

/** Returns the sign the figure `pitches` around `anchorPitch` reads as; a trill if none fits. */
export function signFor(pitches: readonly number[], anchorPitch: number): FigureSign {
    const upper = pitches.filter((pitch) => pitch - anchorPitch >= 1 && pitch - anchorPitch <= 2).length;
    const lower = pitches.filter((pitch) => anchorPitch - pitch >= 1 && anchorPitch - pitch <= 2).length;

    if (upper > 0 && lower > 0) return { name: "turn" };
    if (upper > 1 || lower > 1 || pitches.length >= 4) return { name: "trill" };
    if (lower === 1) return { name: "mordent", form: "lower" };
    if (upper === 1) return { name: "mordent", form: "upper" };
    return { name: "trill" };
}

/** The signs a reader may choose between, by the name the choice is stored under. */
export const SIGN_KINDS = ["trill", "mordent-upper", "mordent-lower", "turn"] as const;
export type SignKind = (typeof SIGN_KINDS)[number];

export const isSignKind = (value: unknown): value is SignKind =>
    typeof value === "string" && (SIGN_KINDS as readonly string[]).includes(value);

export const signOf = (kind: SignKind): FigureSign =>
    kind === "mordent-upper"
        ? { name: "mordent", form: "upper" }
        : kind === "mordent-lower"
          ? { name: "mordent", form: "lower" }
          : { name: kind };

export const kindOf = (sign: FigureSign): SignKind =>
    sign.name === "mordent" ? `mordent-${sign.form}` : sign.name;
