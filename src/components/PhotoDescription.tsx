import { Text, UnstyledButton } from '@mantine/core';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const LONG = 110;
const MIN_LINES = 2;
const NARROW_LINES = 3;

/**
 * The AI description. It shows as many lines as the photo panel has room for (at least two), with a toggle for the
 * rest. The full text stays in the page for Find. Without a panel height limit (narrow screens), it shows three lines.
 */
const PhotoDescription = ({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  const [fit, setFit] = useState<{ lines: number; total: number } | null>(null);
  const ref = useRef<HTMLParagraphElement>(null);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
    const panel = el.closest<HTMLElement>('.pdx-detail-panel');
    const previous = el.style.webkitLineClamp;
    el.style.webkitLineClamp = String(MIN_LINES);
    const total = lineHeight > 0 ? Math.round(el.scrollHeight / lineHeight) : 0;
    let lines = MIN_LINES;
    if (panel && lineHeight > 0) {
      const maxHeight = parseFloat(getComputedStyle(panel).maxHeight);
      lines = Number.isFinite(maxHeight)
        ? MIN_LINES + Math.max(0, Math.floor((maxHeight - panel.scrollHeight - 2) / lineHeight))
        : NARROW_LINES;
    }
    el.style.webkitLineClamp = previous;
    if (total > 0) {
      const next = { lines: Math.min(Math.max(lines, MIN_LINES), Math.max(total, MIN_LINES)), total };
      setFit((old) => (old && old.lines === next.lines && old.total === next.total ? old : next));
    }
  }, []);

  useLayoutEffect(() => {
    measure();
    const panel = ref.current?.closest<HTMLElement>('.pdx-detail-panel');
    if (!panel) return;
    // The panel box changes with the window. Its content changes with faces, colors and opened sections.
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    if (panel.firstElementChild) observer.observe(panel.firstElementChild);
    return () => observer.disconnect();
  }, [measure, text]);

  const lines = fit?.lines ?? MIN_LINES;
  const truncated = fit ? fit.total > fit.lines : text.length > LONG;
  const canToggle = truncated || open;
  return (
    <div>
      <Text
        ref={ref}
        size="sm"
        style={
          open
            ? undefined
            : { display: '-webkit-box', WebkitBoxOrient: 'vertical', overflow: 'hidden', WebkitLineClamp: lines }
        }
      >
        {text}
      </Text>
      {canToggle && (
        <UnstyledButton
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          style={{ fontSize: 'var(--mantine-font-size-xs)', color: 'var(--mantine-color-dimmed)' }}
        >
          {open ? 'Less' : 'More'}
        </UnstyledButton>
      )}
    </div>
  );
};

export default PhotoDescription;
