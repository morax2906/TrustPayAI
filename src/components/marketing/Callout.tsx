import type { ReactNode } from "react";

type CalloutProps = {
  tone?: "info" | "warning" | "safe";
  title?: string;
  children: ReactNode;
};

const TONES = {
  info: "border-primary/25 bg-accent text-accent-foreground",
  warning: "border-risk-caution/30 bg-risk-caution-bg text-foreground",
  safe: "border-risk-safe/30 bg-risk-safe-bg text-foreground",
} as const;

export default function Callout({ tone = "info", title, children }: CalloutProps) {
  return (
    <div role="note" className={`rounded-xl border p-4 text-sm leading-relaxed ${TONES[tone]}`}>
      {title && <p className="mb-1 font-bold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}
