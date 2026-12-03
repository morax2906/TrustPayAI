# TrustPay AI Guardian (Chrome / Edge Extension)

Tiện ích trình duyệt giúp đưa tin nhắn thật vào **Hộp thư bảo vệ** trên máy tính:
- Tự động theo dõi danh sách hội thoại chưa đọc và khung chat đang mở trên **Zalo Web** (`chat.zalo.me`, `*.zalo.me`, `*.zalo.vn`), **Facebook Messages** (`facebook.com/messages`, kèm bong bóng chat trên Facebook; `messenger.com` cũ đã chuyển về đây) và **Gmail** (`mail.google.com`).
- Hỗ trợ đồng bộ cả tin nhắn bình thường lẫn tin đáng ngờ lên mục **Hộp thư thật** (`/inbox`), đồng thời hiện badge cảnh báo ngay tại tin nhắn khi phát hiện dấu hiệu lừa đảo (`score >= 25`).
- Chuột phải vào bất kỳ đoạn văn bản hoặc đường dẫn nào trên web -> chọn **Kiểm tra lừa đảo bằng TrustPay AI**.

## Cách cài đặt & cập nhật

1. Mở ứng dụng TrustPay AI (mặc định `https://trust-pay-ai-rust.vercel.app`), đăng nhập và vào **Hộp thư bảo vệ** (`/inbox`) -> tab **Hộp thư thật**.
2. Trong mục **Kênh thu thập tin nhắn thật**, tạo một kênh mới loại `Chrome Extension` và sao chép token `tp_live_...`.
3. Mở Chrome hoặc Edge, truy cập `chrome://extensions` (hoặc `edge://extensions`), bật **Developer mode** (Chế độ dành cho nhà phát triển).
4. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `extensions/chrome-guardian` (nếu vừa cập nhật code extension, hãy bấm nút **Reload ↻** trên thẻ extension).
5. Bấm vào biểu tượng TrustPay trên thanh công cụ -> kiểm tra URL máy chủ (mặc định `https://trust-pay-ai-rust.vercel.app`, hoặc đổi sang `http://localhost:3000` khi chạy local), dán token -> bấm **Lưu cài đặt** -> mở sẵn 3 tab `https://www.facebook.com/messages`, `https://chat.zalo.me/` và `https://mail.google.com/` rồi bấm **Thử kết nối** hoặc **Quét các tab Zalo / Gmail / Messenger đang mở**.
