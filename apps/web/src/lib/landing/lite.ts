// Lite mode: no 3D and no shader on weak phones, slow data or Data Saver. `?lite=1` forces it,
// `?lite=0` turns it off (DESIGN §7). Automated browsers (navigator.webdriver: tests, bots) get it too:
// the 3D only costs them CPU, and on CI's software GL it slowed every other page in the run.

export function resolveLite(i: {
  search: string;
  saveData?: boolean;
  effectiveType?: string;
  deviceMemory?: number;
  hardwareConcurrency?: number;
  webdriver?: boolean;
  coarse: boolean;
}): boolean {
  let lite = false;
  if (i.saveData) lite = true;
  if (/2g|3g/.test(i.effectiveType || '')) lite = true;
  if ((i.deviceMemory || 8) <= 2) lite = true;
  if ((i.hardwareConcurrency || 8) <= 4 && i.coarse) lite = true;
  if (i.webdriver) lite = true;
  const q = new URLSearchParams(i.search);
  if (q.get('lite') === '1') lite = true;
  if (q.get('lite') === '0') lite = false;
  return lite;
}
