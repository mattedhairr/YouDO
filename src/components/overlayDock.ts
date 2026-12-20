import { createContext } from 'react';

/**
 * On a computer, a pane that full-screen pages open inside instead of over the
 * whole window (an open chat beside the chat list). Null everywhere else.
 */
export const OverlayDock = createContext<HTMLElement | null>(null);
