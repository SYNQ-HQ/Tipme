import { expect, test } from '@playwright/test';
import { encodeDoc } from './studio-probes';

// Tiles draws a gallery's photos as tiles of their own (tiles.css .studio-strip): square, two
// across on a phone and four on a desktop, the last photo spanning what its row has left. Safari
// once drew every one of them 0 × 0, so the gallery vanished: each tile's size must come from its
// column, never from the row it is stretched to fill.

const IMG = (n: number) =>
  `0000${n.toString(16).padStart(4, '0')}-0000-4000-8000-000000000000`;

const docFor = (photos: number) =>
  encodeDoc({
    v: 2,
    style: 'tiles',
    accent: null,
    mode: 'light',
    cover: 'plain',
    blocks: [
      {
        id: 'tilegal1',
        kind: 'gallery',
        images: Array.from({ length: photos }, (_, i) => ({
          imageId: IMG(3 + i),
          alt: `Photo ${i}`,
        })),
      },
    ],
  });

// 1100 and 1300: desktop widths where the grid's columns are not whole pixels, so a row that
// mixes square photos with the wide last one is where stretched sizes could disagree. With no
// links the gallery sits beside the Tip tile, two across and as tall as the Tip; with links it
// is four across below them.
for (const width of [390, 1100, 1300])
  test(`Tiles draws every gallery photo, filling its tile, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const links of [0, 3])
      for (const photos of [1, 2, 3, 6]) {
        await page.goto(
          `/dev/studio-lab?style=tiles&links=${links}&doc=${docFor(photos)}`,
        );
        await page.locator('.studio-strip').waitFor();
        const where = `${links} links, ${photos} photos at ${width}px`;
        const tiles = await page.evaluate(() => {
          const strip = document.querySelector('.studio-strip')!;
          const columns = getComputedStyle(strip)
            .gridTemplateColumns.split(' ')
            .map(Number.parseFloat);
          return {
            columns,
            gap: Number.parseFloat(getComputedStyle(strip).columnGap),
            right: strip.getBoundingClientRect().right,
            tiles: [...strip.querySelectorAll('li')].map((li) => {
              const box = li.getBoundingClientRect();
              const photo = li.querySelector('img')!.getBoundingClientRect();
              return {
                width: box.width,
                height: box.height,
                right: box.right,
                photo: [photo.width, photo.height],
                top: box.top,
              };
            }),
          };
        });
        expect(tiles.tiles, where).toHaveLength(photos);
        for (const [index, tile] of tiles.tiles.entries()) {
          const at = `${where}, photo ${index + 1}`;
          expect(tile.width, at).toBeGreaterThan(100);
          expect(tile.height, at).toBeGreaterThan(100);
          expect(tile.right, `${at}: inside the gallery`).toBeLessThanOrEqual(
            tiles.right + 0.5,
          );
          // The photo covers its whole tile.
          expect(tile.photo[0], at).toBeCloseTo(tile.width, 0);
          expect(tile.photo[1], at).toBeCloseTo(tile.height, 0);
        }
        // A tile is as wide as the columns it spans, so the row's tiles meet edge to edge. Within
        // 0.25 px: the columns are fractions of the row, laid out to the browser's own sub-pixel
        // steps, and may differ from each other by a little.
        const column = tiles.columns[0]!;
        for (const [index, tile] of tiles.tiles.entries()) {
          const span = Math.round(
            (tile.width + tiles.gap) / (column + tiles.gap),
          );
          const columns = span * column + (span - 1) * tiles.gap;
          expect(
            Math.abs(tile.width - columns),
            `${where}, photo ${index + 1}: ${tile.width} wide for columns ${tiles.columns.join(' ')}`,
          ).toBeLessThan(0.25);
        }
        // Tiles in one row are one height.
        const rows = new Map<number, number[]>();
        for (const tile of tiles.tiles)
          rows.set(Math.round(tile.top), [
            ...(rows.get(Math.round(tile.top)) ?? []),
            tile.height,
          ]);
        for (const heights of rows.values())
          expect(
            Math.max(...heights) - Math.min(...heights),
            where,
          ).toBeLessThan(0.5);
      }
  });
