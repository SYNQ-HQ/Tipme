import type { ExpoConfig } from 'expo/config';

/**
 * Which TipMe the app talks to. Nothing here is a secret: both are public addresses.
 * TIPME_API is where calls go; TIPME_WEB is the website's own address (links, and the Origin the API
 * asks every change to name). An app that knows no TipMe can do nothing, so none is made.
 */
const api = process.env.TIPME_API;
if (!api)
  throw new Error(
    'Set TIPME_API to the address of the TipMe this app talks to, for example TIPME_API=http://127.0.0.1:4180 (apps/mobile/AGENTS.md).',
  );
const web = process.env.TIPME_WEB ?? 'https://www.usetipme.xyz';

/**
 * Links that open the app (ADR-0021). Only the website's own address: the one without www answers with a
 * redirect, which neither phone follows when it asks. The website says yes (apps/web/src/lib/app-links.ts).
 */
const host = new URL(web).host;
/**
 * Android reads no `?` and no `#`, so it can't tell Settings from Settings coming back from a payment.
 * Settings, and the first pages of Giving and Business, open in the browser there for that reason.
 */
const androidLinks = [
  { path: '/dashboard' },
  { path: '/sign-up/claim' },
  ...[
    'campaigns',
    'collecting',
    'developers',
    'earnings',
    'giving/',
    'help',
    'pro',
    'qr',
    'referrals',
    'reports/',
    'studio',
    'tips',
    'welcome',
    'whats-new',
    'withdraw',
    'work',
  ].map((page) => ({ pathPrefix: `/dashboard/${page}` })),
];

const config: ExpoConfig = {
  name: 'TipMe',
  slug: 'tipme',
  version: '0.1.0',
  scheme: 'tipme',
  // Any way up on Android's tablets and foldables; an iPhone stays upright in the plist below.
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#7a32f9',
  // What Android gives its own parts: the bar over other apps, a box of the phone's.
  primaryColor: '#7a32f9',
  ios: {
    // The iPhone's pages, laid out for a big screen (src/pad; the board, batches 27 to 29). In a narrow window
    // an iPad has the iPhone's own layout.
    supportsTablet: true,
    bundleIdentifier: 'xyz.usetipme.app',
    associatedDomains: [`applinks:${host}`],
    infoPlist: {
      // Without it iOS holds the app's own motion at 60 frames a second on 120 Hz screens.
      CADisableMinimumFrameDurationOnPhone: true,
      UISupportedInterfaceOrientations: ['UIInterfaceOrientationPortrait'],
      // Any way up, and in a window of any size: iPadOS has no other kind of app any more.
      'UISupportedInterfaceOrientations~ipad': [
        'UIInterfaceOrientationPortrait',
        'UIInterfaceOrientationPortraitUpsideDown',
        'UIInterfaceOrientationLandscapeLeft',
        'UIInterfaceOrientationLandscapeRight',
      ],
      // "Save Image" in the share sheet: a QR, a thank-you picture.
      NSPhotoLibraryAddUsageDescription:
        'TipMe saves the picture you choose to your photos.',
      NSFaceIDUsageDescription:
        'Face ID can stand in for your PIN when you withdraw or open TipMe.',
      ITSAppUsesNonExemptEncryption: false,
      // Simulator and local servers only; every other address must be https.
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    },
  },
  android: {
    package: 'xyz.usetipme.app',
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: androidLinks.map((link) => ({ scheme: 'https', host, ...link })),
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
    adaptiveIcon: {
      foregroundImage: './assets/icon-foreground.png',
      monochromeImage: './assets/icon-mono.png',
      backgroundColor: '#7a32f9',
    },
    predictiveBackGestureEnabled: true,
    // Someone's sign-in stays on this phone: never in a backup, never on the next phone.
    allowBackup: false,
    // Expo's template asks to draw over other apps, for its own menu; TipMe never does.
    // Nothing is planned ahead on the phone, so it needn't wake TipMe when it starts.
    // Only the iPhone takes a photo from inside the app; Android chooses one.
    blockedPermissions: [
      'android.permission.CAMERA',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ],
    // Google's file for this app, kept out of the public repository. Without it Android gets no notifications.
    ...(process.env.GOOGLE_SERVICES_FILE
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_FILE }
      : {}),
  },
  plugins: [
    // No address of Expo's own: the app stands in the website's (src/native/window.ts).
    ['expo-router', { origin: false }],
    // The iPhone's half of `allowBackup: false` above.
    './plugins/no-backup.js',
    'expo-font',
    'expo-sqlite',
    'expo-sharing',
    'expo-web-browser',
    'expo-image',
    // Pro, sold by the phone's own store (src/pro/shop.ts).
    'expo-iap',
    // Notifications on the phone (src/alerts, ADR-0020).
    [
      'expo-notifications',
      {
        icon: './assets/icon-notice.png',
        color: '#7a32f9',
        // Builds from a developer's Mac hear Apple's test service, the store's the real one.
        mode:
          process.env.TIPME_STORE_BUILD === '1' ? 'production' : 'development',
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        // As src/shell/waiting.tsx draws it again.
        imageWidth: 132,
        backgroundColor: '#7a32f9',
      },
    ],
    // The iPhone's own, in place of the one above.
    './plugins/launch-screen.js',
    './plugins/accent.js',
    // The iPad's menu bar (modules/menu-bar).
    './plugins/menu-bar.js',
    // The Home Screen's widgets (modules/home-widgets).
    './plugins/widgets.js',
    [
      'expo-image-picker',
      {
        photosPermission: 'TipMe uses the photo you choose for your page.',
        cameraPermission: 'TipMe takes the photo for your page.',
        microphonePermission: false,
      },
    ],
  ],
  // tsconfig's paths are for types only; metro.config.js finds the files.
  experiments: { typedRoutes: false, tsconfigPaths: false },
  extra: { api, web },
};

export default config;
