# VocalTractLab, for the take desk

The take desk reads a hummed voice back into a body by singing it over and over with
[VocalTractLab](https://www.vocaltractlab.de/) until the copy matches (`src/fitting/take`).

    vtl.cjs                VocalTractLab 2.4.2 (GPL-3.0, Peter Birkholz et al.) as one CommonJS
                           file, the WebAssembly inlined
    hummer.speaker.xml     the speaker: VocalTractLab's JD3 with mouth shapes fitted to a recorded
                           hum, the open shape `ah` and the glottis shapes g00 to g20
    build.sh               how vtl.cjs is built
    vocaltractlab.patch    what is changed in VocalTractLab before it is built

`vtl.cjs` is committed, so nothing has to be built to run the app. `build.sh` builds it from the
vocaltractlab-cython 0.0.17 sdist on PyPI with `vocaltractlab.patch` applied, with Emscripten 3.1.6.
The patch raises the gestural model's limit from 60 s to 240 s, adds `vtlGesturalScoreToStates`,
and speeds the simulation, the geometry and the gestural model up with output identical to the bit.

Both files come from welte225.org's `hummed/`, where the voice was made: the front page of
welte225.org hums along with the roll with the same speaker, and the research behind it, the
speaker's fitting among it, is in `hummed/research/` there.

The worker fetches `vtl.cjs` as an asset and runs it with a `module` to set its export on
(`src/fitting/take/vtl/load.ts`); the tests require it as Node requires any CommonJS file.
