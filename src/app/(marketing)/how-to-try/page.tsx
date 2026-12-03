import type { Metadata } from "next";
import Link from "next/link";
import ButtonLink from "@/components/marketing/ButtonLink";
import Callout from "@/components/marketing/Callout";
import PageHeader from "@/components/marketing/PageHeader";
import SampleBox from "@/components/marketing/SampleBox";
import Section from "@/components/marketing/Section";
import StepList, { type Step } from "@/components/marketing/StepList";

export const metadata: Metadata = {
  title: "Thử trong 60 giây",
  description: "Hướng dẫn dùng thử TrustPay AI với tài khoản demo và các mẫu có sẵn.",
};

const LINK_CLASS = "font-semibold text-primary underline underline-offset-2 hover:text-primary/80";

const STEPS: Step[] = [
  {
    title: "Đăng nhập bằng tài khoản demo",
    seconds: 10,
    body: (
      <>
        Vào{" "}
        <Link href="/login" className={LINK_CLASS}>
          trang Đăng nhập
        </Link>{" "}
        và đăng nhập bằng email{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">nguyenvana@gmail.com</code>, mật khẩu{" "}<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">12345678</code>. Tài khoản có sẵn 50
        giao dịch mẫu.
      </>
    ),
  },
  {
    title: "Quét một tin nhắn lừa đảo",
    seconds: 20,
    body: (
      <>
        Mở{" "}
        <Link href="/scan" className={LINK_CLASS}>
          Quét lừa đảo
        </Link>
        , ở tab <strong>Tin nhắn SMS / Chat</strong> bấm mẫu thử nhanh <strong>SMS giả mạo ngân hàng</strong>, rồi bấm{" "}
        <strong>Kiểm tra rủi ro</strong>. Xem điểm rủi ro, các tín hiệu và đoạn văn bản bị trích làm bằng chứng.
      </>
    ),
  },
  {
    title: "So sánh liên kết giả và liên kết thật",
    seconds: 10,
    body: (
      <>
        Chuyển sang tab <strong>Đường dẫn URL</strong>, thử lần lượt <strong>Link giả mạo ví MoMo</strong> và{" "}
        <strong>Link chính thức MoMo</strong>.
      </>
    ),
  },
  {
    title: "Xem cảnh báo trước khi chuyển tiền",
    seconds: 20,
    body: (
      <>
        Mở{" "}
        <Link href="/mock-momo" className={LINK_CLASS}>
          Mô phỏng MoMo
        </Link>
        , bấm <strong>Kịch bản nghi lừa đảo</strong>, rồi <strong>Kiểm tra an toàn</strong>. Bạn sẽ thấy cảnh báo trước
        bước xác nhận, và có thể chọn <strong>Hủy giao dịch</strong>.
      </>
    ),
  },
];

export default function TryIn60SecondsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Dùng thử"
        title="Thử TrustPay AI trong 60 giây"
        description="Bốn bước ngắn, dùng các mẫu có sẵn trong ứng dụng. Không cần dữ liệu thật của bạn."
      >
        <ButtonLink href="/login">Đăng nhập / Dùng thử</ButtonLink>
        <ButtonLink href="/about" variant="secondary">
          Tìm hiểu cách hoạt động
        </ButtonLink>
      </PageHeader>

      <Section eyebrow="Các bước" title="Làm theo thứ tự này">
        <StepList steps={STEPS} />
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <ButtonLink href="/scan" variant="ghost">
            Quét tin nhắn ngay
          </ButtonLink>
          <ButtonLink href="/mock-momo" variant="ghost">
            Mở mô phỏng MoMo
          </ButtonLink>
          <span className="text-sm text-muted-foreground">Chưa đăng nhập thì hệ thống sẽ đưa bạn tới trang Đăng nhập.</span>
        </div>
        <div className="mt-6">
          <Callout tone="warning" title="Lưu ý">
            Đừng dán dữ liệu thật như OTP, mật khẩu hay số thẻ khi dùng thử. Hãy dùng các mẫu có sẵn.
          </Callout>
        </div>
      </Section>

      <Section
        tone="soft"
        eyebrow="Mẫu để dán"
        title="Ba mẫu, ba kết quả khác nhau"
        intro="Trang Quét lừa đảo đã có nút Mẫu thử nhanh. Bạn cũng có thể tự dán các mẫu dưới đây. Nhãn bên phải là kết quả mong đợi."
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <SampleBox
            kind="Tin nhắn mạo danh ngân hàng"
            expected="high"
            text="[Vietcombank] Tài khoản của quý khách sẽ bị khóa trong vòng 24h. Vui lòng đăng nhập tại http://vcb-xacthuc.top để xác minh tài khoản."
          />
          <SampleBox
            kind="Liên kết giả mạo ví"
            expected="high"
            text="https://secure.zalopay-hoantien.icu/"
          />
          <SampleBox
            kind="Tin nhắn bình thường"
            expected="safe"
            text="Chiều nay đi cà phê nhé, 4h gặp ở quán cũ."
          />
        </div>
      </Section>

      <Section eyebrow="Mô phỏng tích hợp" title="Màn hình trước khi chuyển tiền">
        <div className="mx-auto max-w-md rounded-3xl border-4 border-momo/30 bg-card p-5 shadow-xl">
          <p className="text-center text-sm font-semibold text-momo">Màn hình mô phỏng ví điện tử</p>
          <div className="mt-4 rounded-xl bg-muted p-4 text-sm text-foreground">
            <p>
              Chuyển <strong>2.500.000 đ</strong> tới <strong>0988777666 - Bộ phận hỗ trợ hoàn tiền</strong>
            </p>
            <p className="mt-1 text-muted-foreground">Nội dung: đặt cọc phí xử lý gấp để nhận hoàn tiền</p>
          </div>
          <div className="mt-3 rounded-xl border border-risk-high/30 bg-risk-high-bg p-4 text-sm text-foreground">
            <p className="font-bold">Cảnh báo từ TrustPay AI: rủi ro cao</p>
            <p className="mt-1">
              Nội dung dụ nhận hoàn tiền, yêu cầu đặt cọc và có liên kết giả mạo ví. Không chuyển tiền.
            </p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <span className="rounded-full bg-risk-high py-2 text-center text-sm font-semibold text-white">
              Hủy giao dịch
            </span>
            <span className="rounded-full bg-secondary py-2 text-center text-sm font-semibold text-foreground">
              Vẫn tiếp tục
            </span>
          </div>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Đây là mô phỏng tích hợp; TrustPay không giữ tiền, không tự chuyển khoản.
          </p>
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Hình minh họa tĩnh. Muốn thử thật, mở{" "}
          <Link href="/mock-momo" className={LINK_CLASS}>
            Mô phỏng MoMo
          </Link>
          .
        </p>
      </Section>
    </>
  );
}
