/**
 * The iPhone's map of pages (metro.config.js hands it to the router): the website's addresses, laid out in
 * tabs and sheets as an iPhone app is. Android's is src/app.
 */
declare const require: {
  context: (
    folder: string,
    deep: boolean,
    which: RegExp,
    how: 'sync',
  ) => unknown;
};
export const ctx = require.context(
  '../app-ios',
  true,
  /^(?:\.\/).*\.tsx?$/,
  'sync',
);
