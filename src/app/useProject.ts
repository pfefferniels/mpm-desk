import { useEffect, useEffectEvent, useState } from 'react';
import JSZip from 'jszip';
import { read, type MidiFile } from 'midifile-ts';
import { convertMeiToMsm } from 'espressivo';
import { checkPerformance } from '../alignment/mlign';
import { PLOTTED_INPUTS, type DocumentFacts } from '../desks/DeskSwitch';
import { soundsNamed } from '../desks/take/document';
import type { Alignment } from '../fitting/alignment';
import { asMSM } from '../fitting/asMSM';
import { getInstructions } from '../fitting/instructions/index';
import type { Performance } from '../hooks/Performances';
import { useEditorFit } from '../hooks/useEditorFit';
import { parseMetadata } from '../mei/insertMetadata';
import { performanceReading } from '../mei/performanceReading';
import { takeSource } from '../mei/take';
import { buildWorkArchive } from '../model/exportWork';
import { planOpen } from '../model/openFiles';
import { publishedUrl } from '../model/published';
import { parseWorkFile, sourcesOf, type WorkFile } from '../model/Work';
import { metadataOf, partNamesOf, secondaryOf } from '../model/workReducer';
import { documentSlug, downloadAsFile } from '../utils/utils';
import type { Message } from './Notice';
import type { DocumentState } from './useDocument';
import { messageOf } from '../utils/messageOf';

/** What a thrown `reason` says, for the reader. */

/** The text at `url`; rejects with the status where the server refuses. */
const fetchText = async (url: string): Promise<string> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${String(response.status)} ${response.statusText}`);
    return response.text();
};

/** A take, under the `@source` its MIDI names, else `#take-` and the file name's stem. */
const performanceOf = (name: string, midi: MidiFile, bytes: Uint8Array): Performance => ({
    source: takeSource(parseMetadata(midi).source ?? name.replace(/\.[^.]+$/, '')),
    name,
    midi,
    bytes,
});

interface ProjectOptions {
    /** False in the viewer, which opens the published reconstruction and nothing else. */
    editable: boolean;
    /** The work file the chain is read from, and the one an opened file replaces. */
    doc: DocumentState;
    /** Raises a message, or takes it down with `undefined`. */
    notify: (message: Message | undefined) => void;
    /** Hears of a score just opened. */
    onOpenScore: (mei: string) => void;
    /** Hears of a work file just opened, once it is the document. */
    onOpenWork: (work: WorkFile) => void;
}

/**
 * What the document is made against (the score and the recordings) and the chain's fit over them;
 * and opening and saving the whole as one project.
 */
export const useProject = ({ editable, doc, notify, onOpenScore, onOpenWork }: ProjectOptions) => {
    const { work, load, markSaved } = doc;
    /** The MEI as it stands. */
    const [mei, setMei] = useState<string>();
    /** The alignment as loaded, never run over. */
    const [pristine, setPristine] = useState<Alignment | null>(null);
    const [performances, setPerformances] = useState<readonly Performance[]>([]);
    /** The voices of the take desk's takes, by the file name their `Take` calls give them. */
    const [takeSounds, setTakeSounds] = useState<ReadonlyMap<string, Uint8Array>>(() => new Map());
    /** Why the viewer has nothing to show, where fetching the published reconstruction failed. */
    const [loadError, setLoadError] = useState<string>();

    const fit = useEditorFit({ work, pristine, keep: PLOTTED_INPUTS });
    const { result, mpm, alignment } = fit;

    const refuse = (text: string): undefined => {
        notify({ text, severity: 'error' });
    };

    /** Reads the MEI and its alignment; the alignment desk calls it again on each commit. */
    const readMei = (content: string) => {
        setMei(content);
        const movement = convertMeiToMsm(performanceReading(content))[0];
        if (movement) setPristine(asMSM(content, movement.msm, movement.graces));
        else refuse('The MEI holds no convertible movement.');
    };

    /** Opens a score, dropping the takes opened with the last one. */
    const openMei = (content: string) => {
        readMei(content);
        setPerformances([]);
        setTakeSounds(new Map());
        onOpenScore(content);
    };

    const openWork = (opened: WorkFile) => {
        load(opened);
        notify(undefined);
        onOpenWork(opened);
    };

    const openWorkJson = (json: string) => {
        try {
            openWork(parseWorkFile(json));
        } catch (reason) {
            refuse(messageOf(reason));
        }
    };

    const addPerformance = (performance: Performance) => {
        setPerformances((current) => {
            // By file name, which the archive stores takes under: a second would replace the first.
            if (current.some((held) => held.name === performance.name)) {
                refuse(`${performance.name} is already open.`);
                return current;
            }
            return [...current, performance];
        });
    };

    /** Reads a MIDI take and adds it, keeping its bytes for the archive, or says why it cannot. */
    const openPerformance = async (file: File): Promise<Performance | undefined> => {
        const buffer = await file.arrayBuffer();
        const problem = checkPerformance(buffer);
        if (problem) return refuse(problem);

        let midi: MidiFile;
        try {
            midi = read(buffer);
        } catch {
            return refuse(`${file.name} could not be read as MIDI.`);
        }

        const performance = performanceOf(file.name, midi, new Uint8Array(buffer));
        addPerformance(performance);
        return performance;
    };

    /** Opens a project archive: its score, its document, then its recordings and takes' voices. */
    const openZip = async (file: File) => {
        const zip = await JSZip.loadAsync(file);
        const meiFile = zip.file('transcription.mei');
        const jsonFile = zip.file('work.json');

        if (meiFile) {
            openMei(await meiFile.async('string'));
            document.title = `${file.name} - MPM Desk`;
        }
        if (jsonFile) openWorkJson(await jsonFile.async('string'));

        // After the score, which empties the takes.
        for (const entry of zip.file(/^recordings\//)) {
            const bytes = await entry.async('uint8array');
            const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            const name = entry.name.replace(/^recordings\//, '');
            addPerformance(performanceOf(name, read(buffer as ArrayBuffer), bytes));
        }
        const voices = await Promise.all(
            zip
                .file(/^takes\/[^/]+\.wav$/)
                .map(async (entry) => [entry.name.replace(/^takes\//, ''), await entry.async('uint8array')] as const),
        );
        if (voices.length > 0) setTakeSounds(new Map(voices));
    };

    /**
     * Opens a project archive, or a score, work JSON and recordings in any combination `planOpen`
     * accepts. A JSON that is not a work refuses the whole set before the score is opened.
     */
    const openFiles = async (files: readonly File[]) => {
        notify(undefined);

        const plan = planOpen(files, mei !== undefined);
        if ('problem' in plan) return refuse(plan.problem);
        if (plan.zip) return openZip(plan.zip);

        let opened: WorkFile | undefined;
        if (plan.work) {
            try {
                opened = parseWorkFile(await plan.work.text());
            } catch (reason) {
                return refuse(`${plan.work.name}: ${messageOf(reason)}`);
            }
        }

        if (plan.mei) {
            openMei(await plan.mei.text());
            document.title = `${plan.mei.name} - MPM Desk`;
        }
        if (opened) openWork(opened);
        for (const recording of plan.recordings) await openPerformance(recording);
    };

    /** Opens the published score and chain, which the viewer fits again. */
    const openPublished = useEffectEvent((meiText: string, workText: string) => {
        openMei(meiText);
        openWorkJson(workText);
    });

    useEffect(() => {
        if (editable) return;
        let cancelled = false;

        Promise.all([fetchText(publishedUrl('mei')), fetchText(publishedUrl('work'))])
            .then(([meiText, workText]) => {
                if (!cancelled) openPublished(meiText, workText);
            })
            .catch((reason: unknown) => {
                if (cancelled) return;
                setLoadError(
                    `The reconstruction could not be fetched from welte225.org. ${messageOf(reason)}`,
                );
            });

        return () => {
            cancelled = true;
        };
    }, [editable]);

    const partNames = partNamesOf(work);

    // [knowledge] Never the raw conversion: its parts can be numbered unlike the MPM's, and it
    // lacks the `<programChangeMap>` that stops espressivo guessing a program from a part's `@name`.
    const scoreMsm = alignment?.serializeScore(partNames) ?? '';

    /** The parts the scope picker offers, ascending, each named by the layout or `Part n`. */
    const parts = Array.from(alignment?.parts() ?? [])
        .sort((a, b) => a - b)
        .map((part) => ({
            scope: part,
            label: partNames.get(part + 1) || `Part ${String(part + 1)}`,
        }));

    /** What a desk's `unavailable` is answered against. */
    // [knowledge] Count readings off `pristine`, never the fitted alignment: once `MakeChoice` has
    // collapsed the readings, Base Text would disable itself.
    const facts: DocumentFacts = {
        readings: pristine?.sources().size ?? 0,
        aligned: pristine?.allNotes.length ?? 0,
        tempos: mpm ? getInstructions(mpm, 'tempo').length : 0,
        unchosen: alignment?.unchosenNotes() ?? 0,
    };

    /** Downloads the archive Open reads back, and marks the document saved. */
    const save = async () => {
        if (!mei || !mpm || !alignment || !result) return;

        const metadata = metadataOf(work);
        const archive = await buildWorkArchive({
            mei,
            msm: alignment,
            mpm,
            scoreMsm,
            calls: work.provenance,
            outcomes: result.outcomes,
            metadata,
            secondary: secondaryOf(work),
            recordings: performances.map(({ name, bytes }) => ({ name, bytes })),
            // Only the voices of takes still in the document.
            takes: [...soundsNamed(work.provenance)].flatMap((name) => {
                const bytes = takeSounds.get(name);
                return bytes ? [{ name, bytes }] : [];
            }),
        });

        downloadAsFile(archive, `${documentSlug(metadata.title)}.zip`, 'application/zip');
        markSaved(work);
    };

    return {
        /** The score, for `ScoreDocumentProvider`. */
        score: {
            mei,
            setMei: readMei,
            /** The preferred reading's `@source`, as `MakeChoice` names it and `<recording>` carries it. */
            recording: sourcesOf(work.provenance)[0] ?? '',
            pristine,
        },
        /** The recordings, for `PerformancesProvider`. */
        performances: { performances, openPerformance },
        /** The take desk's voices, for `TakeSoundsProvider`. */
        takeSounds: {
            sounds: takeSounds,
            putSound: (name: string, bytes: Uint8Array) => {
                setTakeSounds((current) => new Map(current).set(name, bytes));
            },
        },
        fit,
        scoreMsm,
        parts,
        facts,
        loadError,
        open: (files: readonly File[]) => {
            void openFiles(files);
        },
        save: () => {
            void save();
        },
    };
};
