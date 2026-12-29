// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { useEffect, useRef } from 'react';

/** On wide screens, draws a line from the selected part of the answer to its sentence in the source. */
export function Thread({ selected }: { selected: number | null }) {
  const path = useRef<SVGPathElement>(null);
  const redraw = useRef(() => {});

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const line = path.current;
      if (!line) return;
      const from = selected === null ? null : document.querySelector(`.answer [data-ref="${selected}"]`);
      const to = selected === null ? null : document.querySelector(`mark[data-mark="${selected}"]`);
      const page = document.querySelector('.page');
      const desk = document.querySelector('.desk-body');
      const target = to?.getClientRects()[0];
      if (!from || !target || !page || !desk || !matchMedia('(min-width: 64rem)').matches) return line.setAttribute('d', '');
      const source = from.getBoundingClientRect();
      const paper = page.getBoundingClientRect();
      const top = desk.getBoundingClientRect().top;
      const startY = source.top + Math.min(source.height / 2, 28);
      const endY = target.top + target.height / 2;
      // No line to a sentence or an answer that has been scrolled out of sight.
      if (endY < paper.top || endY > paper.bottom || startY < top || startY > window.innerHeight) return line.setAttribute('d', '');
      // A reference inside running text starts its line at the edge of the paragraph, not across the words.
      const prose = from.closest('.prose')?.getBoundingClientRect();
      const startX = prose ? prose.right + 6 : source.right;
      const endX = target.left - 3;
      const bend = Math.max(24, (endX - startX) / 2);
      line.setAttribute('d', `M${startX} ${startY}C${startX + bend} ${startY} ${endX - bend} ${endY} ${endX} ${endY}`);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(draw);
    };
    redraw.current = schedule;
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    void document.fonts.ready.then(schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
    };
  }, [selected]);

  // Anything that re-renders the page may have moved one end of the line.
  useEffect(() => redraw.current());

  return (
    <svg className="thread" aria-hidden="true">
      <path ref={path} />
    </svg>
  );
}
