// Which colour scene the page is in: the section crossing the middle of the window sets
// <html data-scene>. Pure, so node tests cover the rule.

export type Scene = 'base' | 'purple' | 'lilac' | 'ink';

export type SceneRow = { top: number; bottom: number; scene: Scene };

/**
 * The reference rule: the last row (in document order) with `top <= vh/2` and
 * `bottom > vh/2 - 40`, otherwise base. The 40px lets a scene hold slightly past its end.
 */
export function pickScene(rows: SceneRow[], vh: number): Scene {
  const mid = vh * 0.5;
  let cur: Scene = 'base';
  for (const r of rows) if (r.top <= mid && r.bottom > mid - 40) cur = r.scene;
  return cur;
}
