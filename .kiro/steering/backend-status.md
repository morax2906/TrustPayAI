# TrustPay AI: Backend Status and Patterns (Nhan)

Cập nhật file này khi hoàn thành một mốc D*. Lịch chi tiết: `docs/NHAN_TASKS.md`. Các việc thủ công: `docs/NHAN_SETUP_CHECKLIST.md`.

## Đã có (D0, D1)
- Prisma schema: `User`, `Category`, `Transaction`, `ScanHistory`, `ApiUsage`, enum `TxType`, `UsageKind`. Migrations nằm trong `prisma/migrations/`.
- Auth: NextAuth Credentials + JWT (`src/lib/auth.ts`, `session.ts`), đăng ký ở `/api/auth/register` (bắt buộc `consent: true`).
- `/api/health`, `/api/transactions`, `/api/transactions/[id]`, `/api/import`.
- `src/lib/transactions/`: CSV parser, normalize, dedup, service, unit test (`npm test`).
- Seed: 10 danh mục, `nguyenvana@gmail.com` / `12345678` (tài khoản test cho ban giám khảo, mật khẩu cố định trong `prisma/seed.ts`), 50 giao dịch. `scripts/bedrock-smoke.ts`.

## Đã có (D3, D5 phần lớn)
- `POST /api/analyze` (contract trong README, đã báo Quyen qua README). Luồng: session, validate, `consumeScan` (50/ngày/người), `haikuAllowed` (trần Haiku toàn hệ thống), `analyze`, `saveScan` (best effort).
- `src/lib/risk/`: `schema.ts` (zod; ngưỡng 70 = high, 35 = caution, tạm thời), `heuristic.ts` (lớp tất định, offline), `llm.ts` (Haiku qua Bedrock Converse + tool calling), `analyze.ts` (điều phối + fallback), `usage.ts` (giới hạn ngày, trần Haiku), `history.ts` (lưu hash + excerpt đã che số + `result` chỉ gồm code/label, không lưu evidence).
- Guardrail LLM: nội dung người dùng bọc trong `<content>`; khối "findings" chỉ chứa signal code; signal của model phải có evidence nằm trong nội dung gốc (tối thiểu 4 ký tự), nếu không thì bị loại; điểm tất định là mức sàn; không có signal nào của model được xác minh thì giữ nguyên điểm và recommendation tất định; recommendation của model chỉ dùng khi cùng level; circuit breaker 3 lần lỗi thì nghỉ 60 giây; timeout 5 giây.
- Heuristic: OTP chỉ tính khi là yêu cầu (động từ gửi/cung cấp/đọc... gần "OTP"), không tính tin nhắn thông báo OTP hay lời cảnh báo "không chia sẻ". Prompt injection tự nó đủ lên `caution` (40). Bỏ ký tự zero-width trước khi so khớp. Quét tối đa 20 URL.
- `eval/samples.json` (88 mẫu sau khi merge 29/11) + `npm run eval` + `src/lib/risk/eval.test.ts` (chạy trong `npm test`, làm cổng hồi quy). Mẫu do mình viết cùng lúc với rule nên số precision/recall chỉ là kiểm tra hồi quy, không phải độ chính xác thật.

## Đã có (D4)
- `src/lib/risk/network.ts`: detector có mạng, `/api/analyze` gọi qua `pipeline.ts` (song song với tra lịch sử chi tiêu); `analyze(req, { network: true })` vẫn dùng được. Safe Browsing (cần `SAFE_BROWSING_API_KEY`, không có key thì bỏ qua; khớp thì +70 điểm, chỉ tin URL đã gửi đi; chỉ gửi scheme, host, path, bỏ query và fragment) và tuổi tên miền qua RDAP (tra thẳng registry theo bảng bootstrap của IANA, cache 24 giờ; `rdap.org` trả 403 cho client tự động nên không dùng). Tên miền dưới 30 ngày +30 điểm, dưới 90 ngày +15. Tối đa 3 tên miền mỗi lần, bỏ qua IP, link rút gọn và tên miền chính thức của brand. TLD không có RDAP (ví dụ .vn), lỗi hoặc timeout (2 giây mỗi lần gọi) đều là unknown, không thành signal.
- `brand_link_mismatch` trong `heuristic.ts` (+35 điểm): tin tự nhận từ brand ("MoMo thông báo", "[Vietcombank]") nhưng link trỏ tới tên miền không chính thức. API không có trường người gửi, nên đây là cách xấp xỉ sender mismatch dựa trên nội dung. Contract không đổi. `analyzeHeuristic(req, extra)` vẫn đồng bộ và offline; tín hiệu mạng được truyền vào qua `extra`.
- Quyền riêng tư: URL trong nội dung được gửi tới Google Safe Browsing, tên miền gửi tới registry RDAP. Nội dung tin nhắn không gửi đi.
- Eval: 68 mẫu (7 mẫu D4). Test mới: `network.test.ts`, `sender-mismatch.test.ts` (dùng fetch giả, không gọi mạng).

## Đã có (D2)
- Phân loại giao dịch: luật từ khóa (`src/lib/transactions/categorize.ts`) tự chạy khi tạo hoặc import. `POST /api/transactions/categorize` phân loại lại các dòng còn `categoryId = null`; nếu Bedrock cấu hình thì Haiku xử lý các dòng chi tiêu chưa khớp (`categorize-llm.ts`, tối đa 2 lô × 40 dòng mỗi lần gọi, 10 lô/người/ngày qua `UsageKind.categorize`, tính chung vào `HAIKU_DAILY_CAP`). Đầu ra giới hạn trong danh sách danh mục cố định. Chưa thử với AWS thật.
- Tài liệu: `docs/TECHNICAL_FAQ.md` (10 câu cho pitch, đã nói rõ các giới hạn).

## Đã có (hạ tầng)
- Supabase dev đã có migration `init`, `categorize_usage`, `enable_rls` (RLS bật, không policy, Prisma bypass bằng role owner) và đã seed. `DIRECT_URL` dùng session pooler vì host direct chỉ IPv6.
- `npm run smoke:api` (`scripts/smoke-api.mjs`): đăng nhập `nguyenvana@gmail.com` rồi kiểm tra health, transactions, analyze, categorize. Đã chạy qua 10/10 với engine heuristic.
- `error.txt` (không commit): danh sách việc chưa làm được hoặc lỗi gặp phải.

## Đã có (29/11, làm trên `nhan-trust-context`, đã merge vào `nhan` ở commit `689c8f1`)
- So với thói quen chi tiêu: `/api/analyze` nhận thêm `amount`, `recipient {name, account}` (tùy chọn), trả thêm `spending`, `scanId` (tùy chọn). `src/lib/risk/spending.ts` (90 ngày, trung vị, p90; dưới 10 khoản chi thì nửa trọng số, confidence tối đa 0.6, recommendation ghi rõ). `src/lib/risk/pipeline.ts` chạy song song lịch sử chi tiêu và tra cứu URL rồi mới gọi engine.
- `Transaction` có `recipientName`, `recipientAccountEnc` (AES-256-GCM, khóa riêng từng user bằng HKDF từ `ACCOUNT_ENCRYPTION_KEY` + userId), `recipientAccountHash` (HMAC để tra), `recipientAccountLast4`. Migration `20261129100000_transaction_recipient` chưa chạy trên Supabase. CSV bắt buộc header `recipient_name`, `recipient_account` (ô được trống).
- Heuristic mới: `delivery_scam`, `job_scam`, `wrong_transfer`, `investment_scam`, teencode (0tp, bj khoa, ck, ib), yêu cầu ảnh CCCD, câu prompt injection nhắm vào điểm số. Khi merge, giữ `brand_link_mismatch` và `network.ts` của `nhan`, bỏ `external.ts` của nhánh kia; Safe Browsing được thêm bước bỏ query và fragment.
- Eval sau merge: 88 mẫu, precision 0.976, recall 0.953. Ba mẫu vẫn sai từ trước merge: `s13q` (EVN dọa cắt điện), `s16q` (phí giải ngân khoản vay), `n10q` (cảnh báo OTP thật bị báo nhầm). Vì vậy `eval.test.ts` đang đỏ. Sáu mẫu trùng id đã đổi thành `vs17`, `vn14` đến `vn18`.
- `POST /api/chat` (`src/lib/risk/chat.ts`): hỏi một lượt về scan đã lưu, Haiku chỉ thấy level/score/code/label, fallback mẫu soạn sẵn. 100 câu/ngày/người, trần Haiku chung `HAIKU_DAILY_CAP`.
- UI: MoMo mô phỏng có ô số tài khoản, báo cáo có khối "So với thói quen chi tiêu" và khung hỏi đáp (`ScanChat.tsx`), sổ giao dịch có cột người nhận.
- Chia sẻ vào TrustPay (Android PWA share target): `src/app/manifest.ts`, `src/app/share/route.ts` (POST form, chuyển nội dung qua fragment `#`, không lưu), `src/app/share/receive`, `src/lib/share/shared-content.ts`. `/scan?from=share` tự quét một lần. Icon PWA sinh ở `/pwa-icon/[size]` (edge runtime, vì next/og lỗi prerender trên Windows ở Node runtime). Không có service worker (Chrome Android từ bản 108 không cần để cài).
- Hộp thư mô phỏng `/inbox`: `src/lib/risk/inbox-sim.ts` (10 tin, 3 an toàn, test khóa kết quả), quét nhanh bằng heuristic trên server, phân tích chi tiết mới gọi `/api/analyze`.
- Login: đã đăng nhập mà vào `/login?callbackUrl=...` thì đi tới callbackUrl thay vì `/dashboard`.
- Trang tĩnh khi merge: About và How to try lấy bản của Quynh, layout `(marketing)` lấy bản của Quyen (Navbar/Footer của Quynh hiện không dùng). `.env.example` được giữ lại và có thêm `ACCOUNT_ENCRYPTION_KEY`.
- File UI của Quyen đã sửa: `MockMomoWorkspace`, `ExplainableReport`, `TransactionsWorkspace`, `CsvImportPanel`, `ScannerWorkspace`, `AppShell`, trang login. File mới: `ScanChat`, `InboxWorkspace`, `ShareReceiver`. Cần báo Quyen.

## Chưa có
Dashboard API (D6), deploy và cron (D7). Luồng chia sẻ chưa thử trên điện thoại Android thật (cần HTTPS, tức là sau khi deploy).
Đã kiểm thử với DB thật (Supabase dev) bằng `npm run smoke:api`, nhưng trước khi có migration `transaction_recipient` và `/api/chat`. Smoke test Bedrock trực tiếp (`npm run smoke:bedrock`) không còn là đường chạy của app. Lớp model (analyze, categorize, chat) được thử bằng client giả và bằng adapter + handler proxy chạy cùng tiến trình (`lambda-proxy-compat.test.ts`). Hạ tầng AWS đã được thử riêng (401 khi thiếu secret, 200 với `answer_question`), nhưng app chưa chạy end-to-end với proxy thật từ Vercel.

## Đã có (30/11): tích hợp proxy AI
- Luồng: app -> `src/lib/risk/proxy.ts` (`proxySend`, fetch phía server) -> API Gateway `POST /converse` -> Lambda `trustpayai-api` -> Bedrock Nova Lite. Mã Lambda ở `lambda/` (xem `lambda/README.md`). App không còn gọi Bedrock SDK trực tiếp và không gửi model ID; Lambda giữ `apac.amazon.nova-lite-v1:0`.
- Env phía app: `TRUSTPAY_AI_PROXY_URL`, `TRUSTPAY_AI_PROXY_SECRET` (chỉ server, tối thiểu 32 ký tự). `isAiProxyConfigured()` thay `isBedrockConfigured()`; thiếu một trong hai thì dùng heuristic. Không cần khóa AWS trên Vercel.
- Contract đổi: `model` là `"nova"|"heuristic"` (trước là `"haiku"`). Tên hàm đổi: `analyzeWithLlm`, `answerWithLlm`, `categorizeBatchWithLlm`, `llmAllowed`, `chatLlmAllowed`. Trần chi phí: `AI_DAILY_CAP` (vẫn đọc tên cũ `HAIKU_DAILY_CAP`), đếm `ScanHistory.model = "nova"`. Cột `model` là chuỗi nên không có migration; các dòng cũ có `"haiku"` (nếu có) không còn được tính vào trần.
- Lỗi proxy (`AiProxyError`: unauthorized, throttled, timeout, server_error, upstream, network, invalid_response...) đều đi vào nhánh fallback heuristic và circuit breaker cũ. Log chỉ có mã cố định, không có nội dung hay secret.

## Đã có (login)
- Đã bỏ nút "Đăng nhập nhanh tài khoản Demo" và biến `DEMO_PASSWORD` / `NEXT_PUBLIC_DEMO_PASSWORD`. Trang `/login` chỉ còn form email và mật khẩu. Tài khoản test của ban giám khảo là `nguyenvana@gmail.com` / `12345678` (tạo bằng `npm run db:seed`). User cũ `demo@trustpay.ai`, nếu còn trong DB, không bị xóa. Trang `how-to-try` (của Quynh) và README đã cập nhật. `docs/DEMO_CLICK_PATH.md` và `docs/NHAN_SETUP_CHECKLIST.md` vẫn ghi tài khoản cũ.

## Quyết định đã chốt
- Model (30/11): Nova Lite `apac.amazon.nova-lite-v1:0` qua proxy Lambda (Haiku không truy cập được, `AccessDeniedException`). Lambda giữ model ID. Code app không gửi `temperature`; Lambda cho phép `temperature` nhưng chưa quyết định dùng greedy decoding.
- Chi phí: đăng ký đang mở nên giới hạn theo người dùng không đủ chặn chi phí. `AI_DAILY_CAP` (mặc định 300 lượt model/ngày, đếm trong `ScanHistory`) là trần toàn hệ thống; vượt trần hoặc lỗi khi đếm thì dùng heuristic. Chưa biết giá Nova nên con số 300 cần chỉnh sau khi có giá thật.
- D2: luật theo từ khóa chạy trước, model chỉ xử lý các dòng chưa khớp, theo batch có giới hạn số batch mỗi request (Vercel Hobby timeout khoảng 10 giây). Dòng còn lại để `categoryId = null`, có endpoint phân loại lại.
- `POST /api/chat` chỉ single-turn về một scan đã lưu, model không thấy nội dung đã quét.
- 29/11: thêm vào MVP theo quyết định của Nhan: so với thói quen chi tiêu, chia sẻ vào TrustPay trên Android (thay cho "AI tự đọc tin nhắn", vì web không đọc được SMS/Zalo), hộp thư mô phỏng (ghi rõ là mô phỏng). Đọc Gmail và app Android native vẫn là v2.
- Số tài khoản người nhận: không dùng thông tin cá nhân làm khóa (dễ đoán, đổi email là mất dữ liệu); dùng khóa server ngẫu nhiên + HKDF theo userId.
- Đã bỏ S3, CloudWatch khỏi checklist. WHOIS đổi thành RDAP (không có dữ liệu thì `unknown`).

## Việc còn mở
- Ý tưởng chưa quyết định: app Android đọc SMS trực tiếp rồi đẩy về `/inbox` (nhánh thử `nhan-android-sms`, mô tả trong `docs/ANDROID_SMS_BRIDGE.txt`). Hiện vẫn nằm ngoài phạm vi: app Android native là v2 và `product.md` ghi TrustPay không đọc tin nhắn thật. Không làm cho tới khi chốt phạm vi.
- `npm audit`: `next@14.2.35` có advisory critical, sửa cần Next 16. Chưa quyết định nâng cấp. `plan&idea/DEVELOPMENT_PLAN.md` vẫn nhắc S3, CloudWatch, WHOIS.
- Chưa chọn: có endpoint xóa dữ liệu người dùng không (cần cho Nghị định 13/2023; `ScanHistory` đã có cascade khi xóa user).
- `/api/auth/register` chưa có giới hạn tốc độ theo IP, nên ai cũng tạo được nhiều tài khoản. Đã chặn phần chi phí Haiku bằng trần toàn hệ thống, nhưng chưa chặn spam đăng ký.
- `contentHash` trong `ScanHistory` là sha256 không salt, có thể đối chiếu ngược với nội dung đoán được. Chấp nhận được cho MVP, ghi lại để biết.
- `/api/analyze` và `/api/chat` export `maxDuration = 10`. Haiku timeout 5 giây, tra mạng 2 giây (song song với DB) cộng các lần gọi DB vẫn sát giới hạn 10 giây của Vercel Hobby, cần đo sau khi deploy.
- Migration `20261129100000_transaction_recipient` chưa chạy trên Supabase dev, cần `npx prisma migrate deploy` rồi seed lại. `ACCOUNT_ENCRYPTION_KEY` chưa có trong `.env.local` và Vercel. Mất hoặc đổi khóa thì không giải mã được số tài khoản đã lưu.
- `ScannerWorkspace` (của Quyen) lưu nội dung quét đầy đủ vào `localStorage`, trái với nguyên tắc lưu tối thiểu. Chưa sửa.
- Heuristic chưa có: sender thật (API không có trường người gửi), RDAP cho .vn (không có dịch vụ RDAP). Safe Browsing chỉ chạy khi có key. Teencode mới phủ một phần (0tp, bj khoa, ck, ib). Nguồn chỉ dẫn báo cáo lừa đảo trong chat (`canhbao.ncsc.gov.vn`) cần kiểm tra lại trước khi nộp.
- Việc thủ công còn lại: Supabase, migration, seed, Budget Alarm, IAM, smoke test (xem `docs/NHAN_SETUP_CHECKLIST.md`).

## Mẫu code cần giữ
- Route handler: kiểm tra session bằng `getUserId()`, validate input, gọi hàm trong `src/lib`, trả JSON. Lỗi trả mã ngắn như `{ error: "unauthorized" }`, `invalid_input`, `rate_limited`, `server_error`. Không trả stack trace, message của DB hay nội dung người dùng.
- Mọi query lọc theo `userId`. Người dùng A không đọc hay xóa được dữ liệu của B (trả 404).
- Env đọc qua `getEnv()` (`src/lib/env.ts`). `isAiProxyConfigured()` quyết định dùng model hay heuristic.
- Dedup: hash sha256 của ngày, loại, số tiền, mô tả đã chuẩn hóa, cộng chỉ số lần xuất hiện trong cùng file.
- Tiền lưu dạng số nguyên VND (đủ chứa số gần 2 tỷ).
- Không log nội dung người dùng hay secret. Lưu hash và đoạn trích ngắn (đã che số) của nội dung đã scan. Không lưu evidence trích dẫn.
- Rule heuristic chạy trên văn bản đã bỏ dấu: luôn bọc bằng `\b...\b` (nếu không "khoản tiền" khớp "hoan tien"), và kiểm tra mẫu an toàn tương ứng trong `eval/`.
- Gọi LLM: không đưa dữ liệu người dùng ra ngoài khối `<content>`; không tin đầu ra của model, luôn validate bằng zod và đối chiếu evidence với nội dung gốc.
- PowerShell: `R` là alias của `Invoke-History`, không đặt tên hàm là `R`. Ghi file có tiếng Việt bằng công cụ ghi file hoặc script Node, không dùng `Set-Content -Encoding UTF8` (thêm BOM làm hỏng JSON).

## Quy tắc khi làm tiếp
- Mọi tính năng LLM phải có fallback chạy được khi thiếu Bedrock. Việc kiểm tra không được phụ thuộc vào AWS.
- Đổi logic risk thì thêm mẫu scam, mẫu an toàn và mẫu prompt injection vào `eval/` và báo precision/recall.
- Đổi contract `/api/analyze` thì báo Quyen và cập nhật README.
- Trước khi báo xong: `npm run typecheck`, `npm run lint`, `npm test`.
- Không thêm S3, CloudWatch, SES, OCR, Gmail (v2).
- `plan&idea/` nằm trong `.gitignore`, chỉ `CHECKLIST_DEV_A.md` đã được commit từ trước. `DEVELOPMENT_PLAN.md` không có trong repo, nên đừng giả định các bạn khác có file đó.
