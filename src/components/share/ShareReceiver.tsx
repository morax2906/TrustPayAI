"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { SHARED_STORAGE_KEY, decodeSharedFragment, shareRedirectTarget } from "@/lib/share/shared-content";

/**
 * Moves shared text from the URL fragment into this tab's sessionStorage, removes it from the
 * address bar and history entry, then continues to the scanner (via login when signed out).
 */
export function ShareReceiver({ signedIn }: { signedIn: boolean }) {
  const [empty, setEmpty] = React.useState(false);

  React.useEffect(() => {
    const payload = decodeSharedFragment(window.location.hash);
    window.history.replaceState(null, "", window.location.pathname);
    if (!payload) {
      setEmpty(true);
      return;
    }
    try {
      window.sessionStorage.setItem(SHARED_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      setEmpty(true);
      return;
    }
    window.location.replace(shareRedirectTarget(signedIn));
  }, [signedIn]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      {empty ? (
        <>
          <p className="text-base font-semibold text-navy">Không nhận được nội dung để kiểm tra</p>
          <p className="text-sm text-muted-foreground">
            Ứng dụng bạn chia sẻ từ không gửi kèm chữ hoặc đường dẫn. Hãy sao chép nội dung và dán vào trang quét.
          </p>
          <a href="/scan" className="text-sm font-medium text-primary underline">
            Mở trang quét
          </a>
        </>
      ) : (
        <>
          <Loader2 aria-hidden="true" className="size-6 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Đang mở TrustPay để kiểm tra nội dung bạn vừa chia sẻ...</p>
        </>
      )}
    </main>
  );
}