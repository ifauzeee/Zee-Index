import { useEffect } from "react";

// Several dialogs can be open; the page scrolls again when the last one closes.
let locks = 0;

export function useScrollLock(isLocked: boolean = true) {
  useEffect(() => {
    if (!isLocked) return;
    locks++;
    document.body.classList.add("scroll-locked");
    return () => {
      if (--locks === 0) document.body.classList.remove("scroll-locked");
    };
  }, [isLocked]);
}
