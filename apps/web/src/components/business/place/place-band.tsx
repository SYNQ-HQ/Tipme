import { businessColourHex, type BusinessColour } from '@tipme/contracts';

/**
 * The top of a business's own page (ADR-0029): its picture, or its colour with TipMe's circles. The
 * colour stays behind the picture, so one that fails to load leaves the band.
 */
export function PlaceBand({
  colour,
  src,
  first = false,
}: {
  colour: BusinessColour;
  src: string | null;
  /** The first thing on the page: loaded at once. */
  first?: boolean;
}) {
  return (
    <span
      className="plc-band"
      style={{ background: businessColourHex(colour) }}
      aria-hidden="true"
    >
      {src ? (
        // Served at its final size by the API (or a private blob): the optimiser has no part in it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          width={1440}
          height={600}
          fetchPriority={first ? 'high' : 'auto'}
          loading={first ? 'eager' : 'lazy'}
        />
      ) : (
        <svg
          viewBox="0 0 480 200"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          <g fill="#fff" fillOpacity="0.14">
            <circle cx="70" cy="176" r="96" />
            <circle cx="250" cy="28" r="70" />
            <circle cx="430" cy="150" r="112" />
          </g>
        </svg>
      )}
    </span>
  );
}
