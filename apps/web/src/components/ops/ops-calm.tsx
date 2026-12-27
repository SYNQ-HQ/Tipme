'use client';
import { createContext, useContext } from 'react';

/**
 * Whether the admin is drawn in the redesigned dashboard's look (owner, 27 Dec 2026, ops_redesign).
 * It is the poster admin's own pages with their shared parts drawn calmly: no stickers, tapes, ropes,
 * slammed stamps or holding. So every page shows and does what the poster's does.
 */
export const OpsCalm = createContext(false);
export const useOpsCalm = () => useContext(OpsCalm);
