import { useEffect } from "react";

/**
 * Workaround for a known Radix UI bug where opening an AlertDialog from a
 * DropdownMenuItem leaves `pointer-events: none` stuck on <body>, freezing
 * the entire page. We observe body style changes and restore interactivity
 * whenever no Radix overlay is actually open.
 */
export const usePointerEventsFix = () => {
  useEffect(() => {
    const restore = () => {
      const hasOpenOverlay = document.querySelector(
        '[data-state="open"][role="dialog"], [data-state="open"][role="alertdialog"], [data-radix-popper-content-wrapper]'
      );
      if (!hasOpenOverlay && document.body.style.pointerEvents === "none") {
        document.body.style.pointerEvents = "";
      }
    };

    const observer = new MutationObserver(() => {
      // Defer to next tick so Radix can finish its own DOM updates first.
      setTimeout(restore, 0);
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["style"],
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, []);
};
