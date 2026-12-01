# 08: Rà soát End-to-End, Responsive Mobile & Cổng kiểm tra Build trước Deploy

**What to build:** Kiểm chứng toàn bộ click-path demo từ đầu đến cuối trên giao diện thật kết nối DB thật (Landing → Login Demo → Import CSV → Dashboard → Scanner 3 chế độ → Mock MoMo Pre-Transfer → Logout), rà soát toàn bộ empty/error states, độ tương phản và nhãn accessibility cơ bản, kiểm tra hiển thị responsive trên màn hình mobile và desktop không bị dead-click, và xác nhận toàn bộ các cổng chất lượng (`typecheck`, `lint`, `test` client logic, `next build`) đều pass sạch sẵn sàng deploy staging/production trên Vercel.

**Blocked by:** 04: Mô phỏng chuyển tiền MoMo có kiểm tra an toàn Pre-Transfer, 07: Dashboard tổng quan Thu/Chi/Ròng & Biểu đồ chi theo danh mục

**Status:** ready-for-agent

- [ ] Toàn bộ luồng demo chính chạy thông suốt trên DB thật, không còn link chết hay nút bấm không phản hồi
- [ ] Giao diện các màn hình chính hiển thị sạch trên cả mobile và desktop, không tràn ngang hay che khuất nút hành động
- [ ] Các biểu mẫu và điều khiển có nhãn rõ ràng và độ tương phản đạt chuẩn đọc được
- [ ] Dashboard hiển thị tên danh mục, số tiền, tỷ lệ và màu nhất quán giữa biểu đồ với danh sách chi tiết; màu vẫn gắn với danh mục khi thứ tự giá trị thay đổi
- [ ] Sổ giao dịch cho phép nhập trang hợp lệ bằng Enter và blur; trang trống, thập phân hoặc ngoài phạm vi trở về trang hiện tại, không tải theo từng phím; nút Trước/Sau và bộ lọc vẫn hoạt động
- [ ] Lịch sử quét cho phép chọn và xóa một/nhiều mục; xóa mục đang xem thì xóa nội dung và báo cáo, xóa mục khác giữ nguyên báo cáo; xóa tất cả có thể xác nhận hoặc hủy
- [ ] Ba luồng Dashboard, Sổ giao dịch và Bộ quét giữ được bố cục và thao tác trên desktop lẫn mobile
- [x] `npm run typecheck`, `npm run lint` và `npm run build` đều pass không lỗi
- [x] Toàn bộ unit test phía client vừa bổ sung đều pass

### Ghi chú kiểm chứng Frontend Usability Polish

- Kiểm thử thuần dùng `tsx --test` cho ánh xạ màu danh mục, xác thực số trang và chọn/xóa lịch sử quét.
- Các hành vi tích hợp giao diện vẫn cần được kiểm tra bằng browser QA ở trên; không thêm UI test runner mới.
- Browser QA chưa hoàn tất: Computer Use bị dừng bằng Escape và API giao dịch local trả HTTP 500 khi dashboard tải dữ liệu.
