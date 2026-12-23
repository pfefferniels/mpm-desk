import type { Voice } from '../../fitting/voices';

/** How a voice (MEI's `<layer>`) is named on screen: `S1/V2`. */
export const voiceLabel = (voice: Voice): string => `S${voice.staff}/V${voice.layer}`;
