import { createContext, useContext } from 'react';

/**
 * Whether the document on screen may be edited: true in the editor and where nothing provides it,
 * false in the viewer. A desk asks this before it offers a gesture or control that would make or
 * change a call.
 */
export const EditingContext = createContext(true);

export const useEditable = (): boolean => useContext(EditingContext);
