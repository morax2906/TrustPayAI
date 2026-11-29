import { NextResponse } from "next/server";
import { getUserId } from "@/lib/session";
import { buildSharedContent, encodeSharedFragment } from "@/lib/share/shared-content";

export const dynamic = "force-dynamic";

/**
 * Web Share Target endpoint (see src/app/manifest.ts). Android posts the shared text as a form,
 * so it is not in the request URL. The server does not store or log it: it redirects to
 * /share/receive with the text in the URL fragment, which the browser keeps but never sends back.
 */
export async function POST(req: Request) {
  let fields: { title: string | null; text: string | null; url: string | null };
  try {
    const form = await req.formData();
    const get = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" ? v : null;
    };
    fields = { title: get("title"), text: get("text"), url: get("url") };
  } catch {
    return NextResponse.redirect(new URL("/scan", req.url), 303);
  }

  const signedIn = Boolean(await getUserId().catch(() => null));
  const shared = buildSharedContent(fields);
  const target = new URL("/share/receive", req.url);
  target.searchParams.set("auth", signedIn ? "1" : "0");
  if (shared) target.hash = encodeSharedFragment(shared);
  const res = NextResponse.redirect(target, 303);
  res.headers.set("cache-control", "no-store");
  res.headers.set("referrer-policy", "no-referrer");
  return res;
}

/** Opening /share directly just goes to the scanner. */
export function GET(req: Request) {
  return NextResponse.redirect(new URL("/scan", req.url), 303);
}