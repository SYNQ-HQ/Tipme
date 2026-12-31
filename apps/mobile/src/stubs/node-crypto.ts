// packages/domain has two server files (preview tickets, one-time codes) that need Node's crypto. The app
// never calls them; this only lets the package load, and says so if that ever changes.
const never = (): never => {
  throw new Error('Server code: never called in the app.');
};
export const createHash = never;
export const createHmac = never;
export const randomBytes = never;
export const timingSafeEqual = never;
