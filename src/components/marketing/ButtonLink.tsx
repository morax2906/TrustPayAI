import Link from "next/link";
import type { ReactNode } from "react";

type ButtonLinkProps = {
  href: string;
  /** primary and secondary are for dark (navy) hero areas; ghost is for light sections. */
  variant?: "primary" | "secondary" | "ghost";
  children: ReactNode;
};

const STYLES = {
  primary: "bg-white text-navy shadow-sm hover:bg-accent",
  secondary: "border border-white/60 text-white hover:bg-white/10",
  ghost: "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
} as const;

export default function ButtonLink({ href, variant = "primary", children }: ButtonLinkProps) {
  return (
    <Link
      href={href}
      className={`inline-flex h-11 items-center justify-center rounded-lg px-6 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:text-base ${STYLES[variant]}`}
    >
      {children}
    </Link>
  );
}
