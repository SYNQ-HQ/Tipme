// Android's widgets and icon shortcuts: the drawings and settings that differ only by a name, from the app's own
// icons (src/ui/icon-drawn.ts). Run by hand when one changes: `node scripts/home-widgets.mjs`. The results are
// committed.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const { DRAWN } = await import('../src/ui/icon-drawn.ts');
const res = path.resolve(
  import.meta.dirname,
  '../modules/home-widgets/android/src/main/res',
);
const ANDROID = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const write = (file, words) => {
  mkdirSync(path.dirname(path.join(res, file)), { recursive: true });
  writeFileSync(path.join(res, file), words);
};

for (const [name, icon] of [
  ['qr', 'qr'],
  ['withdraw', 'bank'],
  ['tips', 'tips'],
  ['share', 'share'],
]) {
  const [how, d] = DRAWN[icon];
  const ink =
    how === 'fill'
      ? 'android:fillColor="#7a32f9" android:fillType="evenOdd"'
      : 'android:strokeColor="#7a32f9" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round"';
  // 24 across, drawn 38 across in the middle of the 108 Android cuts its shape from.
  write(
    `drawable/shortcut_${name}_ink.xml`,
    `<vector ${ANDROID} android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <group android:scaleX="1.6" android:scaleY="1.6" android:translateX="34.8" android:translateY="34.8">
    <path ${ink} android:pathData="${d}" />
  </group>
</vector>
`,
  );
  write(
    `drawable-v26/shortcut_${name}.xml`,
    `<adaptive-icon ${ANDROID}>
  <background android:drawable="@color/shortcut_face" />
  <foreground android:drawable="@drawable/shortcut_${name}_ink" />
  <monochrome android:drawable="@drawable/shortcut_${name}_ink" />
</adaptive-icon>
`,
  );
}

const HALF_HOUR = 30 * 60_000;
for (const [name, wide, least] of [
  ['today', 2, 110],
  ['code', 2, 110],
  ['balance', 4, 180],
])
  // From Android 16 these can stand on a locked phone's screen, unless they say no.
  for (const [folder, where] of [
    ['xml', 'home_screen'],
    ['xml-v36', 'home_screen|not_keyguard'],
  ])
    write(
      `${folder}/${name}_widget.xml`,
      `<appwidget-provider ${ANDROID}
    android:description="@string/widget_${name}_about"
    android:initialLayout="@layout/widget_closed"
    android:minWidth="${wide === 2 ? 110 : 250}dp"
    android:minHeight="110dp"
    android:minResizeWidth="${least}dp"
    android:minResizeHeight="110dp"
    android:previewImage="@drawable/widget_${name}_picture"
    android:previewLayout="@layout/widget_${name}_preview"
    android:resizeMode="horizontal|vertical"
    android:targetCellWidth="${wide}"
    android:targetCellHeight="2"
    android:updatePeriodMillis="${HALF_HOUR}"
    android:widgetCategory="${where}" />
`,
    );
