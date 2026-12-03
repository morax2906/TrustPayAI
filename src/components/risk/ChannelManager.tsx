"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import {
  CHANNEL_SOURCES,
  SOURCE_LABEL,
  type ChannelSourceValue,
  type IngestChannelDto,
} from "@/lib/inbox/schema";

type ChannelManagerProps = {
  channels: IngestChannelDto[];
  onChannelsChange: (next: IngestChannelDto[]) => void;
  onIngested: () => void;
};

const TEST_MESSAGES = [
  {
    platform: "zalo" as const,
    sender: "MoMo-Uu-Dai",
    content:
      "[MoMo] Chúc mừng bạn trúng thưởng 5.000.000đ! Nhận quà trước 23h tại http://m0m0.vn.xyz/qua hoặc gửi OTP 482913.",
  },
  {
    platform: "gmail" as const,
    sender: "Vietcombank Support",
    content:
      "[Vietcombank] Tài khoản 19034567891234 sẽ bị khóa trong 24h do chưa cập nhật sinh trắc học. Xác minh tại http://vcb-xacthuc.top.",
  },
];

export function ChannelManager({ channels, onChannelsChange, onIngested }: ChannelManagerProps) {
  const [name, setName] = React.useState("Chrome - Zalo & Messenger");
  const [source, setSource] = React.useState<ChannelSourceValue>("chrome_extension");
  const [autoAi, setAutoAi] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [newToken, setNewToken] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [testDone, setTestDone] = React.useState<string | null>(null);

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setError(null);
    setNewToken(null);
    setCreating(true);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), source, autoAi }),
      });
      const body = (await res.json()) as { channel?: IngestChannelDto; token?: string; error?: string };
      if (!res.ok || !body.channel || !body.token) {
        setError(
          body.error === "channel_limit"
            ? "Bạn đã đạt tối đa 10 kênh kết nối. Hãy thu hồi bớt kênh cũ."
            : "Không thể tạo kênh kết nối. Vui lòng thử lại."
        );
        return;
      }
      onChannelsChange([body.channel, ...channels]);
      setNewToken(body.token);
      setCopied(false);
    } catch {
      setError("Không thể kết nối máy chủ. Vui lòng thử lại.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleAutoAi(ch: IngestChannelDto) {
    if (busyId) return;
    setBusyId(ch.id);
    setError(null);
    try {
      const res = await fetch(`/api/channels/${ch.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoAi: !ch.autoAi }),
      });
      const body = (await res.json()) as { channel?: IngestChannelDto };
      if (res.ok && body.channel) {
        onChannelsChange(channels.map((item) => (item.id === ch.id ? body.channel! : item)));
      }
    } catch {
      setError("Không thể cập nhật cài đặt kênh.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/channels/${id}`, { method: "DELETE" });
      if (res.ok) {
        onChannelsChange(channels.filter((item) => item.id !== id));
      }
    } catch {
      setError("Không thể thu hồi kênh kết nối.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyToken() {
    if (!newToken) return;
    try {
      await navigator.clipboard.writeText(newToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable; user can select manually.
    }
  }

  async function handleSendTestMessage() {
    if (testing) return;
    setTesting(true);
    setError(null);
    setTestDone(null);
    const sample = TEST_MESSAGES[Math.floor(Math.random() * TEST_MESSAGES.length)];
    try {
      const res = await fetch("/api/inbox/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform: sample.platform,
          sender: sample.sender,
          content: sample.content,
          source: "manual_webhook",
          runAi: true,
        }),
      });
      if (!res.ok) {
        setError("Không thể gửi tin thử nghiệm vào Hộp thư thật.");
        return;
      }
      setTestDone("Đã gửi 1 tin nhắn thử nghiệm (có chứa OTP/số tài khoản mẫu) vào Hộp thư thật.");
      onIngested();
    } catch {
      setError("Lỗi kết nối khi gửi tin thử nghiệm.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card className="border-border shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg text-navy">
              <KeyRound aria-hidden="true" className="size-5 text-primary" />
              Kênh thu thập tin nhắn thật
            </CardTitle>
            <CardDescription className="mt-1">
              Tạo token cho Chrome Extension (Zalo Web, Messenger, Gmail) hoặc Webhook để tự động đẩy tin nghi ngờ vào đây.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={testing} onClick={() => void handleSendTestMessage()}>
            {testing ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Send aria-hidden="true" className="size-4" />}
            Gửi tin thử nghiệm thật
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {error && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>Có lỗi xảy ra</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {testDone && (
          <Alert variant="info">
            <ShieldCheck aria-hidden="true" className="size-4" />
            <AlertTitle>Đã ghi nhận vào Hộp thư thật</AlertTitle>
            <AlertDescription>{testDone}</AlertDescription>
          </Alert>
        )}

        {newToken && (
          <Alert variant="info">
            <KeyRound aria-hidden="true" className="size-4" />
            <AlertTitle>Sao chép Token ngay — chỉ hiển thị một lần</AlertTitle>
            <AlertDescription className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-background px-2.5 py-1 font-mono text-xs text-foreground border border-border">
                  {newToken}
                </code>
                <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyToken()}>
                  {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                  {copied ? "Đã chép" : "Sao chép"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Mở Chrome Extension <strong>TrustPay AI Guardian</strong> (thư mục{" "}
                <code>extensions/chrome-guardian</code>), dán token này vào phần Cài đặt để quét trực tiếp trên Zalo Web, Messenger và Gmail.
              </p>
            </AlertDescription>
          </Alert>
        )}

        <form onSubmit={(e) => void handleCreate(e)} className="grid gap-3 rounded-xl border border-border bg-muted/30 p-4 sm:grid-cols-12">
          <div className="space-y-1.5 sm:col-span-5">
            <Label htmlFor="channel-name">Tên thiết bị / kênh</Label>
            <Input
              id="channel-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Chrome máy công ty"
              maxLength={80}
              required
            />
          </div>

          <div className="space-y-1.5 sm:col-span-4">
            <Label htmlFor="channel-source">Loại nguồn</Label>
            <select
              id="channel-source"
              value={source}
              onChange={(e) => setSource(e.target.value as ChannelSourceValue)}
              className="flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {CHANNEL_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end sm:col-span-3">
            <Button type="submit" className="w-full" disabled={creating || !name.trim()}>
              {creating ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Plus aria-hidden="true" className="size-4" />}
              Tạo token
            </Button>
          </div>

          <div className="sm:col-span-12">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={autoAi}
                onChange={(e) => setAutoAi(e.target.checked)}
                className="size-4 rounded border-input accent-primary"
              />
              <span>
                Tự động chạy AI phân tích sâu trong RAM khi phát hiện tin đáng ngờ (&ge; 30/100 điểm), không lưu toàn văn vào DB.
              </span>
            </label>
          </div>
        </form>

        {channels.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Chưa có kênh kết nối nào. Tạo token ở trên để gắn Chrome Extension hoặc dùng nút{" "}
            <strong>Gửi tin thử nghiệm thật</strong>.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {channels.map((ch) => (
              <li key={ch.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">{ch.name}</span>
                    <Badge variant="outline" className="text-[11px]">
                      {SOURCE_LABEL[ch.source]}
                    </Badge>
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      ••••{ch.lastFour}
                    </code>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {ch.lastSeenAt
                      ? `Hoạt động gần nhất: ${new Date(ch.lastSeenAt).toLocaleString("vi-VN")}`
                      : "Chưa nhận sự kiện nào"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={ch.autoAi ? "secondary" : "outline"}
                    disabled={busyId === ch.id}
                    onClick={() => void handleToggleAutoAi(ch)}
                  >
                    <Sparkles aria-hidden="true" className="size-3.5" />
                    {ch.autoAi ? "Auto-AI: Bật" : "Auto-AI: Tắt"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busyId === ch.id}
                    onClick={() => void handleDelete(ch.id)}
                    aria-label={`Thu hồi ${ch.name}`}
                  >
                    <Trash2 aria-hidden="true" className="size-4 text-destructive" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
