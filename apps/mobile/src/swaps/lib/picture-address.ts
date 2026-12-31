/** The phone's picker hands over a file, which has an address of its own (lib/picture-address.ts on the website). */
export const pictureAddress = (picture: Blob): string =>
  (picture as Blob & { uri: string }).uri;
export const forgetAddress = (_address: string): void => undefined;
