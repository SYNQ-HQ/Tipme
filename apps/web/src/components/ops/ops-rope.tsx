'use client';
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useOpsCalm } from '@/components/ops/ops-calm';
import { ropeRow, type RopeRow } from '@/lib/ops-poster';

// Paper clipped to a rope (reference docRope and drawRopes): `per` notes a row on a wide screen,
// one on a phone (under 620 px). The rope sags under the notes, each hangs one clip below it and
// leans with it. Still: the reference's pendulum swing is left out.

const PHONE = 620;

/** The reference's three-strand rope: a dark edge, the tan body and its twist. */
function Strands({ d }: { d: string }) {
  return (
    <>
      <path
        d={d}
        fill="none"
        stroke="#5b4526"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path d={d} fill="none" stroke="#c9a26b" strokeWidth="3.6" />
      <path
        d={d}
        fill="none"
        stroke="#8a6a3e"
        strokeWidth="3.6"
        strokeDasharray="2 5"
      />
    </>
  );
}

type OpsRopeProps = {
  items: { key: string; label: string; content: ReactNode }[];
  per: number;
  label: string;
};

/** The same notes, on plain cards in the redesigned admin. */
export function OpsRope(props: OpsRopeProps) {
  if (!useOpsCalm()) return <RopeOfNotes {...props} />;
  return (
    <section className="opr-notes" aria-label={props.label}>
      {props.items.map((item) => (
        <article key={item.key} aria-label={item.label} className="ops-rcard">
          {item.content}
        </article>
      ))}
    </section>
  );
}

function RopeOfNotes({ items, per, label }: OpsRopeProps) {
  const box = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [rows, setRows] = useState<(RopeRow | null)[]>([]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const phone = width > 0 && width < PHONE;
  const n = phone ? 1 : per;
  const groups: (typeof items)[] = [];
  for (let at = 0; at < items.length; at += n)
    groups.push(items.slice(at, at + n));
  const shape = `${width}:${n}:${items.map((item) => item.key).join(',')}`;
  // Measured once the notes are laid out, and again when the width or the notes change.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !width) return;
    const measured = Array.from(
      el.querySelectorAll<HTMLElement>('[data-rope-row]'),
    ).map((row, r) =>
      ropeRow({
        index: r + 40,
        width: row.offsetWidth,
        phone,
        cards: Array.from(
          row.querySelectorAll<HTMLElement>('[data-rope-card]'),
        ).map((card, j) => ({
          i: r * n + j + 400,
          x: card.offsetLeft + card.offsetWidth / 2,
          w: card.offsetWidth,
          h: card.offsetHeight,
        })),
      }),
    );
    setRows(measured);
    // `shape` stands for the width, the notes a row and the notes themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  return (
    <section ref={box} className="ops-ropes" aria-label={label}>
      {groups.map((group, r) => {
        const rope = rows[r] ?? null;
        return (
          <div
            key={group.map((item) => item.key).join(',')}
            className="ops-rrow"
            data-rope-row
            style={{
              zIndex: r % 2 ? 3 : 1,
              marginTop: rope ? `${rope.marginTop}px` : undefined,
            }}
          >
            <svg className="ops-ropesvg" aria-hidden="true">
              {rope && <Strands d={rope.back} />}
            </svg>
            {group.map((item, j) => {
              const placed = rope?.cards[j];
              return (
                <article
                  key={item.key}
                  aria-label={item.label}
                  className="dp-paper ops-rcard"
                  data-rope-card
                  style={
                    {
                      margin: `${placed ? placed.top : 60}px ${phone ? 0 : -6}px 0`,
                      zIndex: 1 + ((r * n + j) % 3),
                      '--r': `${placed ? placed.lean.toFixed(2) : 0}deg`,
                    } as CSSProperties
                  }
                >
                  {item.content}
                </article>
              );
            })}
            {Array.from({ length: n - group.length }, (_, k) => (
              <i key={k} className="ops-rfill" aria-hidden="true" />
            ))}
            <svg className="ops-ropesvg ops-front" aria-hidden="true">
              {rope?.clips.map((clip, k) => (
                <g key={k}>
                  <Strands d={clip.through} />
                  <path
                    d={clip.wire}
                    fill="none"
                    stroke="#3a3a3f"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={clip.wire}
                    fill="none"
                    stroke="#e9e9ee"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              ))}
            </svg>
          </div>
        );
      })}
    </section>
  );
}
