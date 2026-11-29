export const NAV_ITEMS = [
  { href: "/landing", label: "Trang chủ" },
  { href: "/how-to-try", label: "Thử trong 60 giây" },
  { href: "/about", label: "Giới thiệu" },
  { href: "/privacy-policy", label: "Chính sách dữ liệu" },
] as const;

/** Entry points into the authenticated app (routes owned by Quyen). */
export const APP_LINKS = [
  { href: "/login", label: "Đăng nhập" },
  { href: "/register", label: "Đăng ký" },
  { href: "/scan", label: "Quét tin nhắn" },
  { href: "/mock-momo", label: "Mô phỏng MoMo" },
] as const;
