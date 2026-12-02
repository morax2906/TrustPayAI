# TrustPay AI

**Your Personal AI Financial Guardian** — Think Before You Trust. Think Before You Pay.

Dự án tham gia cuộc thi (Việt Nam). Lõi sản phẩm là **Trust Layer**: phát hiện lừa đảo từ tin nhắn, URL và văn bản, kèm báo cáo có thể giải thích. Quản lý tài chính cá nhân (PFM) chỉ ở mức minh họa.

## Trạng thái

| Hạng mục | Trạng thái |
|---|---|
| Prisma schema, auth (email/password), `/api/health` | Xong |
| Giao dịch: CRUD, import CSV, dedup, seed demo | Xong (chưa kiểm thử với DB thật) |
| Phân loại giao dịch | Luật từ khóa xong; dòng chưa khớp được model xử lý qua proxy AI |
| Risk Engine, `POST /api/analyze`, rate limit | Xong: heuristic, Nova Lite qua proxy Lambda (hạ tầng đã thử riêng, app chưa chạy end-to-end với proxy thật), so với thói quen chi tiêu, RDAP, Safe Browsing |
| `POST /api/chat` | Xong (single-turn về một lần quét) |
| UI, trang tĩnh | Frontend (Quyen) và trang tĩnh (Quynh) |

## Thử trong 60 giây

1. `npm install` (tự chạy `prisma generate`)
2. Tạo `.env.local` và điền các biến cần thiết trong [bảng biến môi trường](#biến-môi-trường)
3. `npx prisma migrate dev` rồi `npm run db:seed`
4. `npm run dev` → mở http://localhost:3000
5. Đăng nhập bằng tài khoản mẫu từ seed: `nguyenvana@gmail.com` / `12345678`.
6. Luồng thử: dán một tin nhắn/URL đáng ngờ → xem báo cáo rủi ro → thử màn hình MoMo mô phỏng (pre-transfer).

## Stack

- Next.js 14.2 (App Router), React 18, TypeScript (strict), Tailwind 3.4, ESLint 8
- Prisma 6 + PostgreSQL (Supabase), NextAuth v4 (Credentials, JWT session), zod
- AI: Amazon Bedrock Nova Lite + tool calling, gọi qua proxy (Vercel -> API Gateway -> Lambda -> Bedrock, xem `lambda/README.md`); model ID do Lambda giữ; fallback heuristics local, không dùng OpenAI
- Deploy: Vercel + Supabase
- Dự kiến: shadcn/ui

## Lệnh

```bash
npm run dev            # dev server
npm run build          # production build
npm run lint           # ESLint
npm run typecheck      # tsc --noEmit
npm test               # unit test (node:test qua tsx)
npm run db:migrate     # prisma migrate dev (đọc .env.local)
npm run db:seed        # danh mục + tài khoản demo + 50 giao dịch (chạy một lần)
npm run eval           # precision/recall của engine heuristic trên eval/samples.json
npm run smoke:api      # smoke test end-to-end (cần `npm run dev` đang chạy; thêm URL nếu khác cổng 3000)
npm run smoke:bedrock  # kiểm tra truy cập Bedrock (cần biến AWS trong .env.local)
```

Lint và typecheck phải pass trước khi nộp.

## Biến môi trường

Khai báo trong `.env.local` (không commit `.env*`). Mẫu ở `.env.example`. Biến được kiểm tra bằng zod trong `src/lib/env.ts`.

| Biến | Bắt buộc | Mô tả |
|---|---|---|
| `DATABASE_URL` | Có | Chuỗi kết nối PostgreSQL qua pooler (Supabase, cổng 6543, `?pgbouncer=true`) |
| `DIRECT_URL` | Có (khi migrate) | Chuỗi kết nối trực tiếp (cổng 5432), dùng cho migration |
| `NEXTAUTH_SECRET` | Có | Secret ký session, tối thiểu 16 ký tự |
| `NEXTAUTH_URL` | Có ở production | Base URL của app (vd `http://localhost:3000`) |
| `TRUSTPAY_AI_PROXY_URL` | Không | URL đầy đủ của `POST /converse` trên API Gateway (https). Chỉ dùng phía server |
| `TRUSTPAY_AI_PROXY_SECRET` | Không | Secret dùng chung với Lambda (`PROXY_SHARED_SECRET`), tối thiểu 32 ký tự. Chỉ phía server, không đặt tiền tố `NEXT_PUBLIC_`, không commit. Thiếu URL hoặc secret thì dùng heuristic |
| `AI_DAILY_CAP` | Không | Trần số lượt gọi model mỗi ngày trên toàn hệ thống (mặc định 300). Vượt trần thì dùng heuristic. Tên cũ `HAIKU_DAILY_CAP` vẫn được đọc |
| `RISK_ENGINE` | Không | `v1` quay về luồng cũ (model xem mọi lượt quét). Mặc định (hoặc giá trị khác) là `v2`: luật chạy trước, chỉ các lượt mơ hồ hoặc có ngữ cảnh cảnh báo mới gọi model. Đặt `v1` để rollback mà không cần deploy lại code |
| `SAFE_BROWSING_API_KEY` | Không | Key Google Safe Browsing (Lookup API v4). Thiếu key thì bỏ qua bước này. Chỉ gửi scheme, host và path của URL, bỏ query |
| `ACCOUNT_ENCRYPTION_KEY` | Nên có | 32 byte ngẫu nhiên dạng base64, mã hóa số tài khoản người nhận. Tạo bằng `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Thiếu key thì chỉ lưu 4 số cuối và đối chiếu người nhận theo tên. Mất hoặc đổi key thì không giải mã được số tài khoản đã lưu |
| `DEMO_PASSWORD` | Không | Mật khẩu tài khoản demo khi seed và build nút đăng nhập nhanh (mặc định `Demo@12345`) |

Không cần `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` hay `BEDROCK_MODEL_ID` trên Vercel: app không còn gọi Bedrock trực tiếp. Các biến này chỉ dùng cho script cục bộ `npm run smoke:bedrock`.

Thiếu cấu hình proxy AI (URL hoặc secret) thì Risk Engine dùng heuristics local (`model: "heuristic"`).

## Trust API contract

```
POST /api/analyze
req:  { type: "message"|"url"|"image_text", content: string, context?: "pre_transfer",
        amount?: number, recipient?: { name?: string, account?: string } }
res:  { score: 0-100, level: "safe"|"caution"|"high",
        signals: [{code, label, evidence}], recommendation: string,
        confidence: 0-1, model: "nova"|"heuristic",
        spending?: { historyCount, medianExpense, maxExpense, ratio, recipientSeen, limitedHistory },
        scanId?: string }
```

- `content` dài tối đa 5000 ký tự.
- `amount`, `recipient`, `spending`, `scanId` là field tùy chọn mới thêm. Client cũ không gửi chúng vẫn chạy như trước.
- `amount` (số nguyên VND, 1 đến 2 tỷ): khi có, server so với các khoản chi 90 ngày gần nhất của chính người dùng và có thể thêm signal `amount_spike` (cao hơn mọi khoản chi trước và gấp từ 5 lần trung vị), `amount_above_usual` (trên phân vị 90 và gấp từ 3 lần trung vị). Response có thêm `spending`.
- `recipient.account` (6 đến 20 chữ số, cho phép khoảng trắng, `.`, `-`): chỉ dùng để tra "đã từng chuyển cho tài khoản này chưa" qua hash có khóa. Không lưu, không đưa vào `content`, không gửi cho model AI. Không có account thì đối chiếu theo `recipient.name` (không phân biệt hoa thường). Chưa từng giao dịch thì có signal `new_recipient`.
- Dưới 10 khoản chi trong 90 ngày (`spending.limitedHistory: true`): signal về số tiền và người nhận chỉ tính nửa trọng số, `confidence` tối đa 0.6, và `recommendation` có thêm câu nói rõ lịch sử còn ít.
- `scanId`: id của lần quét đã lưu, dùng cho `POST /api/chat`. Không có khi lưu lịch sử thất bại.
- Signal từ tra cứu ngoài (`src/lib/risk/network.ts`): `new_domain` (RDAP, tra thẳng registry theo bảng bootstrap của IANA: dưới 30 ngày +30 điểm, dưới 90 ngày +15; không có dữ liệu RDAP, ví dụ `.vn`, thì bỏ qua) và `safe_browsing_match` (+70). Mỗi lần tra có timeout 2 giây, lỗi hoặc hết giờ thì bỏ qua.
- `image_text` là văn bản người dùng dán từ ảnh chụp màn hình. Server **không** tự OCR (OCR là v2).
- `level` theo `score`: từ 70 là `high`, từ 35 là `caution`, dưới 35 là `safe` (ngưỡng tạm, có thể chỉnh).
- Schema zod nằm ở `src/lib/risk/schema.ts`. Endpoint đã chạy (`model` là `"nova"` khi proxy AI được cấu hình đủ và gọi thành công, ngược lại là `"heuristic"`; frontend không cần xử lý khác nhau). Giá trị cũ `"haiku"` không còn được trả về (đổi ngày 30/11, cần báo Quyen).
- Yêu cầu đăng nhập (cookie session). `signals[].evidence` trích đoạn trong nội dung hoặc mô tả dữ kiện (vd. tên miền). `signals` rỗng nghĩa là chưa thấy dấu hiệu, và `confidence` sẽ thấp (khoảng 0.4). UI không nên hiển thị "an toàn tuyệt đối".
- Mã signal mới (chỉ là chuỗi `code`, client cũ không bị ảnh hưởng): `advance_fee_request` (đòi nộp tiền trước để nhận việc, khoản vay hoặc nhiệm vụ; cần cả hành động nộp tiền lẫn ngữ cảnh việc làm/vay, và bỏ qua câu "không thu phí"), `premium_sms_lure` (dụ nhắn tin tính phí tới đầu số để nhận quà; cần cả cú pháp, câu nêu phí mỗi tin và lời dụ nhận quà). `guaranteed_return` đã được cân nhắc và không thêm vì trùng nghĩa với `investment_scam`, nên mẫu hứa mua lại/hoàn vốn được gộp vào `investment_scam`.
- Giới hạn 30 lần quét mỗi người mỗi ngày (giờ Việt Nam).
- Lỗi:

| HTTP | `error` | Khi nào |
|---|---|---|
| 400 | `invalid_json` | Body không phải JSON |
| 400 | `invalid_input` | Sai `type`, `content` rỗng hoặc dài hơn 5000 ký tự, `context` khác `pre_transfer`, `amount` không phải số nguyên dương, `recipient.account` sai định dạng |
| 401 | `unauthorized` | Chưa đăng nhập |
| 429 | `rate_limited` | Quá 30 lần quét trong ngày |
| 500 | `server_error` | Lỗi server |

Ví dụ:

```
POST /api/analyze
{ "type": "message", "content": "Tài khoản sẽ bị khóa, gửi mã OTP ngay lập tức", "context": "pre_transfer" }

200
{ "score": 65, "level": "caution",
  "signals": [
    { "code": "otp_request", "label": "Yêu cầu cung cấp mã OTP / mã xác thực", "evidence": "OTP" },
    { "code": "urgency", "label": "Tạo áp lực phải hành động gấp", "evidence": "sẽ bị khóa" },
    { "code": "pre_transfer_context", "label": "...", "evidence": "..." } ],
  "recommendation": "Tạm dừng chuyển tiền và xác minh người nhận qua kênh khác ...", "confidence": 0.8, "model": "heuristic" }
```

- Không đổi contract mà không thông báo frontend và cập nhật README này.

## `POST /api/chat`

Hỏi một câu về một lần quét của chính người dùng (single-turn, không nhớ câu trước).

```
req: { scanId: string, question: string (1-300 ký tự) }
res: { answer: string, model: "nova"|"heuristic" }
```

- Model chỉ nhận mức rủi ro, điểm và mã/nhãn signal đã lưu, không nhận nội dung đã quét (lịch sử không giữ nội dung đầy đủ). Câu hỏi được bọc trong `<question>` và coi là dữ liệu.
- Không có proxy AI, lỗi hoặc vượt trần thì trả lời theo mẫu soạn sẵn (`model: "heuristic"`) cho các loại câu hỏi: vì sao, nên làm gì, lỡ làm theo rồi, báo cáo ở đâu.
- Giới hạn 100 câu hỏi mỗi người mỗi ngày. Trần model cho chat dùng chung `AI_DAILY_CAP`, đếm mọi câu hỏi trong ngày.
- Lỗi: `400 invalid_json|invalid_input`, `401 unauthorized`, `404 not_found` (scan không có hoặc của người khác), `429 rate_limited`, `500 server_error`.

## Chia sẻ vào TrustPay (Android) và hộp thư mô phỏng

- **Chia sẻ vào TrustPay:** `src/app/manifest.ts` khai báo PWA với `share_target`. Sau khi cài TrustPay bằng Chrome Android ("Thêm vào màn hình chính"), TrustPay xuất hiện trong menu Chia sẻ của ứng dụng tin nhắn. `POST /share` nhận form (`title`, `text`, `url`), không lưu và không log nội dung, rồi chuyển tới `/share/receive` với nội dung trong phần `#` của URL (trình duyệt không gửi phần này lên server). Trang đó cất nội dung vào `sessionStorage` của tab, xóa khỏi thanh địa chỉ, rồi mở `/scan?from=share` (chưa đăng nhập thì qua `/login` trước). `/scan` tự quét nội dung một lần. iOS Safari không hỗ trợ share target, nên iPhone vẫn dán tay.
- **Hộp thư mô phỏng (`/inbox`):** 10 tin mẫu (3 tin an toàn) trong `src/lib/risk/inbox-sim.ts`. Khi mở trang, mọi tin được quét nhanh bằng heuristic trên server (không tốn lượt model, không tính vào giới hạn 30 lượt/ngày). Bấm "Phân tích chi tiết bằng AI" mới gọi `/api/analyze` và tính 1 lượt. Trang ghi rõ: "Hộp thư mô phỏng. TrustPay không đọc tin nhắn thật của bạn."

## API đã có

Mọi endpoint ngoài `/api/health` và `/api/auth/*` yêu cầu đăng nhập (cookie session NextAuth). Lỗi trả `{ "error": "<mã>" }`, không kèm stack trace.

### `GET /api/health`
`200 {"status":"ok","db":"up"}` hoặc `503 {"status":"degraded","db":"down"}`.

### `POST /api/auth/register`
```
req: { email, password (8-128 ký tự), name?, consent: true }
res: 201 { ok: true } | 400 invalid_input | 409 email_exists
```
`consent` phải là `true` (đồng ý xử lý dữ liệu theo Nghị định 13/2023). Đăng nhập dùng NextAuth: `POST /api/auth/callback/credentials` hoặc `signIn("credentials")` ở client.

### `GET /api/transactions`
Query (tùy chọn): `page` (mặc định 1), `limit` (1-100, mặc định 20), `type` (`income`|`expense`), `from`, `to` (`YYYY-MM-DD`).
```
res: { items: [{ id, date, amount, type, description, recipientName, recipientAccountLast4,
                 category: {slug, name} | null }],
       total, page, limit }
```
`amount` là số nguyên VND dương, hướng thu/chi nằm ở `type`.

### `POST /api/transactions`
```
req: { date: "YYYY-MM-DD", type: "income"|"expense", amount: số nguyên dương, description,
       recipientName?: string (tối đa 100), recipientAccount?: string (6-20 chữ số) }
res: 201 { id } | 400 invalid_input | 409 duplicate
```

### `DELETE /api/transactions/[id]`
`200 { ok: true }` hoặc `404 not_found`. Chỉ xóa được giao dịch của chính người dùng.

### `POST /api/transactions/categorize`
Gán danh mục cho các giao dịch của người dùng chưa có danh mục (tối đa 2000 dòng mỗi lần). `200 {"examined":n,"categorized":n,"byAi":n,"stillUncategorized":n}`. Giao dịch mới tạo hoặc import đã được phân loại tự động bằng luật từ khóa. Khi proxy AI được cấu hình, các dòng chi tiêu còn lại được model xử lý theo lô (tối đa 2 lô × 40 dòng mỗi lần gọi, 10 lô mỗi người mỗi ngày). Dòng chưa phân loại được giữ `category: null`.

### `POST /api/import`
`multipart/form-data`, trường `file` (CSV, tối đa 1 MB và 2000 dòng).
```
res: { totalRows, imported, duplicates, errors: [{line, reason}] (tối đa 20), errorCount }
     | 413 file_too_large | 422 invalid_format {message}
```
CSV cần cột ngày, nội dung, số tiền (một cột có dấu, hoặc hai cột ghi nợ/ghi có), và hai cột bắt buộc `recipient_name`, `recipient_account` (tên khác được chấp nhận: "Người nhận", "Số tài khoản", "STK"). Hai cột người nhận phải có trong header nhưng ô được để trống (lương, thanh toán thẻ). Số tài khoản sai định dạng làm dòng đó bị báo lỗi. Số tài khoản được mã hóa AES-256-GCM bằng khóa riêng của từng người dùng (HKDF từ `ACCOUNT_ENCRYPTION_KEY` và user id), kèm hash HMAC để tra cứu và 4 số cuối để hiển thị. Tên cột tiếng Việt hoặc tiếng Anh đều được. Ngày dạng `yyyy-MM-dd` hoặc `dd/MM/yyyy`. Hỗ trợ BOM và dấu phân cách `,` `;` tab. Import lại cùng một file không tạo bản ghi trùng.

## Cấu trúc code

```
prisma/schema.prisma        User, Category, Transaction, ScanHistory, ApiUsage
prisma/seed.ts              Danh mục, tài khoản demo, 50 giao dịch
scripts/bedrock-smoke.ts    Kiểm tra truy cập Bedrock
src/lib/env.ts              Kiểm tra biến môi trường
src/lib/auth.ts             Cấu hình NextAuth
src/lib/transactions/       Parse CSV, chuẩn hóa, dedup, service
src/lib/crypto/account.ts   Mã hóa số tài khoản người nhận
src/lib/risk/schema.ts      Schema contract của /api/analyze
src/lib/risk/pipeline.ts    Luồng quét: lịch sử chi tiêu, RDAP, Safe Browsing, heuristic, model AI
src/lib/risk/chat.ts        Hỏi đáp một lượt về kết quả quét
src/app/api/                Route handler (chỉ validate, gọi lib, trả JSON)
```

## Phạm vi MVP

- Auth + demo account
- Message Scanner, URL Scanner, Risk Engine, Explainable Report
- Trust Risk API + màn hình MoMo pre-transfer (mô phỏng)
- CSV import, transaction list, categorization, dashboard cơ bản
- Seed data, rate limit, `/api/health`, deploy
- Trang tĩnh: Landing, How to try in 60s, About, Privacy/Data Policy

**Hạn chế và roadmap v2:** OCR/image scan, trợ lý AI tài chính đa mục đích, budget/spending alerts, anomaly detection, savings goals, giao dịch định kỳ, Gmail monitoring, SES alerts. Chat chỉ single-turn về kết quả scan.

## Nguyên tắc

- Human-in-the-loop: AI không bao giờ tự chuyển tiền. Màn hình MoMo ghi rõ: "Đây là mô phỏng tích hợp; TrustPay không giữ tiền, không tự chuyển khoản."
- Mọi kết quả rủi ro phải giải thích được (trích tín hiệu/nguồn). Thiếu bằng chứng thì confidence thấp.
- Dữ liệu tối thiểu, có sự đồng ý rõ ràng, có thể thu hồi/xóa. Tham chiếu Nghị định 13/2023/NĐ-CP.

## Tài liệu nội bộ

- `.kiro/steering/`: nguồn chính thức cho product, structure, tech.
- `docs/NHAN_TASKS.md`, `docs/NHAN_SETUP_CHECKLIST.md`: việc của backend lead.
- `plan&idea/`: kế hoạch vận hành (local, không commit).
- `docs/archive/`: tài liệu lịch sử, không phải phạm vi build.
