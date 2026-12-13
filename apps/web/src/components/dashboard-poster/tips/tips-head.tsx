import type { TipsModel } from '@/app/dashboard/tips/use-tips';

/** The poster Tips' head. Task 1 stub: plain words; Task 3 draws the reference's head. */
export function TipsHead({ model }: { model: TipsModel }) {
  void model;
  return (
    <section className="dpt-hd" aria-labelledby="dpt-hi">
      <h1 id="dpt-hi" className="dp-hi" tabIndex={-1}>
        Every tip. Every note.
      </h1>
    </section>
  );
}
