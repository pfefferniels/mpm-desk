/**
 * Where the reconstruction of WM 225 is published: welte225.org holds the only copy, as the four
 * files an editor archive is made of. This repository bundles none.
 */
export const PUBLISHED = {
    mei: 'mpm/transcription.mei',
    work: 'mpm/work.json',
    performance: 'mpm/performance.mpm',
    score: 'mpm/score.msm',
} as const;

export type Published = keyof typeof PUBLISHED;

export const publishedUrl = (file: Published): string => `https://welte225.org/${PUBLISHED[file]}`;
