/** Saving: the pure steps from a document and its run to the archive's bytes. */

import type { AlignedNote, Alignment } from '../fitting/alignment';
import { exportMPM, type Mpm } from '../fitting/instructions/index';
import { isCallOf } from '../fitting/calls';
import type { MakeChoiceOptions } from '../fitting/transformers/choice/MakeChoice';
import type { CallOutcome } from '../fitting/fit';
import { strictRecordings } from '../alignment/transcription/strictRecordings';
import { serializeWorkFile, type Call, type WorkFile } from './Work';
import type { WorkMetadata } from './workReducer';
import JSZip from 'jszip';

/**
 * Folds every timing `MakeChoice` in the chain into the MEI, as the chosen `<when>`'s `@corresp`
 * on each note it covers.
 *
 * The first choice covering a note decides it. A choice naming a source no `<recording>` has is
 * skipped. With `removeRecordings`, the readings are stripped afterwards.
 */
export const injectChoices = (
    mei: string,
    msm: Alignment,
    choices: readonly MakeChoiceOptions[],
    removeRecordings = false,
): string => {
    const meiDoc = new DOMParser().parseFromString(mei, 'application/xml');

    for (const choice of choices) {
        // A velocity or pedalling choice says nothing about which symbol a note was read from.
        if ('aspect' in choice && choice.aspect !== undefined && choice.aspect !== 'timing') continue;

        const notesAffectedByChoice: AlignedNote[] = [];

        if ('from' in choice && 'to' in choice) {
            notesAffectedByChoice.push(
                ...msm.allNotes.filter((n) => n.date >= choice.from && n.date < choice.to),
            );
        } else if ('noteIDs' in choice) {
            notesAffectedByChoice.push(
                ...msm.allNotes.filter((n) => choice.noteIDs.includes(n['xml:id'])),
            );
        } else {
            notesAffectedByChoice.push(...msm.allNotes);
        }

        const preferredSources =
            'prefer' in choice ? [choice.prefer] : [choice.velocity, choice.timing];
        const prefer = preferredSources.join(' ');
        const recording = meiDoc.querySelector(`recording[source="${prefer}"]`);
        if (!recording) continue;

        const relevantWhens = notesAffectedByChoice
            .map((n) => meiDoc.querySelector(`when[data="#${n['xml:id']}"]`))
            .filter((when) => when !== null) as Element[];

        for (const when of relevantWhens) {
            const data = when.getAttribute('data')!.slice(1);
            const note = meiDoc.querySelector(`note[*|id="${data}"]`);
            if (!note) continue;
            if (note.hasAttribute('corresp')) continue;
            const corresp = when.getAttribute('corresp');
            if (!corresp) continue;
            note.setAttribute('corresp', corresp);
        }
    }

    if (removeRecordings) {
        const recordings = meiDoc.querySelectorAll('recording');
        for (const recording of recordings) {
            recording.remove();
        }
    }

    return new XMLSerializer().serializeToString(meiDoc);
};

/**
 * The provenance as the file records it: each call with the `elements` and `range` its outcome
 * reports.
 *
 * An outcome with no elements or a null range leaves that field as the call held it, and a call
 * with no outcome is passed through by reference.
 */
export const provenanceOf = (
    calls: readonly Call[],
    outcomes: readonly CallOutcome[],
): Call[] => {
    const outcomeById = new Map(outcomes.map((outcome) => [outcome.id, outcome]));

    return calls.map((call) => {
        const outcome = outcomeById.get(call.id);
        return outcome
            ? {
                  ...call,
                  ...(outcome.elements.length > 0 && { elements: [...outcome.elements] }),
                  ...(outcome.range !== null && { range: outcome.range }),
              }
            : call;
    });
};

/** One performance the score was aligned against, as it was opened. */
export interface ArchivedRecording {
    /** The file's own name, which an `AlignSource` call records in `midi`. */
    name: string;
    bytes: Uint8Array;
}

/** Everything the archive is written out of: the document, the run, and the source files. */
export interface WorkArchiveInput {
    mei: string;
    msm: Alignment;
    mpm: Mpm;
    scoreMsm: string;
    calls: readonly Call[];
    outcomes: readonly CallOutcome[];
    metadata: WorkMetadata;
    secondary?: WorkFile['secondary'];
    /** The MIDI performances, so that a reopened project can be aligned again. */
    recordings?: readonly ArchivedRecording[];
    /** The take desk's voices, as WAV files, for the takes the document's `Take` calls name. */
    takes?: readonly ArchivedRecording[];
}

/**
 * Builds the archive Save writes and Open reads back, without downloading it.
 *
 *   transcription.mei   the score, with the recording aligned into it, in as-played-by form
 *   work.json           the chain, and what each call wrote and where
 *   performance.mpm     the MPM this run produced
 *   score.msm           the MEI converted, so a reader need not convert
 *   recordings/*.mid    the performances the score was aligned against, where there are any
 *   takes/*.wav         the voices hummed along with them on the take desk, where there are any
 */
// [knowledge] welte225.org publishes the first four files unzipped: keep their names stable.
export const buildWorkArchive = async (input: WorkArchiveInput): Promise<Blob> => {
    // The as-played-by form; the unpaired notes are in the score by now.
    const newMEI = strictRecordings(
        injectChoices(
            input.mei,
            input.msm,
            input.calls
                .filter(isCallOf('MakeChoice'))
                .map((call) => call.options),
        ),
    );

    const work: WorkFile = {
        // The name the file states about itself, so never empty.
        name: input.metadata.title || 'Reconstruction',
        mei: 'transcription.mei',
        mpm: 'performance.mpm',
        provenance: provenanceOf(input.calls, input.outcomes),
        ...(input.secondary !== undefined && { secondary: input.secondary }),
    };

    const zip = new JSZip();
    zip.file('transcription.mei', newMEI);
    zip.file('work.json', serializeWorkFile(work));
    zip.file('performance.mpm', exportMPM(input.mpm));
    zip.file('score.msm', input.scoreMsm);
    for (const recording of input.recordings ?? []) {
        zip.file(`recordings/${recording.name}`, recording.bytes);
    }
    for (const take of input.takes ?? []) {
        zip.file(`takes/${take.name}`, take.bytes);
    }

    return zip.generateAsync({ type: 'blob' });
};
