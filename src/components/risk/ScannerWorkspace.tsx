"use client";

import * as React from "react";
import {
  AlertCircle,
  Clock,
  FileImage,
  Link2,
  Loader2,
  MessageSquareWarning,
  ScanSearch,
  Share2,
  Trash2,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { ExplainableReport } from "@/components/risk/ExplainableReport";
import {
  SCAN_PRESETS,
  appendScanHistory,
  getLevelPresentation,
  AnalyzeRequestError,
  requestRiskAnalysis,
  type ScanHistoryItem,
  type ScanType,
} from "@/lib/risk/client";
import { deleteSelectedScanHistory } from "@/lib/risk/scan-history";
import type { AnalyzeResponse } from "@/lib/risk/schema";
import { SHARED_STORAGE_KEY, parseSharedPayload } from "@/lib/share/shared-content";
import { cn } from "@/lib/utils";

const HISTORY_STORAGE_KEY = "trustpay_scan_history_v1";
const MAX_CONTENT_LEN = 5000;

const TABS: Array<{ type: ScanType; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { type: "message", label: "Tin nhắn SMS/Chat", icon: MessageSquareWarning },
  { type: "url", label: "Đường dẫn URL", icon: Link2 },
  { type: "image_text", label: "Văn bản từ ảnh", icon: FileImage },
];

function ReportSkeleton() {
  return (
    <Card className="border-border">
      <CardHeader className="space-y-3">
        <div className="h-5 w-44 animate-pulse rounded bg-muted" />
        <div className="h-20 w-full animate-pulse rounded-xl bg-muted" />
        <div className="h-2.5 w-full animate-pulse rounded-full bg-muted" />
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="h-16 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-16 w-full animate-pulse rounded-lg bg-muted" />
      </CardContent>
    </Card>
  );
}

export function ScannerWorkspace() {
  const [activeType, setActiveType] = React.useState<ScanType>("message");
  const [content, setContent] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<AnalyzeResponse | null>(null);
  const [history, setHistory] = React.useState<ScanHistoryItem[]>([]);
  const [displayedHistoryId, setDisplayedHistoryId] = React.useState<string | null>(null);
  const [selectingHistory, setSelectingHistory] = React.useState(false);
  const [selectedHistoryIds, setSelectedHistoryIds] = React.useState<Set<string>>(new Set());
  const [confirmClearHistory, setConfirmClearHistory] = React.useState(false);
  const [fromShare, setFromShare] = React.useState(false);
  const [savingToInbox, setSavingToInbox] = React.useState(false);
  const [savedToInbox, setSavedToInbox] = React.useState(false);
  const sharedHandled = React.useRef(false);

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as ScanHistoryItem[];
      if (Array.isArray(parsed)) setHistory(parsed.slice(0, 10));
    } catch {
      // Ignore invalid local storage payloads.
    }
  }, []);

  function persistHistory(next: ScanHistoryItem[]) {
    setHistory(next);
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors.
    }
  }

  function toggleHistorySelection(id: string) {
    setSelectedHistoryIds((selected) => {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function cancelHistorySelection() {
    setSelectingHistory(false);
    setSelectedHistoryIds(new Set());
  }

  function handleDeleteSelectedHistory() {
    const deletion = deleteSelectedScanHistory(history, selectedHistoryIds, displayedHistoryId);
    persistHistory(deletion.items);
    if (deletion.clearsDisplayedResult) {
      setContent("");
      setResult(null);
      setDisplayedHistoryId(null);
      setError(null);
    }
    cancelHistorySelection();
  }

  function handleDeleteAllHistory() {
    persistHistory([]);
    setContent("");
    setResult(null);
    setDisplayedHistoryId(null);
    setError(null);
    setConfirmClearHistory(false);
    cancelHistorySelection();
  }

  // Content shared from another app (Android share sheet, see src/app/share). Read once, then scanned.
  React.useEffect(() => {
    if (sharedHandled.current) return;
    sharedHandled.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get("from") !== "share") return;
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(SHARED_STORAGE_KEY);
      window.sessionStorage.removeItem(SHARED_STORAGE_KEY);
    } catch {
      // Storage unavailable: nothing to load.
    }
    window.history.replaceState(null, "", window.location.pathname);
    const shared = parseSharedPayload(raw);
    if (!shared) return;
    setActiveType(shared.type);
    setContent(shared.content);
    setFromShare(true);
    void runAnalyze(shared.type, shared.content);
    // runAnalyze reads state through arguments only; this runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAnalyze(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await runAnalyze(activeType, content);
  }

  async function runAnalyze(type: ScanType, text: string) {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Vui lòng nhập nội dung hoặc đường dẫn cần kiểm tra.");
      return;
    }
    if (trimmed.length > MAX_CONTENT_LEN) {
      setError(`Nội dung tối đa ${MAX_CONTENT_LEN} ký tự.`);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const data = await requestRiskAnalysis(
        { type, content: trimmed },
        "Không thể kết nối máy chủ phân tích. Vui lòng thử lại."
      );
      setResult(data);
      const entry: ScanHistoryItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date().toISOString(),
        request: { type, content: trimmed },
        response: data,
      };
      setDisplayedHistoryId(entry.id);
      setHistory((prev) => {
        const next = appendScanHistory(prev, entry, 10);
        try {
          window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors.
        }
        return next;
      });
    } catch (error) {
      setError(
        error instanceof AnalyzeRequestError
          ? error.message
          : "Không thể kết nối máy chủ phân tích. Vui lòng thử lại."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveShareToInbox() {
    if (savingToInbox || savedToInbox || !content.trim()) return;
    setSavingToInbox(true);
    try {
      const res = await fetch("/api/inbox/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform: activeType === "url" ? "web" : "sms",
          source: "pwa_share",
          sender: "Chia sẻ từ thiết bị",
          content: content.trim(),
          runAi: true,
        }),
      });
      if (res.ok) setSavedToInbox(true);
    } catch {
      // Best-effort save; scanner still works normally.
    } finally {
      setSavingToInbox(false);
    }
  }

  const presets = SCAN_PRESETS.filter((p) => p.type === activeType);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy">Bộ quét rủi ro lừa đảo</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Dán tin nhắn, đường dẫn hoặc chữ trích từ ảnh chụp màn hình để kiểm tra dấu hiệu bất thường.
        </p>
      </div>

      {fromShare ? (
        <Alert variant="info">
          <Share2 aria-hidden="true" className="size-4" />
          <AlertTitle>Đã nhận nội dung bạn chia sẻ</AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <span>
              TrustPay chỉ quét nội dung bạn chủ động chia sẻ, không tự đọc tin nhắn trên máy của bạn.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={savingToInbox || savedToInbox}
              onClick={() => void handleSaveShareToInbox()}
            >
              {savingToInbox
                ? "Đang lưu..."
                : savedToInbox
                  ? "Đã lưu vào Hộp thư bảo vệ"
                  : "Lưu vào Hộp thư bảo vệ"}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          <Share2 aria-hidden="true" className="mr-1.5 inline size-3.5 align-[-2px] text-primary" />
          Trên Android: mở TrustPay bằng Chrome, chọn &ldquo;Thêm vào màn hình chính&rdquo;. Sau đó trong ứng dụng tin
          nhắn, giữ vào tin đáng ngờ, chọn Chia sẻ rồi chọn TrustPay để quét ngay. Trên iPhone, hãy sao chép và dán vào ô bên dưới.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-6">
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-4">
              <CardTitle className="text-lg text-navy">Nội dung cần kiểm tra</CardTitle>
              <CardDescription>
                Chọn loại dữ liệu đầu vào hoặc bấm mẫu thử nhanh bên dưới.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="tablist" aria-label="Loại nội dung quét">
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeType === tab.type;
                  return (
                    <button
                      key={tab.type}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setActiveType(tab.type);
                        setError(null);
                      }}
                      className={cn(
                        "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors",
                        active
                          ? "border-primary bg-accent text-accent-foreground font-semibold"
                          : "border-border bg-card text-muted-foreground hover:bg-muted"
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className={tab.type === "message" ? "whitespace-nowrap text-[11px]" : undefined}>
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground">Mẫu thử nhanh:</span>
                <div className="flex flex-wrap gap-2">
                  {presets.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={loading}
                      onClick={() => {
                        setContent(preset.content);
                        setError(null);
                      }}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>

              {error && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" className="size-4" />
                  <AlertTitle>Không thể phân tích</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <form onSubmit={handleAnalyze} className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="scan-content">
                      {activeType === "url"
                        ? "Đường dẫn (URL)"
                        : activeType === "image_text"
                          ? "Văn bản sao chép từ ảnh chụp màn hình"
                          : "Nội dung tin nhắn SMS / Chat"}
                    </Label>
                    <span className="font-mono text-xs text-muted-foreground">
                      {content.length}/{MAX_CONTENT_LEN}
                    </span>
                  </div>

                  {activeType === "url" ? (
                    <Input
                      id="scan-content"
                      type="text"
                      placeholder="https://example.com/..."
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      disabled={loading}
                      maxLength={MAX_CONTENT_LEN}
                    />
                  ) : (
                    <textarea
                      id="scan-content"
                      rows={6}
                      placeholder={
                        activeType === "image_text"
                          ? "Dán đoạn chữ bạn đọc được từ ảnh chụp màn hình..."
                          : "Dán nội dung tin nhắn đáng ngờ tại đây..."
                      }
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      disabled={loading}
                      maxLength={MAX_CONTENT_LEN}
                      className="flex w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    />
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={loading} className="flex-1 sm:flex-none">
                    {loading ? (
                      <>
                        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                        Đang phân tích...
                      </>
                    ) : (
                      <>
                        <ScanSearch aria-hidden="true" className="size-4" />
                        Kiểm tra rủi ro
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={loading || !content}
                    onClick={() => {
                      setContent("");
                      setError(null);
                    }}
                  >
                    Xóa nội dung
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="border-border shadow-sm">
            <CardHeader
              className={cn(
                "flex flex-col gap-3 pb-3",
                selectingHistory
                  ? "lg:flex-row lg:items-center lg:justify-between"
                  : "sm:flex-row sm:items-center sm:justify-between"
              )}
            >
              <div className="flex items-center gap-2">
                <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
                <CardTitle className="text-sm font-semibold text-navy">
                  Lịch sử quét gần đây
                </CardTitle>
              </div>
              {history.length > 0 && (
                selectingHistory ? (
                  <div className="flex flex-nowrap items-center gap-1 sm:gap-2">
                    <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground" aria-live="polite">
                      Đã chọn {selectedHistoryIds.size} mục
                    </span>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="shrink-0 px-1.5 sm:px-3"
                      disabled={selectedHistoryIds.size === 0}
                      onClick={handleDeleteSelectedHistory}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      Xóa đã chọn
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0 px-1.5 sm:px-3"
                      onClick={cancelHistorySelection}
                    >
                      Hủy
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectingHistory(true);
                        setSelectedHistoryIds(new Set());
                        setConfirmClearHistory(false);
                      }}
                    >
                      Chọn mục xóa
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmClearHistory(true)}
                      aria-label="Xóa tất cả lịch sử quét"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      Xóa tất cả
                    </Button>
                  </div>
                )
              )}
            </CardHeader>
            <CardContent>
              {confirmClearHistory && (
                <div
                  className="mb-4 rounded-lg border border-risk-high/30 bg-risk-high-bg p-3"
                  role="group"
                  aria-labelledby="clear-scan-history-title"
                >
                  <p id="clear-scan-history-title" className="text-sm font-medium text-foreground">
                    Xóa toàn bộ lịch sử quét trong trình duyệt?
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Nội dung và báo cáo đang mở cũng sẽ được xóa.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button type="button" variant="destructive" size="sm" onClick={handleDeleteAllHistory}>
                      Xóa tất cả
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setConfirmClearHistory(false)}
                    >
                      Hủy
                    </Button>
                  </div>
                </div>
              )}
              {history.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Chưa có lượt quét nào trong phiên trình duyệt này.
                </p>
              ) : (
                <ul className="space-y-2">
                  {history.map((item) => {
                    const p = getLevelPresentation(item.response.level);
                    return (
                      <li key={item.id}>
                        {selectingHistory ? (
                          <label
                            className={cn(
                              "flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                              selectedHistoryIds.has(item.id)
                                ? "border-primary bg-accent/50"
                                : "border-border bg-card hover:bg-muted/60"
                            )}
                          >
                            <span className="flex min-w-0 flex-1 items-center gap-3">
                              <input
                                type="checkbox"
                                checked={selectedHistoryIds.has(item.id)}
                                onChange={() => toggleHistorySelection(item.id)}
                                className="size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              />
                              <span className="truncate font-medium text-foreground">
                                {item.request.content}
                              </span>
                            </span>
                            <Badge variant={p.variant} className="shrink-0">
                              {item.response.score}
                            </Badge>
                          </label>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveType(item.request.type);
                              setContent(item.request.content);
                              setResult(item.response);
                              setDisplayedHistoryId(item.id);
                              setError(null);
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-left text-xs transition hover:bg-muted/60"
                          >
                            <span className="truncate font-medium text-foreground">
                              {item.request.content}
                            </span>
                            <Badge variant={p.variant} className="shrink-0">
                              {item.response.score}
                            </Badge>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-6">
          {loading ? (
            <ReportSkeleton />
          ) : result ? (
            <ExplainableReport result={result} />
          ) : (
            <Card className="flex min-h-[320px] items-center justify-center border-dashed border-border bg-card/60 p-8 text-center">
              <div className="max-w-sm space-y-2">
                <ScanSearch aria-hidden="true" className="mx-auto size-10 text-muted-foreground/60" />
                <h3 className="text-base font-semibold text-navy">Chưa có kết quả phân tích</h3>
                <p className="text-sm text-muted-foreground">
                  Nhập tin nhắn hoặc đường dẫn bên trái và bấm &ldquo;Kiểm tra rủi ro&rdquo; để xem báo cáo chi tiết.
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
