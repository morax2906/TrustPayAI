# TrustPayAI: API Audit

Ngày chạy: lần audit đầu tiên. Môi trường: `npm run dev` (Next.js 14.2.35) trên localhost, Supabase **dev** thật, engine **heuristic** (Bedrock chưa cấu hình). Chưa sửa code nào trong `src/`. Đã tắt dev server và xóa file tạm sau khi chạy.

## 1. Endpoint inventory

Không có `GET /api/transactions/[id]`, `PUT/PATCH` giao dịch, `/api/chat`, dashboard API hay xóa dữ liệu người dùng, nên không test. Các request GET/PUT tới chúng trả 405 (đã kiểm chứng).

| # | Path | Method | Auth | Mục đích | Model DB |
|---|------|--------|------|----------|----------|
| 1 | `/api/health` | GET | Không | Kiểm tra app và DB (`SELECT 1`) | raw query |
| 2 | `/api/auth/register` | POST | Không | Đăng ký, bắt buộc `consent: true` | User |
| 3 | `/api/auth/[...nextauth]` | GET, POST | Không | NextAuth Credentials + JWT (`csrf`, `session`, `callback/credentials`...) | User |
| 4 | `/api/transactions` | GET | Session | Liệt kê, phân trang, lọc | Transaction, Category |
| 5 | `/api/transactions` | POST | Session | Tạo 1 giao dịch, tự phân loại theo từ khóa | Transaction, Category |
| 6 | `/api/transactions/[id]` | DELETE | Session | Xóa giao dịch của chính mình | Transaction |
| 7 | `/api/transactions/categorize` | POST | Session | Phân loại các dòng `categoryId = null` | Transaction, Category, ApiUsage, ScanHistory |
| 8 | `/api/import` | POST | Session | Import CSV (multipart, trường `file`, 1 MB, 2000 dòng) | Transaction, Category |
| 9 | `/api/analyze` | POST | Session | Trust Risk API | ApiUsage, ScanHistory |

Tổng: 8 file route, 9 endpoint logic.

### Request và response

Lỗi chung: `{ "error": "<code>" }` với `unauthorized` 401, `invalid_json` 400, `invalid_input` 400, `rate_limited` 429, `server_error` 500.

- **health:** 200 `{status:"ok",db:"up"}`; 503 `{status:"degraded",db:"down"}`.
- **register:** body `{email, password(8..128), name?(1..100), consent:true}`. 201 `{ok:true}`; 409 `email_exists`; 400.
- **transactions GET:** query `page`, `limit(1..100)`, `type`, `from`, `to`. 200 `{items:[{id,date,amount,type,description,category|null}], total, page, limit}`.
- **transactions POST:** body `{date:"YYYY-MM-DD", type, amount(int>0), description}`. 201 `{id}`; 409 `duplicate`.
- **transactions DELETE:** 200 `{ok:true}`; 404 `not_found` (không tồn tại hoặc của người khác).
- **categorize:** không body. 200 `{examined, categorized, byAi, stillUncategorized}`.
- **import:** 200 `{totalRows, imported, duplicates, errors[<=20], errorCount}`; 400 `invalid_input`; 413 `file_too_large`; 422 `invalid_format`.
- **analyze:** body `{type:"message"|"url"|"image_text", content(1..5000), context?:"pre_transfer"}`. 200 `{score, level, signals[{code,label,evidence}], recommendation, confidence, model}`; 429 sau 30 lượt/ngày/người.

## 2. Kết quả test

Tổng số ca đã chạy: **135**. PASS 133, FAIL 2, BLOCKED 2 (không tính vào 135).

| Nhóm | Ca | Kết quả |
|------|----|---------|
| T01 health | 200 ok/up | PASS |
| T02-T05 register | hợp lệ; trùng email (cả khác hoa/thường); thiếu/sai `consent`; email sai; mật khẩu ngắn hoặc sai kiểu; body rỗng/mảng/null; `name` rỗng; JSON hỏng; GET (405) | PASS tất cả |
| T06 login | demo đúng, sai mật khẩu, user mới, session khi chưa đăng nhập (`{}`) | PASS |
| T07 unauthorized | 6 endpoint được bảo vệ đều trả 401 khi chưa đăng nhập | PASS |
| T08 list | `limit`, `page`, `type`, `from/to`, hình dạng item, user mới trả rỗng | PASS |
| T09 list không hợp lệ | `page=0/-1/1.5/abc`, `limit=0/1000`, `type`, `from/to` sai, ngày không có thật: đều 400. `page=99999999999` trả 200 rỗng | PASS (B3 không tái hiện) |
| T09g | `from` > `to` | **FAIL**: trả 200 rỗng thay vì 400 (B4) |
| T10 create | hợp lệ, trùng (409), income, tự phân loại, cách ly giữa user, 18 ca dữ liệu sai (thiếu trường, `amount` âm/0/chuỗi/thập phân/quá lớn/null, `type`, ngày sai định dạng/không có thật, mô tả rỗng, JSON hỏng) | PASS |
| T11 delete | xóa của user khác (404, dòng còn nguyên), xóa của mình, xóa lại (404), id lạ/SQL injection/500 ký tự (404), GET và PUT `[id]` (405) | PASS |
| T12 categorize | 200, `byAi` = 0; GET 405 | PASS |
| T13 import | hợp lệ, import lại (dedup đúng), dòng lỗi (imported 1, errorCount 2), thiếu file, sai tên trường, văn bản không phải CSV (422), file rỗng (422), chỉ có header (200), >1 MB (413), nhị phân (422), body JSON (400), >2000 dòng (422) | PASS |
| T14 analyze | tin lừa đảo (caution 65), URL phishing (high 75), tin an toàn (safe), prompt injection (high 75), `image_text`, emoji, 5000 ký tự, payload HTML/template, kết quả giống nhau với cùng đầu vào, mọi signal có evidence | PASS |
| T15 analyze không hợp lệ | 12 ca body sai, JSON hỏng, GET 405, thiếu header content-type (200) | PASS |
| T16 rate limit | request thứ 31 của user trả 429 `rate_limited`; user khác không bị ảnh hưởng | PASS |
| T17 DB | Prisma kết nối được; user demo có `isDemo` và `consentAt`; đúng 10 category; đúng 50 giao dịch, không còn dòng chưa phân loại; mật khẩu lưu dạng bcrypt; CRUD create/update/delete ở mức DB; `ScanHistory` lưu hash 64 ký tự và `result` chỉ có code/label, không có evidence | PASS (8 ca) |
| B1 race | 6 request đăng ký đồng thời cùng email, chạy 2 lần | **FAIL**: 1 request 201, 5 request 500 (lần chạy nào cũng vậy) |
| T18 | Lỗi kết nối DB (health trả 503) | BLOCKED: cần đổi `DATABASE_URL` hoặc ngắt DB, chưa được cho phép; chỉ kiểm chứng bằng đọc code |
| AI | Haiku qua Bedrock | BLOCKED: chưa cấu hình Bedrock, chỉ chạy heuristic. Lớp Haiku chưa được kiểm chứng với AWS thật |

## 3. Lỗi và vấn đề phát hiện

| ID | Mức | Trạng thái | Mô tả | Đề xuất (chưa áp dụng) |
|----|-----|-----------|-------|------------------------|
| B1 | Trung bình | **Đã sửa, kiểm tra lại: race 201 + 5×409** | `registerUser` kiểm tra `findUnique` rồi `create`. Request đồng thời cùng email gặp lỗi unique (P2002) và trả 500 `server_error` thay vì 409. Không tạo trùng dữ liệu, nhưng response sai và frontend có thể hiện lỗi chung. | Trong `src/lib/register.ts`, bắt `Prisma.PrismaClientKnownRequestError` có `code === "P2002"` và trả `{ ok:false, reason:"exists" }`. |
| B4 | Thấp | **Đã sửa, kiểm tra lại: rom > to trả 400** | `GET /api/transactions?from=2030-01-01&to=2020-01-01` trả 200 rỗng. | Thêm `.refine(q => !q.from \|\| !q.to \|\| q.from <= q.to)` vào `listQuerySchema`, trả 400. |
| B7 | Thấp | **Đã tái hiện** | `consumeScan` luôn tăng bộ đếm, kể cả sau khi vượt 30 (user test đếm đến 45) và kể cả khi request sau đó lỗi. Không gây sai chức năng, nhưng bộ đếm không còn phản ánh số lượt thật. | Chấp nhận cho MVP, hoặc dùng `updateMany` có điều kiện `count < limit`. |
| N1 | | Rút lại | Chuỗi 20.000 ký tự được nhận (201) nhưng `cleanDescription` đã cắt còn 500 ký tự trước khi lưu. Không phải lỗi. | Không cần sửa. |
| B2 | Trung bình | Đã biết, chưa test tải | `register` chưa có rate limit theo IP; 409 cho biết email nào đã đăng ký. | Rate limit theo IP trước khi deploy công khai. |
| B8 | Trung bình | Chưa đo | `/api/analyze` chưa export `maxDuration`. Haiku timeout 5 giây cộng 3 lần gọi DB sát giới hạn 10 giây của Vercel Hobby. | Đo sau khi deploy. |
| B3 | | Không tái hiện | `page` rất lớn trả 200 rỗng, không lỗi 500. | Không cần sửa. |
| B5 | | Không tái hiện | Ngày không có thật (`2026-02-30`) bị từ chối 400. | Không cần sửa. |

Ngoài lề: bài test không đánh giá độ chính xác của heuristic. Tin nhắn "gửi OTP, tài khoản bị khóa" ra `caution` 65, không phải `high`. Ngưỡng 70/35 đã được ghi là tạm thời.

Phần tốt đã kiểm chứng: không endpoint nào trả stack trace hay message DB; mọi truy vấn lọc theo `userId` (user khác xóa giao dịch nhận 404, dòng còn nguyên); lỗi trả mã ngắn thống nhất.

## 4. Dữ liệu test và dọn dẹp

- Đã tạo 3 user `qa-audit-*@example.test` (1 user chính, 2 user từ test race) cùng 8 giao dịch có tiền tố `QA-AUDIT`. Đã xóa bằng tên email và `ON DELETE CASCADE`; kiểm tra lại: 0 user `qa-audit-`, 0 giao dịch `QA-AUDIT`. Demo vẫn còn 50 giao dịch, vẫn có 10 category.
- Không xóa được hết dấu vết trên tài khoản demo: tài khoản demo đã gửi 2 lượt `analyze` (nội dung "Chiều nay đi cà phê nhé" và "hello"), nên có 2 dòng `ScanHistory` và bộ đếm `ApiUsage` của hôm nay tăng 2. Tôi không xóa vì không chắc phân biệt được với dữ liệu có sẵn.
- `package-lock.json` hiện hiện trạng thái đã sửa trong `git status`. Tôi không chỉnh file này; có thể đã bị sửa trước phiên này. Bạn nên xem `git diff package-lock.json` trước khi commit.

## 5. Tóm tắt

- Endpoint phát hiện: **9** (8 file route).
- Test đã chạy: **135**. **PASS 133 / FAIL 2 / BLOCKED 2.**
- Critical: **không có**.
- FAIL: B1 (race đăng ký trả 500) và B4 (`from > to`). Cả hai đều ở mức thấp đến trung bình và sửa được trong vài dòng.
- BLOCKED: lỗi kết nối DB (T18) và lớp Haiku thật. Chưa có bằng chứng Bedrock hoạt động; `model` luôn là `heuristic`.
- **Frontend có thể bắt đầu tích hợp: có.** Hợp đồng API ổn định, mã lỗi nhất quán, việc cách ly dữ liệu giữa các user đã được xác minh. Frontend nên xử lý 429 của `analyze`, 409 của `register`/`transactions`, và coi `model: "heuristic"` là trạng thái bình thường cho tới khi Bedrock được xác minh.

## 6. Cập nhật sau khi sửa

- Đã sửa B1 trong `src/lib/register.ts` (bắt P2002, trả 409) và B4 trong `src/lib/transactions/service.ts` (`listQuerySchema` từ chối `from > to` bằng 400). B7, B2, B8 giữ nguyên, chưa sửa.
- `npm run typecheck` và `npm run lint` đạt. `npm test`: 27 test, 26 đạt, **1 lỗi**: `eval samples keep their expected verdicts` (`s13q`, `s14q`, `s16q`, `n10q`). Lỗi này **có sẵn**: khi tạm cất hai file vừa sửa, `npm test` cho kết quả y hệt (26/27). Nó không liên quan đến hai thay đổi. Nguyên nhân (đã kiểm tra): file `eval/samples.json` mã hóa đúng (UTF-8, không BOM, không ký tự lỗi), nên đây không phải lỗi mã hóa. Bộ mẫu có 61 mẫu; 18 mẫu mới do fiona07-star thêm (commit `05c51f2`, gộp trong `25bb428`). Heuristic chấm sai 4 mẫu: `s13q` (dọa cắt điện kèm link, 30 điểm, dưới ngưỡng 35), `s14q` (đầu tư tiền ảo cam kết lãi, 5 điểm) và `s16q` (phí bảo hiểm khoản vay, 5 điểm) bị bỏ sót; `n10q` (cảnh báo ngân hàng 'không bao giờ yêu cầu OTP') bị báo nhầm 65 điểm. Cần bổ sung rule hoặc mẫu an toàn trong `src/lib/risk/heuristic.ts`, thuộc phạm vi risk engine, chưa sửa.
- Test lại trên server thật: race đăng ký ra 1×201 và 5×409; `from > to` ra 400; các truy vấn `from`/`to` hợp lệ vẫn 200. Đã xóa user test.
