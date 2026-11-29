import type { Metadata } from "next";
import { ShareReceiver } from "@/components/share/ShareReceiver";

export const metadata: Metadata = {
  title: "Đang mở nội dung chia sẻ",
  referrer: "no-referrer",
  robots: { index: false },
};

export default function ShareReceivePage({ searchParams }: { searchParams?: { auth?: string } }) {
  return <ShareReceiver signedIn={searchParams?.auth === "1"} />;
}