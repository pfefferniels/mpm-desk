# MPM Desk

A browser-based editor for reconstructing recorded performances as
[Music Performance Markup (MPM)](https://github.com/axelberndt/MPM). It aligns a MIDI recording
with its MEI score, writes what the performer played differently into the score, and fits MPM
instructions (tempo, dynamics, rubato, articulation, …) to the recording.

![The opening of Schumann's Träumerei described in six remarks on the Describe desk, each turned into MPM by the expert](docs/describe-desk.gif)

*Describe Desk: The opening of Schumann's Träumerei as played by Alfred Grünfeld (Welte-Mignon 225)
described in six remarks, each turned into MPM through an LLM*

## Getting started

```sh
npm install
npm run dev
```

There is no backend. The alignment model (`public/mlign-v4-fp16.onnx`) runs in the browser.
verovio is vendored as a prebuilt WebAssembly build of a
[fork](https://github.com/pfefferniels/verovio); see `vendor/verovio/README.md` to rebuild it.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check and build |
| `npm run typecheck` | Type-check `src`, `tests/` and `scripts/` |
| `npm run lint` | ESLint (warnings are errors) |
| `npm test` | Vitest (`test:run` for a single run) |
| `npm run knip` | Find unused files, exports and dependencies |

## Routes

- `/`: read-only viewer for the reconstruction of WM 225, fetched from [welte225.org](https://welte225.org/)
- `/editor`: the editor
- `/#<call id>`: opens the desk that made the given call (an unambiguous prefix of 8+ characters works)

## Project files

A project is saved as a zip containing:

| File | Contents |
|---|---|
| `transcription.mei` | the score, with the performance's changes as `<app>` readings and one `<recording>` per take ([as-played-by](https://github.com/pfefferniels/as-played-by)) |
| `work.json` | the transformer calls |
| `performance.mpm` | the generated MPM |
| `score.msm` | the score the MPM is performed against |
| `recordings/*.mid` | the recordings |
| `takes/*.wav` | voice recordings from the take desk |

Open reads such a zip, or the files themselves: an `.mei` with its work `.json` (any name),
picked together, and any `.mid` recordings of it. With a score already open, a `.json` alone
replaces the work.

## Tests and the published reconstruction

The reconstruction of WM 225 is kept in `mpm/` of the
[welte225.org](https://github.com/pfefferniels/welte225.org) repository. The tests expect a
checkout of it at `../welte225.org`, or wherever `WELTE225` points.

They measure the commit of welte225.org that `welte225.ref` names, and CI checks out exactly
that commit, so the reconstruction being published again there fails no deploy here. Run them
locally against the same commit, for instance:

```sh
git -C ../welte225.org worktree add ../welte225.org-pinned "$(cat welte225.ref)"
WELTE225=../welte225.org-pinned npm run test:run
```

After changing the fitting chain, regenerate the published files with:

```sh
npx vite-node scripts/recordOutcomes.ts
```

and once welte225.org has them, or whenever the tests are to measure a newer reconstruction,
put that commit in `welte225.ref`, bringing the tests along with it in the same change.

## License

Copyright (C) 2026 Niels Pfeffer. GPL-3.0-only, see [LICENSE](LICENSE).

The vendored [verovio](https://github.com/rism-digital/verovio) build is LGPL-3.0-or-later and
[VocalTractLab](https://www.vocaltractlab.de/) is GPL-3.0; see `vendor/` for details.

All of the code was written by Claude Code.
