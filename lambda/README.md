# TrustPay AI: Lambda proxy cho Bedrock

Vercel (Next.js) -> API Gateway -> Lambda -> Amazon Bedrock (Nova Lite).

Lambda chỉ là proxy mỏng cho Bedrock Converse. Heuristic, guardrail, quota và database vẫn nằm ở Next.js (`src/lib`). Lambda không có Prisma, không có khóa AWS trong mã nguồn (dùng execution role).

## Cố định phía server

| Mục | Giá trị | Nơi đặt |
|---|---|---|
| Model | `apac.amazon.nova-lite-v1:0` | `src/config.ts` |
| Region của client Bedrock | `ap-southeast-1` | `src/config.ts` |
| `report_risk` | `maxTokens` tối đa 800 | `src/config.ts` |
| `answer_question` | `maxTokens` tối đa 400 | `src/config.ts` |
| `assign_categories` | `maxTokens` tối đa 1000 | `src/config.ts` |

Đổi model hoặc giới hạn cần sửa mã và deploy lại. Người gọi không đổi được.

## Cấu trúc

```
lambda/
  src/
    index.ts           entry point (handler), tạo BedrockRuntimeClient
    handler.ts         luồng xử lý: method, xác thực, kiểm tra, gọi Bedrock, ánh xạ lỗi
    validate.ts        kiểm tra request và dựng lại ConverseCommandInput
    auth.ts            so sánh secret theo thời gian hằng
    config.ts          model, giới hạn, tên header
    test-fixtures.ts   mock BedrockRuntimeClient và request mẫu
    *.test.ts          test (không cần AWS)
  scripts/build.mjs    esbuild: gom mã và AWS SDK vào dist/index.mjs
  package.json, tsconfig.json
```

Test `src/lib/risk/lambda-proxy-compat.test.ts` (chạy trong `npm test` của app) kiểm tra các request do `llm.ts`, `chat.ts`, `categorize-llm.ts` tạo ra vẫn được proxy chấp nhận.

## Hợp đồng

Entry point: `index.handler` (runtime `nodejs22.x`, file `index.mjs`).

Hỗ trợ API Gateway HTTP API (payload 2.0), REST API (payload 1.0) và gọi trực tiếp (không có method thì coi như POST).

**Header**
- `x-trustpay-secret`: bắt buộc, bằng biến môi trường `PROXY_SHARED_SECRET`.
- `x-trustpay-timeout-ms`: tùy chọn, số nguyên 500 đến 25000. Mặc định 4500. Không vượt quá thời gian còn lại của Lambda trừ 300 ms.

**Body (JSON)**: tập con của Bedrock Converse mà app đang gửi.
```
modelId?        chỉ chấp nhận đúng apac.amazon.nova-lite-v1:0
system          [{ text }]  (1 khối, tối đa 8000 ký tự)
messages        [{ role: "user", content: [{ text }] }]  (1 message, 1 khối, tối đa 20000 ký tự)
toolConfig      { tools: [ đúng 1 toolSpec ], toolChoice: { tool: { name } } }
                tên tool: report_risk | answer_question | assign_categories
                toolChoice phải trùng tên tool; inputSchema.json.type = "object", tối đa 8000 ký tự JSON
inferenceConfig? { maxTokens?, temperature? }  maxTokens vượt giới hạn của tool thì bị từ chối; thiếu thì dùng đúng giới hạn
```
Mọi trường khác bị từ chối. Tối đa 64 KB.

**Phản hồi 200**: `{ output: { message: { role, content } }, stopReason, usage }`.

**Lỗi** (luôn `{ "error": "<mã>" }`, không có chi tiết từ AWS):

| HTTP | error | Khi nào |
|---|---|---|
| 400 | `invalid_request` (kèm `reason` là mã cố định) | body sai, tool lạ, model lạ, vượt maxTokens, timeout header sai |
| 401 | `unauthorized` | thiếu hoặc sai secret |
| 405 | `method_not_allowed` | không phải POST |
| 413 | `payload_too_large` | body quá 64 KB |
| 429 | `upstream_throttled` | Bedrock throttling hoặc hết quota |
| 500 | `server_error` | thiếu `PROXY_SHARED_SECRET` hoặc ngắn hơn 32 ký tự |
| 502 | `upstream_error` | lỗi khác từ Bedrock, hoặc phản hồi không hợp lệ |
| 504 | `upstream_timeout` | quá thời hạn |

Xác thực chạy trước mọi bước phân tích body.

## Biến môi trường Lambda

| Biến | Bắt buộc | Ghi chú |
|---|---|---|
| `PROXY_SHARED_SECRET` | Có | Ít nhất 32 ký tự. Tạo bằng `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Đặt cùng giá trị trong Vercel khi làm bước tích hợp. Không commit |

Không đặt `AWS_ACCESS_KEY_ID` hay `AWS_SECRET_ACCESS_KEY`. Lambda dùng execution role. `AWS_REGION` do Lambda tự đặt.

## Quyền IAM cho execution role

1. Quyền ghi log mặc định (`AWSLambdaBasicExecutionRole`).
2. Gọi model. `Converse` dùng hành động `bedrock:InvokeModel`:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "bedrock:InvokeModel",
    "Resource": [
      "arn:aws:bedrock:ap-southeast-1:<ACCOUNT_ID>:inference-profile/apac.amazon.nova-lite-v1:0",
      "arn:aws:bedrock:*::foundation-model/amazon.nova-lite-v1:0"
    ]
  }]
}
```
Profile `apac.` có thể định tuyến sang các region khác nhau, nên model nền để `*` ở phần region. Nếu role đang dùng cho các lần thử thủ công đã gọi được model này, quyền đó là đủ. Chính sách trên chưa được kiểm thử trong tài khoản của bạn.

## Build và đóng gói

AWS SDK được gom vào bundle, vì phiên bản SDK sẵn có trong runtime Lambda không cố định theo phiên bản trong `package.json`.

```powershell
cd lambda
npm install
npm run typecheck
npm test
npm run build            # tạo dist/index.mjs (khoảng 1.2 MB, zip khoảng 220 KB)
Compress-Archive -Path dist\index.mjs -DestinationPath dist\lambda.zip -Force
```
Trên Linux hoặc macOS: `cd dist && zip lambda.zip index.mjs`.

Chạy thử bundle mà không cần AWS (không có secret nên trả 500):
```powershell
node -e "import('./dist/index.mjs').then(async m => console.log((await m.handler({headers:{},body:'{}'})).statusCode))"
```

## Triển khai thủ công (AWS Console)

1. Lambda: runtime `Node.js 22.x`, handler `index.handler`, architecture `arm64` hoặc `x86_64` (bundle thuần JS), memory 256 MB, timeout 10 giây. Upload `dist/lambda.zip`.
2. Đặt `PROXY_SHARED_SECRET`. Gắn quyền IAM ở trên cho execution role.
3. API Gateway HTTP API: route `POST /converse` tích hợp với Lambda (payload 2.0). Đặt throttling của stage thấp (ví dụ rate 5, burst 10) như một lớp chặn chi phí.
4. Gọi thử bằng PowerShell (dùng body mẫu, không dùng dữ liệu thật):
```powershell
$body = '{"system":[{"text":"Reply only by calling the tool."}],"messages":[{"role":"user","content":[{"text":"Cau hoi: OTP la gi?"}]}],"toolConfig":{"tools":[{"toolSpec":{"name":"answer_question","description":"Answer the user.","inputSchema":{"json":{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"]}}}}],"toolChoice":{"tool":{"name":"answer_question"}}}}'
Invoke-RestMethod -Method Post -Uri "<API_URL>/converse" -ContentType "application/json" -Headers @{ "x-trustpay-secret" = "<SECRET>" } -Body $body
```
Kết quả mong đợi: `stopReason = tool_use` và một khối `toolUse` tên `answer_question`. Thiếu header thì phải trả 401.

## Tích hợp với app

App (Next.js) gọi proxy qua `src/lib/risk/proxy.ts` (`proxySend`), đọc `TRUSTPAY_AI_PROXY_URL` và `TRUSTPAY_AI_PROXY_SECRET`. App không gửi model ID: proxy tự dùng `apac.amazon.nova-lite-v1:0`. Nhãn model của app là `nova`. Test `src/lib/risk/lambda-proxy-compat.test.ts` chạy adapter của app với handler của proxy trong cùng tiến trình (Bedrock được mock).
