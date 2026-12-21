"use client";

import { useEffect } from "react";

const MOBILE_VIEWPORT_CONTENT =
  "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";

export default function IosZoomFix() {
  useEffect(() => {
    const isTouchMobile =
      window.matchMedia("(pointer: coarse)").matches ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "");

    if (!isTouchMobile) return;

    const syncViewportMeta = () => {
      const metas = Array.from(
        document.querySelectorAll<HTMLMetaElement>('meta[name="viewport"]')
      );

      if (metas.length === 0) {
        const created = document.createElement("meta");
        created.name = "viewport";
        created.content = MOBILE_VIEWPORT_CONTENT;
        document.head.appendChild(created);
        return;
      }

      // Remove duplicate viewport meta tags so secondary tags cannot override maximum-scale
      for (let i = 1; i < metas.length; i += 1) {
        metas[i].remove();
      }

      if (metas[0].getAttribute("content") !== MOBILE_VIEWPORT_CONTENT) {
        metas[0].setAttribute("content", MOBILE_VIEWPORT_CONTENT);
      }
    };

    syncViewportMeta();

    const observer = new MutationObserver(syncViewportMeta);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["content"],
    });

    return () => observer.disconnect();
  }, []);

  return null;
}