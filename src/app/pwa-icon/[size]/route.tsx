import { ImageResponse } from "next/og";

// Edge runtime: next/og fails to prerender in the Node runtime on Windows ("Invalid URL" loading its font).
export const runtime = "edge";

/** PWA icon: the "TP" mark on the brand teal, kept inside the maskable safe zone. */
export function GET(_req: Request, { params }: { params: { size: string } }) {
  const size = params.size === "512" ? 512 : params.size === "192" ? 192 : 0;
  if (!size) return new Response("not_found", { status: 404 });
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0b7a70",
          color: "#ffffff",
          fontSize: Math.round(size * 0.36),
          fontWeight: 700,
          letterSpacing: -2,
        }}
      >
        TP
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400, immutable" } }
  );
}