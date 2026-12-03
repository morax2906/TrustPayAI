"use client";

import * as React from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Cpu,
  Download,
  KeyRound,
  Loader2,
  MessageSquare,
  Puzzle,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { ChannelManager } from "@/components/risk/ChannelManager";
import { ExplainableReport } from "@/components/risk/ExplainableReport";
import {
  PLATFORM_LABEL,
  SOURCE_LABEL,
  type InboxEventDto,
  type InboxPlatform,
  type IngestChannelDto,
} from "@/lib/inbox/schema";
import { AnalyzeRequestError, getLevelPresentation, requestRiskAnalysis } from "@/lib/risk/client";
import type { AnalyzeResponse, Level } from "@/lib/risk/schema";
import { cn } from "@/lib/utils";

export type QuickScan = { score: number; level: Level; labels: string[] };

type InboxWorkspaceProps = {
  initialEvents: InboxEventDto[];
  initialChannels: IngestChannelDto[];
};

const LIVE_POLL_MS = 30_000;

export function InboxWorkspace({
  initialEvents,
  initialChannels,
}: InboxWorkspaceProps) {
  const [events, setEvents] = React.useState<InboxEventDto[]>(initialEvents);
  const [channels, setChannels] = React.useState<IngestChannelDto[]>(initialChannels);
  const [showChannels, setShowChannels] = React.useState(initialChannels.length === 0);
  const [selectedLiveId, setSelectedLiveId] = React.useState<string | null>(initialEvents[0]?.id ?? null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [liveError, setLiveError] = React.useState<string | null>(null);
  const [pasteContent, setPasteContent] = React.useState("");
  const [liveAiResults, setLiveAiResults] = React.useState<Record<string, AnalyzeResponse>>({});
  const [liveAiLoading, setLiveAiLoading] = React.useState(false);
  const [showGuideModal, setShowGuideModal] = React.useState(false);
  const [copiedExtUrl, setCopiedExtUrl] = React.useState(false);

  React.useEffect(() => {
    if (!showGuideModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowGuideModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showGuideModal]);

  async function handleCopyExtensionsUrl() {
    try {
      await navigator.clipboard.writeText("chrome://extensions");
      setCopiedExtUrl(true);
      window.setTimeout(() => setCopiedExtUrl(false), 2000);
    } catch {
      // Clipboard unavailable; user can open chrome://extensions manually.
    }
  }

  const refreshLiveInbox = React.useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    setLiveError(null);
    try {
      const res = await fetch("/api/inbox", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { events?: InboxEventDto[] };
      if (Array.isArray(body.events)) {
        setEvents(body.events);
        setSelectedLiveId((cur) =>
          cur && body.events!.some((e) => e.id === cur) ? cur : body.events![0]?.id ?? null
        );
      }
    } catch {
      if (!silent) setLiveError("Không thể làm mới hộp thư thật.");
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshLiveInbox(true);
    const onFocus = () => void refreshLiveInbox(true);
    window.addEventListener("focus", onFocus);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshLiveInbox(true);
      }
    }, LIVE_POLL_MS);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(id);
    };
  }, [refreshLiveInbox]);

  const selectedLive = events.find((e) => e.id === selectedLiveId) ?? null;
  const unreadCount = events.filter((e) => !e.readAt).length;
  const liveRiskyCount = events.filter((e) => (e.aiSummary?.level ?? e.quickLevel) !== "safe").length;

  async function selectLiveEvent(evt: InboxEventDto) {
    setSelectedLiveId(evt.id);
    setLiveError(null);
    setPasteContent("");
    if (!evt.readAt) {
      const nowIso = new Date().toISOString();
      setEvents((prev) => prev.map((e) => (e.id === evt.id ? { ...e, readAt: nowIso } : e)));
      void fetch(`/api/inbox/${evt.id}/read`, { method: "PATCH" }).catch(() => undefined);
    }
  }

  async function handleDeleteEvent(id: string) {
    setLiveError(null);
    try {
      const res = await fetch(`/api/inbox?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        setLiveError("Không thể xóa tin nhắn này.");
        return;
      }
      setEvents((prev) => {
        const next = prev.filter((e) => e.id !== id);
        if (selectedLiveId === id) setSelectedLiveId(next[0]?.id ?? null);
        return next;
      });
    } catch {
      setLiveError("Không thể kết nối máy chủ.");
    }
  }

  async function handleClearAllEvents() {
    setLiveError(null);
    try {
      const res = await fetch("/api/inbox", { method: "DELETE" });
      if (res.ok) {
        setEvents([]);
        setSelectedLiveId(null);
      }
    } catch {
      setLiveError("Không thể xóa toàn bộ hộp thư.");
    }
  }

  async function handleAnalyzeLivePasted(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedLive || liveAiLoading) return;
    const text = pasteContent.trim();
    if (!text) {
      setLiveError("Hãy dán nội dung đầy đủ của tin nhắn để AI phân tích sâu.");
      return;
    }
    setLiveError(null);
    setLiveAiLoading(true);
    try {
      const data = await requestRiskAnalysis(
        { type: "message", content: text },
        "Không thể kết nối máy chủ phân tích. Vui lòng thử lại."
      );
      setLiveAiResults((prev) => ({ ...prev, [selectedLive.id]: data }));
    } catch (err) {
      setLiveError(
        err instanceof AnalyzeRequestError
          ? err.message
          : "Không thể kết nối máy chủ phân tích. Vui lòng thử lại."
      );
    } finally {
      setLiveAiLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy">Hộp thư bảo vệ</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Nhận cảnh báo lừa đảo tự động từ Chrome Extension (Zalo Web, Messenger, Gmail) hoặc chia sẻ từ thiết bị (PWA).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowChannels((v) => !v)}
          >
            <KeyRound aria-hidden="true" className="size-4" />
            {showChannels ? "Ẩn kết nối" : `Kênh kết nối (${channels.length})`}
          </Button>
          <a
            href="/api/extension/download"
            download="trustpay-ai-guardian-extension.zip"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download aria-hidden="true" className="size-4" />
            Cài Extension
          </a>
          <Button type="button" variant="outline" size="sm" onClick={() => setShowGuideModal(true)}>
            <BookOpen aria-hidden="true" className="size-4" />
            Hướng dẫn cài đặt
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void refreshLiveInbox(false)}
          >
            <RefreshCw aria-hidden="true" className={cn("size-4", refreshing && "animate-spin")} />
            Làm mới
          </Button>
        </div>
      </div>

      {showChannels && (
        <ChannelManager
          channels={channels}
          onChannelsChange={setChannels}
        />
      )}

      {liveError && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertTitle>Có lỗi xảy ra</AlertTitle>
          <AlertDescription>{liveError}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-border shadow-sm lg:col-span-5">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-lg text-navy">
                <MessageSquare aria-hidden="true" className="size-5 text-primary" />
                Sự kiện đã nhận
              </CardTitle>
              {events.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleClearAllEvents()}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                >
                  Xóa tất cả
                </Button>
              )}
            </div>
            <CardDescription>
              {events.length === 0
                ? "Chưa có tin nhắn thật nào được gửi về."
                : `${events.length} tin đã kiểm tra · ${liveRiskyCount} tin có dấu hiệu rủi ro · ${unreadCount} chưa đọc.`}
            </CardDescription>
          </CardHeader>

          <CardContent className="p-0">
            {events.length === 0 ? (
              <div className="space-y-3 p-6 text-center text-sm text-muted-foreground">
                <p>
                  Mở bảng <strong>Kênh kết nối</strong> ở trên để tạo token cho Chrome Extension hoặc bấm{" "}
                  <strong>Gửi tin thử nghiệm thật</strong>.
                </p>
                {!showChannels && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setShowChannels(true)}>
                    Mở cài đặt kết nối
                  </Button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {events.map((evt) => {
                  const effScore = evt.aiSummary?.score ?? evt.quickScore;
                  const effLevel = evt.aiSummary?.level ?? evt.quickLevel;
                  const p = getLevelPresentation(effLevel);
                  const active = evt.id === selectedLiveId;
                  const unread = !evt.readAt;
                  const platformName =
                    PLATFORM_LABEL[evt.platform as InboxPlatform] ?? evt.platform;
                  return (
                    <li key={evt.id}>
                      <button
                        type="button"
                        onClick={() => void selectLiveEvent(evt)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active && "bg-accent/60"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
                            {unread && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Chưa đọc" />}
                            <span className="truncate">{evt.senderLabel}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {platformName} · {new Date(evt.receivedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-xs text-muted-foreground">{evt.excerpt}</p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Badge variant={p.variant} className="w-fit text-[11px]">
                            {p.label} · {effScore}/100
                          </Badge>
                          {evt.aiSummary && (
                            <Badge variant="outline" className="text-[10px]">
                              AI {evt.aiSummary.model === "nova" ? "Nova" : "Rule"}
                            </Badge>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-7">
          {!selectedLive ? (
            <Card className="flex min-h-[300px] items-center justify-center border-dashed border-border bg-card/60 p-8 text-center">
              <div className="max-w-sm space-y-2">
                <ScanSearch aria-hidden="true" className="mx-auto size-10 text-primary/60" />
                <h3 className="text-base font-semibold text-navy">Chưa chọn tin nhắn</h3>
                <p className="text-sm text-muted-foreground">
                  Các tin nhắn thật được Chrome Extension, Webhook hoặc Share Sheet gửi về sẽ hiển thị tại đây.
                </p>
              </div>
            </Card>
          ) : (
            <>
              <Card className="border-border shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle className="text-base text-navy">{selectedLive.senderLabel}</CardTitle>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <Badge variant="outline" className="text-[11px]">
                          {PLATFORM_LABEL[selectedLive.platform as InboxPlatform] ?? selectedLive.platform}
                        </Badge>
                        <Badge variant="secondary" className="text-[11px]">
                          {SOURCE_LABEL[selectedLive.source]}
                        </Badge>
                        <span className="font-mono">
                          {new Date(selectedLive.receivedAt).toLocaleString("vi-VN")}
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDeleteEvent(selectedLive.id)}
                      aria-label="Xóa tin nhắn"
                    >
                      <Trash2 aria-hidden="true" className="size-4 text-destructive" />
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Đoạn trích đã che số nhạy cảm
                    </p>
                    <p className="mt-1 whitespace-pre-line text-sm text-foreground">{selectedLive.excerpt}</p>
                  </div>

                  <QuickSummary
                    quick={{
                      score: selectedLive.quickScore,
                      level: selectedLive.quickLevel,
                      labels: selectedLive.quickSignals.map((s) => s.label),
                    }}
                  />

                  {selectedLive.aiSummary && (
                    <div className="space-y-2 rounded-xl border border-border bg-accent/30 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy">
                          <Cpu aria-hidden="true" className="size-4 text-primary" />
                          Kết quả AI lúc nhận tin ({selectedLive.aiSummary.model === "nova" ? "Nova Lite" : "Heuristic"})
                        </span>
                        <Badge variant={getLevelPresentation(selectedLive.aiSummary.level).variant}>
                          {getLevelPresentation(selectedLive.aiSummary.level).label} · {selectedLive.aiSummary.score}/100
                        </Badge>
                      </div>
                      <p className="text-sm text-foreground">{selectedLive.aiSummary.recommendation}</p>
                      <p className="text-xs text-muted-foreground">
                        Độ tin cậy: {Math.round(selectedLive.aiSummary.confidence * 100)}%
                      </p>
                    </div>
                  )}

                  {!liveAiResults[selectedLive.id] && (
                    <form onSubmit={(e) => void handleAnalyzeLivePasted(e)} className="space-y-2.5 border-t border-border pt-4">
                      <p className="text-xs text-muted-foreground">
                        Vì TrustPay không lưu toàn văn trong DB, hãy dán lại nội dung gốc nếu bạn muốn phân tích sâu bằng AI hoặc hỏi đáp tiếp:
                      </p>
                      <textarea
                        rows={3}
                        value={pasteContent}
                        onChange={(e) => setPasteContent(e.target.value)}
                        placeholder="Dán nội dung tin nhắn đầy đủ tại đây..."
                        maxLength={5000}
                        className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <Button type="submit" disabled={liveAiLoading || !pasteContent.trim()}>
                        {liveAiLoading ? (
                          <>
                            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                            Đang phân tích chi tiết...
                          </>
                        ) : (
                          <>
                            <Sparkles aria-hidden="true" className="size-4" />
                            Phân tích chi tiết bằng AI
                          </>
                        )}
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>

              {liveAiResults[selectedLive.id] && (
                <ExplainableReport result={liveAiResults[selectedLive.id]} />
              )}
            </>
          )}
        </div>
      </div>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowGuideModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="ext-install-guide-title"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Puzzle aria-hidden="true" className="size-5 text-primary" />
                  <h3 id="ext-install-guide-title" className="text-base font-bold text-navy">
                    Hướng dẫn cài Chrome / Edge Extension
                  </h3>
                  <Badge variant="outline" className="text-[11px]">
                    v0.1.15
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Gói extension đã cấu hình sẵn máy chủ <code>https://trust-pay-ai-rust.vercel.app</code> và bộ lọc Zalo Web / Messenger / Gmail.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() => setShowGuideModal(false)}
                aria-label="Đóng hướng dẫn"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>

            <ol className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-4 text-xs text-foreground list-decimal list-inside">
              <li>
                Bấm <strong>Tải gói Extension (.zip)</strong> bên dưới rồi giải nén ra một thư mục trên máy.
              </li>
              <li>
                Mở tab mới, truy cập <code>chrome://extensions</code> (hoặc <code>edge://extensions</code>) và bật{" "}
                <strong>Developer mode</strong> ở góc trên bên phải.
              </li>
              <li>
                Bấm <strong>Load unpacked</strong> rồi chọn thư mục vừa giải nén.
              </li>
              <li>
                Bấm <strong>Kênh kết nối</strong> tạo token (<code>tp_live_...</code>), mở biểu tượng <strong>TrustPay AI Guardian</strong> trên thanh công cụ trình duyệt → dán token → bấm <strong>Lưu cài đặt</strong>.
              </li>
              <li>
                <span>Yêu cầu mở sẵn 3 tab sau trên trình duyệt để extension tự động quét tin nhắn đến:</span>
                <ul className="mt-1.5 ml-4 space-y-1 list-disc text-primary">
                  <li>
                    <a href="https://www.facebook.com/messages" target="_blank" rel="noopener noreferrer" className="underline hover:opacity-80">
                      https://www.facebook.com/messages
                    </a>{" "}
                    <span className="text-muted-foreground">(Facebook Messages)</span>
                  </li>
                  <li>
                    <a href="https://chat.zalo.me/" target="_blank" rel="noopener noreferrer" className="underline hover:opacity-80">
                      https://chat.zalo.me/
                    </a>{" "}
                    <span className="text-muted-foreground">(Zalo Web)</span>
                  </li>
                  <li>
                    <a href="https://mail.google.com/" target="_blank" rel="noopener noreferrer" className="underline hover:opacity-80">
                      https://mail.google.com/
                    </a>{" "}
                    <span className="text-muted-foreground">(Gmail)</span>
                  </li>
                </ul>
              </li>
            </ol>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/api/extension/download"
                  download="trustpay-ai-guardian-extension.zip"
                  className={buttonVariants({ variant: "navy", size: "sm" })}
                >
                  <Download aria-hidden="true" className="size-4" />
                  Tải gói Extension (.zip)
                </a>
                <Button type="button" variant="outline" size="sm" onClick={() => void handleCopyExtensionsUrl()}>
                  {copiedExtUrl ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                  {copiedExtUrl ? "Đã chép link" : "Copy chrome://extensions"}
                </Button>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowGuideModal(false)}>
                Đóng
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuickSummary({ quick }: { quick: QuickScan | undefined }) {
  if (!quick) return null;
  const p = getLevelPresentation(quick.level);
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Quét nhanh (bộ lọc cục bộ):</span>
        <Badge variant={p.variant}>
          {p.label} · {quick.score}/100
        </Badge>
      </div>
      {quick.labels.length > 0 ? (
        <ul className="list-inside list-disc text-xs text-muted-foreground">
          {quick.labels.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Không thấy từ khóa hay liên kết đáng ngờ ở vòng quét nhanh.</p>
      )}
    </div>
  );
}
