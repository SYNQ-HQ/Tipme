import { qrMatrix, renderQrPixels, styleById } from './qr-render';

/** The code as black modules on white with its quiet zone (the "Clean" look: it always scans). */
export function paintReferralQr(
  canvas: HTMLCanvasElement,
  url: string,
  scale: number,
) {
  const pixels = renderQrPixels(qrMatrix(url), styleById('clean'), { scale });
  canvas.width = pixels.width;
  canvas.height = pixels.width;
  canvas
    .getContext('2d')
    ?.putImageData(
      new ImageData(
        new Uint8ClampedArray(pixels.data),
        pixels.width,
        pixels.width,
      ),
      0,
      0,
    );
}

/** Saves the code, large enough to print. */
export function downloadReferralQr(link: string, code: string) {
  const big = document.createElement('canvas');
  paintReferralQr(big, link, 24);
  big.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tipme-referral-${code}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}
