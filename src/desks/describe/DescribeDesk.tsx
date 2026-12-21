import { useMemo } from 'react';
import { createDescriptionClient } from '../../fitting/description/client';
import { usePlayback } from '../../hooks/PlaybackProvider';
import { createSession } from './asking';
import { createExpert, EXPERT_MODEL, useExpertKey } from './expert';
import { leftIn } from './expert/left';
import { useDescribePlayback } from './playback';
import { useGivenServices, type DescribeServices } from './services';
import { DescribeSurface } from './Surface';
import { useRemarks } from './useRemarks';

/** The real services, with one session for the page's lifetime so asking outlasts the desk. */
const REAL: DescribeServices = {
    session: createSession(createDescriptionClient),
    createExpert,
    expertModel: EXPERT_MODEL,
    leftIn,
    now: () => new Date().toISOString(),
    // Short, because the calls a remark becomes are named after it: `r-1a2b3c4d.0.0`.
    newId: () => `r-${crypto.randomUUID().slice(0, 8)}`,
};

/** The describe desk with the real expert, piano and key; it runs the document itself. */
export const DescribeDesk = () => {
    const services = useGivenServices() ?? REAL;
    const [expertKey, setExpertKey] = useExpertKey();
    const told = useRemarks(services, expertKey);
    // [knowledge] Stop the app bar's player before the roll plays: it shares the piano, and would
    // stop the roll when it thinks its own run is over.
    const { stop: silence } = usePlayback();
    const pointsTo = useMemo(() => new Map(told.remarks.map((remark) => [remark.id, remark.pointsTo])), [told.remarks]);
    const playback = useDescribePlayback({ run: told.run, places: told.places, pointsTo, client: services.session.client, silence });
    return <DescribeSurface told={told} playback={playback} expertKey={expertKey} onExpertKey={setExpertKey} services={services} />;
};
