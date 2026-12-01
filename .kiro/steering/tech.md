# TrustPay AI: Tech Stack and Conventions

## Current state
Backend is in place: Prisma schema, NextAuth, transactions/import APIs, and `POST /api/analyze` with the two-layer risk engine (see `backend-status.md`). UI components (shadcn/ui) are Quyen's and may not exist yet. Items marked "Planned" are not necessarily installed.

## Stack
- Next.js 14.2 (App Router), React 18, TypeScript (strict), Tailwind 3.4, ESLint 8
- Planned: shadcn/ui, Prisma + PostgreSQL (Supabase free), NextAuth v4 (Credentials, email/password, JWT sessions), zod
- AI: Amazon Bedrock Nova Lite (`apac.amazon.nova-lite-v1:0`, region ap-southeast-1) with tool calling, reached through a proxy: Vercel -> API Gateway -> Lambda -> Bedrock (`lambda/`, `src/lib/risk/proxy.ts`). The Lambda owns the model ID; the app sends none. Local heuristic fallback. No OpenAI. (Haiku was the first choice, but access was not available.)
- Monitoring: Vercel logs only
- Deploy: Vercel plus Supabase prod

## Out of stack for MVP (v2)
S3, CloudWatch, SES, tesseract.js/OCR, Gmail API. Do not add them.

## Commands
- `npm run dev`, `npm run build`, `npm run lint`
- Typecheck: `npx tsc --noEmit`. Lint and typecheck must pass before submission.

## Risk engine (two layers)
1. **Deterministic layer:** punycode, typosquatting, domain age (RDAP; if unavailable, treat as unknown, not as a signal), bad TLDs, urgency keywords, sender mismatch, Google Safe Browsing.
2. **LLM layer (Nova Lite):** only aggregates and explains. Output must match a fixed JSON schema: `{score, level, signals[], evidence[], recommendation, confidence}`. Validate the output (for example with zod) and reject anything off-schema.

Guardrails:
- Anti-hallucination: every reason cites a signal or a quote from the source. Missing evidence lowers confidence.
- Anti-prompt-injection: separate system prompt, wrap user content in delimiters, ignore instructions found inside content, treat input as data. Keep a prompt-injection case in the eval set.
- Timeouts: Vercel Hobby functions time out at about 10s. Run the AI proxy call, Safe Browsing and RDAP in parallel with short per-call timeouts, and fall back to heuristics.
- Fallback: if the AI proxy or the model fails, use a circuit breaker and switch to local heuristics. The demo must not die.

## Trust API contract
```
POST /api/analyze
req: { type: "message"|"url"|"image_text", content: string, context?: "pre_transfer",
       amount?: number, recipient?: { name?: string, account?: string } }
res: { score: 0-100, level: "safe"|"caution"|"high",
       signals: [{code,label,evidence}], recommendation: string,
       confidence: 0-1, model: "nova"|"heuristic",
       spending?: {...}, scanId?: string }

POST /api/chat
req: { scanId: string, question: string (1-300) }
res: { answer: string, model: "nova"|"heuristic" }
```
`model` was "haiku" before 30/11 and is now "nova" (Nova Lite); tell Quyen. The fields marked `?` were added on 29/11 as optional, so older clients keep working. `recipient.account` is only used for a keyed-hash lookup; it is never stored with the scan, never put in `content`, and never sent to the LLM. Details are in the README.
`image_text` means text that the user pastes from a screenshot or image. Automatic OCR is still out of scope (v2); do not imply the server performs OCR.

Do not change this contract without telling Quyen (frontend) and updating the README.

## Cost discipline ($20 AWS budget)
- Nova Lite only for AI calls. No larger model for routine requests.
- Rate limit: about 30 scans/day and 100 chat/day for the demo account, enforced server-side in Postgres (a counter table per user per day). In-memory counters do not work on Vercel serverless. The chat limit applies to single-turn questions about a scan result only, not a free-form financial assistant.
- AWS Budget Alarm at $15. SES deferred (in-app alerts only).
- Avoid long agent loops in Kiro. Use cheaper models for boilerplate.

## Security and reliability
- Prisma on Supabase: use the pooled connection string for the app and a direct URL for migrations.
- AI proxy access: the Lambda uses its execution role (invoke one Bedrock model only). The app holds only `TRUSTPAY_AI_PROXY_URL` and `TRUSTPAY_AI_PROXY_SECRET` as server env vars (never `NEXT_PUBLIC_`). No AWS keys in Vercel.
- Secrets only in env vars. Never commit `.env*`, never log secrets or user content.
- Validate all API input at the boundary. Use Prisma (parameterized) only, no raw SQL with interpolation.
- Do not return stack traces to clients. Use try/catch with clear error states.
- `/api/health` plus a cron ping to Supabase/Vercel to prevent free-tier pause.
- Uploaded or pasted content is retained minimally and is deletable.
- Document env vars and the API contract in the README.
