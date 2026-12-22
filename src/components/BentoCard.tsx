import type { MouseEvent, ReactNode } from 'react';

interface BentoCardProps {
  id?: string;
  className?: string;
  children: ReactNode;
  highlighted?: boolean;
  ariaLabelledBy?: string;
}

export function BentoCard({
  id,
  className = '',
  children,
  highlighted = false,
  ariaLabelledBy,
}: BentoCardProps) {
  const handleMouseMove = (event: MouseEvent<HTMLElement>) => {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty(
      '--mouse-x',
      `${event.clientX - rect.left}px`,
    );
    event.currentTarget.style.setProperty(
      '--mouse-y',
      `${event.clientY - rect.top}px`,
    );
  };

  return (
    <article
      id={id}
      aria-labelledby={ariaLabelledBy}
      className={`bento-card${highlighted ? ' is-highlighted' : ''}${className ? ` ${className}` : ''}`}
      onMouseMove={handleMouseMove}
    >
      <div className="bento-card-content">{children}</div>
    </article>
  );
}
