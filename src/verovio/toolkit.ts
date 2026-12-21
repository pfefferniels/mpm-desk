import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import type { VerovioOptions } from 'verovio';

/**
 * Options of the vendored verovio fork, which can lay a score out along a `<recording>`'s time.
 * `@types/verovio` lacks them; see `vendor/verovio/README.md`.
 */
export interface PerformanceOptions {
    /** Take the position of each note from `<performance>` rather than from its duration */
    performanceAlignment?: boolean;
    /** The `<recording>` to lay out: a 1-based index, an `@xml:id` or a `@source` */
    performanceRecording?: string;
    /** The width given to one second of performed time, in MEI units */
    performanceScale?: number;
    /** The performed duration of one system in seconds; 0 puts everything on one system */
    performanceSystemDuration?: number;
    /** Cut systems by the clock, or only at barlines. Check `supportsOption` first. */
    performanceBreaks?: 'time' | 'measure';
    /** What to do with notes the recording has no `<when>` for */
    performanceUnmatched?: 'mark' | 'plain' | 'hide';
    /** Render the velocity of each note as ink density */
    performanceVelocityOpacity?: boolean;
    /** The velocity rendered faintest, or -1 to take it from the recording */
    performanceVelocityMin?: number;
    /** The velocity rendered fully opaque, or -1 to take it from the recording */
    performanceVelocityMax?: number;
    /** Draw a ruler of the performed time below each system */
    performanceRuler?: boolean;
    /** The spacing of the ruler ticks, in seconds */
    performanceRulerInterval?: number;
}

export type ScoreOptions = VerovioOptions & PerformanceOptions;

/** The MEI units given to one second of performed time, where every zoom starts. */
export const DEFAULT_PERFORMANCE_SCALE = 16;

/**
 * How a score is drawn unless a desk asks for something else: the notated layout, with nothing
 * of the performance painted onto the notes.
 */
// [knowledge] Keep the fork's note painting (velocity opacity, unmatched `mark`) out of these
// defaults: it writes on the `<g>` that desks colour by part.
export const defaultOptions: ScoreOptions = {
    adjustPageHeight: true,
    header: 'none',
    scale: 70,
    pageMarginBottom: 50,
    pageMarginRight: 50,
    // Needed for `data-id` (the raw `xml:id`) and the `data-perf-*` attributes.
    svgHtml5: true,
    svgAdditionalAttribute: [
        // As `data-n` on the `.staff`, `.layer` and `.measure` groups around a note.
        'staff@n',
        'layer@n',
        'measure@n',
        // Read back by the alignment desk's overlays; the accidental may be notated or implied.
        'note@pname',
        'note@oct',
        'note@accid',
        'note@accid.ges',
    ],
    // Engraves the played reading of an `<app>`, everywhere a score is shown.
    appXPathQuery: ['./rdg[contains(@source, "performance")]'],
    performanceAlignment: false,
    performanceScale: DEFAULT_PERFORMANCE_SCALE,
    performanceSystemDuration: 10,
    performanceUnmatched: 'plain',
    performanceVelocityOpacity: false,
    performanceRuler: false,
};

/**
 * The overrides that lay a score out along a recording rather than along notated durations.
 *
 * Measure anything drawn into that layout with `unitsPerSecond` of the same options.
 */
export const performedOptions: Partial<ScoreOptions> = {
    performanceAlignment: true,
    adjustPageWidth: true,
    pageMarginBottom: 150,
    pageMarginRight: 100,
    performanceUnmatched: 'mark',
    performanceVelocityOpacity: true,
    performanceRuler: true,
};

/** The WebAssembly module, instantiated once and shared; a toolkit on it is cheap. */
let modulePromise: ReturnType<typeof createVerovioModule> | undefined;

export async function loadVerovio(): Promise<VerovioToolkit> {
    modulePromise ??= createVerovioModule();
    return new VerovioToolkit(await modulePromise);
}

/** Whether the loaded toolkit knows an option, which an older build would silently ignore. */
export function supportsOption(toolkit: VerovioToolkit, name: string): boolean {
    const { groups } = toolkit.getAvailableOptions();
    return Object.values(groups).some((group) => name in group.options);
}

/** Renders the performance: the engraving laid out along a `<recording>`'s time. */
export function renderPerformance(
    toolkit: VerovioToolkit,
    mei: string,
    options?: Partial<ScoreOptions>,
): string[] {
    return renderScore(toolkit, mei, { ...performedOptions, ...options });
}

/** Renders the score: one SVG per page, in the order they are laid out. */
export function renderScore(
    toolkit: VerovioToolkit,
    mei: string,
    options?: Partial<ScoreOptions>,
): string[] {
    // `setOptions` only adds, so a previous render's options would linger.
    toolkit.resetOptions();
    toolkit.setOptions({ ...defaultOptions, ...options });
    if (!toolkit.loadData(mei)) {
        throw new Error('Verovio could not read the MEI');
    }

    const pages: string[] = [];
    for (let page = 1; page <= toolkit.getPageCount(); page++) {
        pages.push(toolkit.renderToSVG(page));
    }
    return pages;
}

/** How many MEI units one second of performed time covers in a performed layout. */
export function unitsPerSecond(options?: Partial<ScoreOptions>): number {
    const { performanceScale = DEFAULT_PERFORMANCE_SCALE, unit = 9 } = {
        ...defaultOptions,
        ...options,
    };
    return performanceScale * unit * 10;
}

/** The distance between two staff lines, in the units the SVG is drawn in. */
export function staffSpace(options?: Partial<ScoreOptions>): number {
    const { unit = 9 } = { ...defaultOptions, ...options };
    return unit * 20;
}
