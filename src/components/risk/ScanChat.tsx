"use client";

import * as React from "react";
import { AlertCircle, Loader2, MessageCircleQuestion, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { AnalyzeRequestError, CHAT_SUGGESTIONS, requestScanChat, type ScanChatAnswer } from "@/lib/risk/client";

type ScanChatProps = { scanId: string };

/** Single-turn questions about one scan result. Each question is answered on its own. */
export function ScanChat({ scanId }: ScanChatProps) {
  const [question, setQuestion] = React.useState("");
  const [asked, setAsked] = React.useState<string | null>(null);
  const [answer, setAnswer] = React.useState<ScanChatAnswer | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setQuestion("");
    setAsked(null);
    setAnswer(null);
    setError(null);
  }, [scanId]);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || loading) return;
    setLoading(true);
    setError(null);
    setAnswer(null);
    setAsked(text);
    try {
      setAnswer(await requestScanChat(scanId, text));
      setQuestion("");
    } catch (e) {
      setError(e instanceof AnalyzeRequestError ? e.message : "Không thể trả lời lúc này. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      <div>
        <h4 className="flex items-center gap-2 text-sm font-semibold text-navy">
          <MessageCircleQuestion aria-hidden="true" className="size-4 text-primary" />
          Hỏi về kết quả này
        </h4>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Mỗi câu hỏi được trả lời riêng, chỉ dựa trên kết quả quét ở trên.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {CHAT_SUGGESTIONS.map((s) => (
          <Button key={s} type="button" variant="outline" size="sm" disabled={loading} onClick={() => void ask(s)}>
            {s}
          </Button>
        ))}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <Input
          aria-label="Câu hỏi về kết quả quét"
          placeholder="Ví dụ: Link này có thật của ngân hàng không?"
          value={question}
          maxLength={300}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
        />
        <Button type="submit" disabled={loading || !question.trim()} className="shrink-0" aria-label="Gửi câu hỏi">
          {loading ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Send aria-hidden="true" className="size-4" />}
        </Button>
      </form>

      {loading && (
        <div className="space-y-2" aria-live="polite">
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {answer && asked && (
        <div className="space-y-1.5 rounded-lg bg-muted/40 p-3 text-sm" aria-live="polite">
          <p className="text-xs font-medium text-muted-foreground">Bạn hỏi: {asked}</p>
          <p className="whitespace-pre-line leading-relaxed text-foreground">{answer.answer}</p>
          <p className="text-[11px] text-muted-foreground">
            {answer.model === "haiku" ? "Trả lời bởi AI Haiku" : "Trả lời theo mẫu soạn sẵn"} · Chỉ mang tính tham khảo.
          </p>
        </div>
      )}
    </div>
  );
}