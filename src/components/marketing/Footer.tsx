import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { APP_LINKS, NAV_ITEMS } from "./nav-items";

const LINK_CLASS = "text-muted-foreground hover:text-foreground hover:underline";

export default function Footer() {
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Link
              href="/landing"
              className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-9 items-center justify-center rounded-xl bg-navy text-navy-foreground">
                <ShieldCheck aria-hidden="true" className="size-5" />
              </span>
              <span className="text-base font-bold tracking-tight text-navy">
                TrustPay <span className="text-primary">AI</span>
              </span>
            </Link>
            <p className="mt-3 text-sm italic text-muted-foreground">
              Think Before You Trust. Think Before You Pay.
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              Sản phẩm dự thi. Đây là mô phỏng tích hợp; TrustPay không giữ tiền, không tự chuyển khoản.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-12 gap-y-6 text-sm">
            <nav aria-label="Liên kết giới thiệu">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tìm hiểu</p>
              <ul className="space-y-2">
                {NAV_ITEMS.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className={LINK_CLASS}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <nav aria-label="Liên kết ứng dụng">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Dùng thử</p>
              <ul className="space-y-2">
                {APP_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className={LINK_CLASS}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>
        <p className="mt-8 text-xs text-muted-foreground">
          Viện dẫn: Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân.
        </p>
      </div>
    </footer>
  );
}
