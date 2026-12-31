/** Whether this address is the test copy's, which lets a call in only with its own password. */
export const isTestCopy = (api: string): boolean =>
  /^https:\/\/([\w-]+\.)*staging\.usetipme\.xyz(\/|$)/.test(api);
