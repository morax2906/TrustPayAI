import type { MetadataRoute } from "next";

/**
 * PWA manifest. Installing TrustPay on Android adds it to the system share sheet,
 * so users can share a suspicious SMS or link straight into the scanner (POST /share).
 * iOS Safari does not support share targets; iPhone users paste into /scan instead.
 */
// Next 14 types `share_target.params` as an array, but the Web Share Target spec (and Chrome)
// expect an object mapping title/text/url to form field names. The cast keeps the spec shape.
const SHARE_TARGET = {
  action: "/share",
  method: "post",
  enctype: "application/x-www-form-urlencoded",
  params: { title: "title", text: "text", url: "url" },
} as unknown as MetadataRoute.Manifest["share_target"];

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TrustPay AI",
    short_name: "TrustPay",
    description: "Kiểm tra tin nhắn và đường dẫn lừa đảo trước khi chuyển tiền.",
    lang: "vi",
    start_url: "/scan",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0b7a70",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: SHARE_TARGET,
  };
}