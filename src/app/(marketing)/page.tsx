import { redirect } from "next/navigation";

// "/" has no content of its own: the full Vietnamese landing page lives at /landing.
export default function HomePage() {
  redirect("/landing");
}
