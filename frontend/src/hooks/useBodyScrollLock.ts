import { useEffect } from "react";

let activeScrollLockCount = 0;
let originalBodyOverflow = "";
let originalHtmlOverflow = "";

/**
 * Mengunci scroll halaman utama (body & html) secara aman dengan reference counting
 * sehingga beberapa modal bertingkat (mis. Detail Laporan + Pratinjau Foto) tidak
 * membuka kunci scroll terlalu dini, dan selalu dipulihkan saat unmount/tutup.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === "undefined") return;

    if (activeScrollLockCount === 0) {
      originalBodyOverflow = document.body.style.overflow;
      originalHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    }
    activeScrollLockCount += 1;

    return () => {
      activeScrollLockCount = Math.max(0, activeScrollLockCount - 1);
      if (activeScrollLockCount === 0 && typeof document !== "undefined") {
        document.body.style.overflow = originalBodyOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
      }
    };
  }, [locked]);
}

