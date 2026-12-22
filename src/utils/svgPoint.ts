/** A client point in an SVG's own user coordinates, or `null` where it has no screen CTM. */
export const svgPoint = (
    svg: SVGSVGElement,
    clientX: number,
    clientY: number,
): { x: number; y: number } | null => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;

    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const transformed = point.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
};

/**
 * How many user units one screen pixel is worth, horizontally; `fallback` where the SVG has no
 * screen CTM or no horizontal scale.
 */
export const svgUnitsPerPixel = (svg: SVGSVGElement, fallback = 1.5): number => {
    const ctm = svg.getScreenCTM();
    if (!ctm || ctm.a === 0) return fallback;
    return 1 / ctm.a;
};
