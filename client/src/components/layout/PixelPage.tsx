import type { ReactNode } from "react";

interface PixelPageProps {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}

export function PixelPage({ eyebrow, title, description, children, className = "" }: PixelPageProps) {
  return (
    <div className={`gc-product-page ${className}`}>
      <header className="gc-product-heading">
        <p className="gc-kicker">{eyebrow}</p>
        <h1 className="gc-heading">{title}</h1>
        <p className="gc-product-description">{description}</p>
      </header>
      {children}
    </div>
  );
}

export function PixelWindow({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`gc-product-window ${className}`}>
      <div className="gc-product-windowbar" aria-hidden="true"><i /><i /><i /><span>{title}</span></div>
      {children}
    </section>
  );
}
