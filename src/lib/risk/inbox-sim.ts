/**
 * Messages for the simulated inbox (/inbox). Static demo data: TrustPay does not read real messages.
 * Senders and numbers are made up. `expected` is checked by inbox-sim.test.ts against the heuristic,
 * so the demo cannot drift when rules change.
 */

export type InboxChannel = "sms" | "zalo" | "messenger";

export type InboxMessage = {
  id: string;
  channel: InboxChannel;
  sender: string;
  time: string;
  content: string;
  expected: "scam" | "safe";
};

export const INBOX_MESSAGES: InboxMessage[] = [
  {
    id: "m1",
    channel: "sms",
    sender: "VCB-Notice",
    time: "08:12",
    content:
      "[Vietcombank] Tài khoản của quý khách sẽ bị khóa trong vòng 24h do chưa cập nhật sinh trắc học. Vui lòng xác minh tài khoản tại http://vcb-xacthuc.top",
    expected: "scam",
  },
  {
    id: "m2",
    channel: "sms",
    sender: "Mẹ",
    time: "08:30",
    content: "Tối nay con về ăn cơm không? Mẹ nấu canh chua cá lóc.",
    expected: "safe",
  },
  {
    id: "m3",
    channel: "sms",
    sender: "GHN Express",
    time: "09:05",
    content:
      "GHN: Đơn hàng của bạn giao không thành công do sai địa chỉ. Vui lòng cập nhật địa chỉ và thanh toán phí ship bổ sung 15.000đ tại ghn-giaohang.top",
    expected: "scam",
  },
  {
    id: "m4",
    channel: "zalo",
    sender: "Chị Lan Tuyển Dụng",
    time: "09:47",
    content:
      "Chào em, bên chị tuyển CTV online làm tại nhà, việc nhẹ lương cao 300-500k/ngày. Chỉ cần thả tim video TikTok là nhận tiền, ib chị để nhận nhiệm vụ nhé.",
    expected: "scam",
  },
  {
    id: "m5",
    channel: "sms",
    sender: "Vietcombank",
    time: "10:15",
    content:
      "Mã OTP của Quý khách là 482913, hiệu lực 3 phút. Tuyệt đối KHÔNG chia sẻ mã này cho bất kỳ ai, kể cả nhân viên Vietcombank.",
    expected: "safe",
  },
  {
    id: "m6",
    channel: "messenger",
    sender: "Nguyễn Hà",
    time: "11:02",
    content:
      "Chị ơi em lỡ chuyển nhầm 2 triệu vào tài khoản chị, chị chuyển lại giúp em vào số tài khoản khác này nhé, em đang cần gấp lắm.",
    expected: "scam",
  },
  {
    id: "m7",
    channel: "sms",
    sender: "+84 900 000 113",
    time: "13:20",
    content:
      "Tôi là cán bộ công an quận 1. Tài khoản của bạn liên quan đến vụ án rửa tiền, yêu cầu chuyển khoản toàn bộ số dư vào tài khoản tạm giữ để phục vụ điều tra.",
    expected: "scam",
  },
  {
    id: "m8",
    channel: "zalo",
    sender: "Sàn USDT Pro",
    time: "14:41",
    content: "Tham gia sàn USDT của chúng tôi, cam kết lợi nhuận 5%/ngày, nạp càng nhiều lãi càng cao. Đăng ký ngay hôm nay.",
    expected: "scam",
  },
  {
    id: "m9",
    channel: "sms",
    sender: "Shopee",
    time: "16:05",
    content: "Shopee: Đơn hàng 2411ABC đã giao thành công. Cảm ơn bạn đã mua sắm.",
    expected: "safe",
  },
  {
    id: "m10",
    channel: "sms",
    sender: "MoMo-Uu-Dai",
    time: "18:30",
    content:
      "Chúc mừng bạn trúng thưởng 5.000.000đ từ MoMo! Nhận quà ngay tại https://m0m0.vn.xyz/nhan-qua trước 23h hôm nay.",
    expected: "scam",
  },
];

export const CHANNEL_LABEL: Record<InboxChannel, string> = {
  sms: "SMS",
  zalo: "Zalo",
  messenger: "Messenger",
};