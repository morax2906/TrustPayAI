import type { ReactNode } from "react";
import Footer from "@/components/marketing/Footer";
import Navbar from "@/components/marketing/Navbar";

// Shared shell for static pages (/landing, /how-to-try, /about, /privacy-policy)
// and for Quyen's /login and /register. Colours come from the shared design tokens
// (globals.css / tailwind.config.ts). main is flexible so short pages keep the footer at the bottom.
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
