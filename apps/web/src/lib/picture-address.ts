/** An address to draw a picture that hasn't been sent yet, and letting go of it. */
export const pictureAddress = (picture: Blob): string =>
  URL.createObjectURL(picture);
export const forgetAddress = (address: string): void =>
  URL.revokeObjectURL(address);
