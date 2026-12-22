/** Tier 0: what every fitted MPM must satisfy regardless of how well it fits. */
import { Builder, type Element } from 'espressivo';
import { allChildElements, descendantElements } from 'espressivo';

const MAP_DEFINITIONS: Record<string, string> = {
  articulationMap: 'articulationDef',
  metricalAccentuationMap: 'accentuationPatternDef',
  ornamentationMap: 'ornamentDef',
};

/** Instruction elements whose `transition.to` needs a successor to render as a transition. */
const TRANSITIONING = new Set(['tempo', 'dynamics', 'movement']);

interface Violation {
  check: string;
  detail: string;
}

/** Every element of the document, root first, in document order. */
const parse = (xml: string): Element[] => {
  let root: Element;
  try {
    root = new Builder().build(xml).getRootElement();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`MPM is not well-formed XML: ${reason}`);
  }
  return [root, ...descendantElements(root, () => true)];
};

/**
 * Every attribute of `element`, in document order, namespace declarations included. Only for an
 * element read by the parser: one espressivo built carries none on its node.
 */
const attributesOf = (element: Element) => {
  const parsed = element.getDomNode() as unknown as {
    attributes: ArrayLike<{ name: string; value: string }>;
  };
  return Array.from(parsed.attributes);
};

export const findViolations = (xml: string): Violation[] => {
  const all = parse(xml);
  const violations: Violation[] = [];

  // Ids are unique.
  const seen = new Set<string>();
  for (const element of all) {
    const id = element.getAttributeValue('xml:id');
    if (!id) continue;
    if (seen.has(id)) {
      violations.push({ check: 'unique xml:id', detail: `${id} is used more than once (#30)` });
    }
    seen.add(id);
  }

  // Every attribute value is a value.
  for (const element of all) {
    for (const attribute of attributesOf(element)) {
      const value = attribute.value;
      if (
        value === '' ||
        value === 'undefined' ||
        value === 'null' ||
        value === 'NaN' ||
        value === 'Infinity' ||
        value === '-Infinity'
      ) {
        violations.push({
          check: 'attribute values are values',
          detail: `<${element.getLocalName()} ${attribute.name}="${value}">`,
        });
      }
    }
  }

  // Every @name.ref resolves.
  const elementsNamed = (elementName: string) =>
    all.filter((element) => element.getLocalName() === elementName);

  const definedNames = (elementName: string) =>
    new Set(
      elementsNamed(elementName)
        .map((definition) => definition.getAttributeValue('name'))
        .filter((name): name is string => !!name),
    );

  const styleDefNames = definedNames('styleDef');

  for (const [mapName, definitionName] of Object.entries(MAP_DEFINITIONS)) {
    const maps = elementsNamed(mapName);
    if (maps.length === 0) continue;
    const available = definedNames(definitionName);

    for (const map of maps) {
      const children = allChildElements(map);
      const styles = children.filter((child) => child.getLocalName() === 'style');

      // Without a <style> switch no @name.ref in the map resolves
      const referencing = children.filter(
        (child) => child.getLocalName() !== 'style' && child.getAttributeValue('name.ref') !== null,
      );
      if (referencing.length > 0 && styles.length === 0) {
        violations.push({
          check: 'a map that references definitions switches to a style',
          detail: `${mapName} has ${referencing.length} @name.ref but no <style>`,
        });
      }

      for (const style of styles) {
        const reference = style.getAttributeValue('name.ref');
        if (reference && !styleDefNames.has(reference)) {
          violations.push({
            check: '@name.ref resolves',
            detail: `<style name.ref="${reference}"> in ${mapName} names no <styleDef>`,
          });
        }
        const fallback = style.getAttributeValue('defaultArticulation');
        if (fallback && !available.has(fallback)) {
          violations.push({
            check: '@name.ref resolves',
            detail: `defaultArticulation="${fallback}" names no <${definitionName}> (#44)`,
          });
        }
      }

      for (const instruction of referencing) {
        const reference = instruction.getAttributeValue('name.ref')!;
        if (!available.has(reference)) {
          violations.push({
            check: '@name.ref resolves',
            detail: `<${instruction.getLocalName()} name.ref="${reference}"> names no <${definitionName}> (#28)`,
          });
        }
      }

      // One style switch per date.
      const dates = styles.map((style) => style.getAttributeValue('date') ?? '0');
      const duplicated = dates.filter((date, index) => dates.indexOf(date) !== index);
      if (duplicated.length > 0) {
        violations.push({
          check: 'one <style> per date',
          detail: `${mapName} switches style twice at date ${duplicated[0]}`,
        });
      }
    }
  }

  // No transition without a successor.
  for (const map of all.filter((element) => element.getLocalName().endsWith('Map'))) {
    const instructions = allChildElements(map)
      .filter((child) => TRANSITIONING.has(child.getLocalName()))
      .map((child) => ({ element: child, date: Number(child.getAttributeValue('date') ?? 0) }))
      .sort((a, b) => a.date - b.date);

    for (const { element, date } of instructions) {
      if (element.getAttributeValue('transition.to') === null) continue;
      const closed = instructions.some((other) => other.date > date);
      if (!closed) {
        violations.push({
          check: 'every transition is closed',
          detail:
            `<${element.getLocalName()} date="${date}"> has transition.to and no successor: ` +
            'the renderer drops the transition and holds the start value (#24)',
        });
      }
    }
  }

  return violations;
};

/** Throwing form, for use inside a test. */
export const assertWellFormed = (xml: string, label: string) => {
  const violations = findViolations(xml);
  if (violations.length === 0) return;
  const report = violations.map((v) => `  [${v.check}] ${v.detail}`).join('\n');
  throw new Error(`${label} violates ${violations.length} structural invariant(s):\n${report}`);
};
