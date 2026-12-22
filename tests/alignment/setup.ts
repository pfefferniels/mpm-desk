import { readFileSync } from 'fs'
import { join } from 'path'
import { Resvg } from '@resvg/resvg-js'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'

export function loadFixture(name: string): string {
  return readFileSync(join(__dirname, name), 'utf-8')
}

export function renderToPng(svgString: string): Buffer {
  const resvg = new Resvg(svgString, {
    fitTo: { mode: 'width', value: 1200 },
    background: 'white',
    // [knowledge] No system fonts: verovio's `Times, serif` differs per machine by more
    // than a layout change, and resvg cannot read the woff2 faces in `public/fonts`.
    font: { loadSystemFonts: false },
  })
  return Buffer.from(resvg.render().asPng())
}

interface Comparison {
  /** Share of the picture that differs, in percent */
  share: number
  /** The render with the differing pixels in red */
  overlay: Buffer
}

/**
 * What separates two renderings of the same page, anti-aliasing aside, compared as decoded
 * pixels because resvg's PNG bytes differ by platform.
 */
export function comparePng(baselinePng: Buffer, renderedPng: Buffer): Comparison {
  const baseline = PNG.sync.read(baselinePng)
  const rendered = PNG.sync.read(renderedPng)

  if (baseline.width !== rendered.width || baseline.height !== rendered.height) {
    throw new Error(
      `rendered ${rendered.width}x${rendered.height}, baseline ${baseline.width}x${baseline.height}`,
    )
  }

  const overlay = new PNG({ width: baseline.width, height: baseline.height })
  const differing = pixelmatch(baseline.data, rendered.data, overlay.data, baseline.width, baseline.height)

  return {
    share: (differing / (baseline.width * baseline.height)) * 100,
    overlay: PNG.sync.write(overlay),
  }
}
