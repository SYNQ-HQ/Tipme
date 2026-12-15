'use client';
import { createContext, useContext, useEffect } from 'react';

// A page whose scene changes with its state says so here (the Giving home is ink, but its join,
// load-failure and not-found states are the calm base scene: the Giving board's G22). The poster
// frame then wears that scene instead of the page's own (dashboard-nav's sceneFor), and goes back
// to it when the state goes. Null is the base scene.
export type PageScene = 'purple' | 'lilac' | 'ink' | null;

export const PageSceneContext = createContext<
  (scene: PageScene | undefined) => void
>(() => {});

/** While mounted, the frame wears `scene`. */
export function usePageScene(scene: PageScene): void {
  const set = useContext(PageSceneContext);
  useEffect(() => {
    set(scene);
    return () => set(undefined);
  }, [set, scene]);
}
