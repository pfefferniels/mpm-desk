import { readableChildren } from "../score/accidentals";

/**
 * A copy of the score with every `<app>` settled to the reading verovio takes
 * (`readableChildren`); the score unchanged where it has no `<app>` or does not parse.
 */
// [knowledge] Settle readings before conversion: espressivo's converter takes the `<lem>` or the
// first `<rdg>`, which is the source's, and would drop the notes the performer added.
export function performanceReading(mei: string): string {
    if (!mei.includes("<app")) return mei;

    const doc = new DOMParser().parseFromString(mei, "application/xml");
    if (doc.querySelector("parsererror")) return mei;

    // Innermost first, so that a reading holding another `<app>` is settled before it is moved
    const apps = [...doc.querySelectorAll("app")].reverse();
    for (const app of apps) {
        const parent = app.parentNode;
        if (!parent) continue;
        for (const reading of readableChildren(app)) {
            for (const child of [...reading.childNodes]) parent.insertBefore(child, app);
        }
        parent.removeChild(app);
    }

    return new XMLSerializer().serializeToString(doc);
}
