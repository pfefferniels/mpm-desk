import { PedalSpan } from "../performance/midiSpans";
import { formatTravel, sparseTravel } from "../performance/pedalTravel";

export const insertPedals = (
    pedals: PedalSpan[],
    mei: Document,
    source: string
) => {
    let recording = mei.querySelector('recording[source="' + source + '"]');
    if (!recording) {
        console.log('no performance element found, creating one');
        recording = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'recording');
        const performance = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'performance');

        const music = mei.querySelector('music');
        if (!music) {
            console.log('No <music> element found. Aborting.');
            return;
        }

        music.appendChild(performance);
        performance.appendChild(recording);
    }

    for (const pedal of pedals) {
        const when = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'when');
        recording.appendChild(when);

        when.setAttribute('absolute', pedal.onsetMs.toFixed(0) + 'ms');
        when.setAttribute('abstype', 'smil');
        when.setAttribute('corresp', pedal.link || pedal.id);
        when.setAttribute('type', pedal.type);

        const durationMs = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
        durationMs.setAttribute('type', 'duration');
        durationMs.textContent = (pedal.offsetMs - pedal.onsetMs).toFixed(0) + 'ms';

        const travel = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
        travel.setAttribute('type', 'travel');
        travel.textContent = formatTravel(sparseTravel(pedal.travel));

        const onsetTicks = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
        onsetTicks.setAttribute('type', 'onsetTicks');
        onsetTicks.textContent = pedal.onset.toString();

        const durationTicks = mei.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
        durationTicks.setAttribute('type', 'durationTicks');
        durationTicks.textContent = (pedal.offset - pedal.onset).toString();

        when.appendChild(durationMs);
        when.appendChild(travel);
        when.appendChild(onsetTicks);
        when.appendChild(durationTicks);

    }
}
