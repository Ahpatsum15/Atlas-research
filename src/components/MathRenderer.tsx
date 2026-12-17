import React, { useEffect, useRef } from 'react';
import katex from 'katex';

interface MathRendererProps {
  expression: string;
  displayMode?: boolean;
  className?: string;
}

/**
 * Renders LaTeX mathematical expressions safely via KaTeX DOM API (trust: false).
 * Falls back cleanly to formatted monospace text if an expression has syntax errors.
 */
export const MathRenderer: React.FC<MathRendererProps> = ({
  expression,
  displayMode = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const cleaned = expression
      .trim()
      .replace(/^\$\$([\s\S]*)\$\$$/, '$1')
      .replace(/^\$([\s\S]*)\$$/, '$1')
      .trim();

    if (!cleaned) {
      el.textContent = '';
      return;
    }

    try {
      katex.render(cleaned, el, {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      el.textContent = cleaned;
    }
  }, [expression, displayMode]);

  return (
    <span
      ref={containerRef}
      className={`${displayMode ? 'block overflow-x-auto py-1.5' : 'inline'} ${className}`}
    />
  );
};
