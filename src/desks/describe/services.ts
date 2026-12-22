import { createContext, useContext } from 'react';
import type { RollNote } from '../../fitting/description/client';
import type { DescribeSession } from './asking';
import type { Expert } from './expert';
import type { Left } from './match';

/** What the describe desk is handed, chiefly the description worker and the expert. */
export interface DescribeServices {
    /** The expert queue and the description client (`asking.ts`). */
    session: DescribeSession;
    /** The expert a key speaks to. */
    createExpert: (apiKey: string) => Expert;
    /** The model that expert is, for saying whom a remark is sent to. */
    expertModel: string;
    /** How far the rendering still is from the playing, over some notes or all of them. */
    leftIn: (notes: readonly RollNote[], ids?: readonly string[]) => Left;
    /** The moment a remark is made, ISO 8601, and the id it is given. */
    now: () => string;
    newId: () => string;
}

export const DescribeServicesContext = createContext<DescribeServices | null>(null);

/** The services a provider above the desk has put in place of the real ones, if any has. */
export const useGivenServices = (): DescribeServices | null => useContext(DescribeServicesContext);
