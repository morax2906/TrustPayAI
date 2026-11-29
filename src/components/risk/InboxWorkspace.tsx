"use client";

import * as React from "react";
import { AlertCircle, Inbox, Loader2, MessageSquare, RotateCcw, ScanSearch, Sparkles } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { ExplainableReport } from "@/components/risk/ExplainableReport";
import { AnalyzeRequestError, getLevelPresentation, requestRiskAnalysis } from "@/lib/risk/client";
import { CHANNEL_LABEL, type InboxMessage } from "@/lib/risk/inbox-sim";
import type { AnalyzeResponse, Level } from "@/lib/risk/schema";
import { cn } from "@/lib/utils";

export type QuickScan = { score: number; level: Level; labels: string[] };

type InboxWorkspaceProps = {
  messages: InboxMessage[];
  quick: Record<string, QuickScan>;
};

const ARRIVAL_MS = 900;

/** Simulated inbox: messages "arrive" one by one and each gets a quick local check as it lands. */
export function InboxWorkspace({ messages, quick }: InboxWorkspaceProps) {
  const [arrived, setArrived] = React.useState(0);
  const [run, setRun] = React.useState(0);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [details, setDetails] = React.useState<Record<string, AnalyzeResponse>>({});
  const [loadingId, setLoadingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setArrived(0);
    const timer = window.setInterval(() => {
      setArrived((n) => {
        if (n >= messages.length) {
          window.clearInterval(timer);
          return n;
        }
        return n + 1;
      });
    }, ARRIVAL_MS);
    return () => window.clearInterval(timer);
  }, [messages.length, run]);

  // Newest first, like a phone inbox.
  const visible = messages.slice(0, arrived).reverse();
  const scanning = arrived < messages.length;
  const risky = messages.slice(0, arrived).filter((m) => quick[m.id]?.level !== "safe").length;
  const selected = messages.find((m) => m.id === selectedId) ?? null;

  async function analyzeDetail(m: InboxMessage) {
    if (details[m.id] || loadingId) return;
    setError(null);
    setLoadingId(m.id);
    try {
      const data = await requestRiskAnalysis(
        { type: "message", content: m.content },
        "Không thể kết nối máy chủ phân tích. Vui lòng thử lại."
      );
      setDetails((d) => ({ ...d, [m.id]: data }));
    } catch (e) {
      setError(e instanceof AnalyzeRequestError ? e.message : "Không thể kết nối máy chủ phân tích. Vui lòng thử lại.");
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy">Hộp thư mô phỏng</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Minh họa TrustPay tự kiểm tra từng tin nhắn ngay khi tin đến.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={scanning}
          onClick={() => {
            setSelectedId(null);
            setRun((r) => r + 1);
          }}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          Phát lại
        </Button>
      </div>

      <Alert variant="info">
        <Inbox aria-hidden="true" className="size-4" />
        <AlertTitle>Hộp thư mô phỏng. TrustPay không đọc tin nhắn thật của bạn.</AlertTitle>
        <AlertDescription>
          Các tin dưới đây là dữ liệu mẫu. Với tin nhắn thật trên Android, hãy giữ vào tin, chọn Chia sẻ rồi chọn TrustPay.
        </AlertDescription>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-border shadow-sm lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg text-navy">
              <MessageSquare aria-hidden="true" className="size-5 text-primary" />
              Tin nhắn đến
            </CardTitle>
            <CardDescription aria-live="polite">
              {scanning ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                  Đang nhận và quét nhanh tin nhắn ({arrived}/{messages.length})...
                </span>
              ) : (
                `Đã quét nhanh ${messages.length} tin: ${risky} tin có dấu hiệu rủi ro.`
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {visible.length === 0 ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-14 w-full animate-pulse rounded-lg bg-muted" />
                ))}
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {visible.map((m) => {
                  const q = quick[m.id];
                  const p = q ? getLevelPresentation(q.level) : null;
                  const active = m.id === selectedId;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(m.id);
                          setError(null);
                        }}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active && "bg-accent/60"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">{m.sender}</span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {CHANNEL_LABEL[m.channel]} · {m.time}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-xs text-muted-foreground">{m.content}</p>
                        {p && (
                          <Badge variant={p.variant} className="w-fit text-[11px]">
                            {p.label} · {q.score}/100
                          </Badge>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-7">
          {!selected ? (
            <Card className="flex min-h-[300px] items-center justify-center border-dashed border-border bg-card/60 p-8 text-center">
              <div className="max-w-sm space-y-2">
                <ScanSearch aria-hidden="true" className="mx-auto size-10 text-primary/60" />
                <h3 className="text-base font-semibold text-navy">Chọn một tin nhắn</h3>
                <p className="text-sm text-muted-foreground">
                  Mỗi tin đã được quét nhanh bằng bộ lọc cục bộ. Chọn một tin để xem lý do và phân tích chi tiết.
                </p>
              </div>
            </Card>
          ) : (
            <>
              <Card className="border-border shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base text-navy">{selected.sender}</CardTitle>
                    <span className="font-mono text-xs text-muted-foreground">
                      {CHANNEL_LABEL[selected.channel]} · {selected.time}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="whitespace-pre-line rounded-lg bg-muted/40 p-3 text-sm text-foreground">{selected.content}</p>
                  <QuickSummary quick={quick[selected.id]} />
                  {!details[selected.id] && (
                    <Button
                      type="button"
                      onClick={() => void analyzeDetail(selected)}
                      disabled={loadingId !== null}
                    >
                      {loadingId === selected.id ? (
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
                  )}
                  {!details[selected.id] && (
                    <p className="text-xs text-muted-foreground">Phân tích chi tiết tính 1 lượt trong 30 lượt quét mỗi ngày.</p>
                  )}
                </CardContent>
              </Card>

              {error && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" className="size-4" />
                  <AlertTitle>Không thể phân tích</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {details[selected.id] && <ExplainableReport result={details[selected.id]} />}
            </>
          )}
        </div>
      </div>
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
        <p className="text-xs text-muted-foreground">Chưa thấy dấu hiệu rủi ro rõ ràng. Điều này không khẳng định tin an toàn tuyệt đối.</p>
      )}
    </div>
  );
}