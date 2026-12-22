"use client";

import { useEffect } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";

const TAWK_PROPERTY_ID =
  process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID || "6a2869638705f01c35099324";
const TAWK_WIDGET_ID =
  process.env.NEXT_PUBLIC_TAWK_WIDGET_ID || "1jqmtnbp7";

// Add route prefixes here (e.g. ["/checkout"]) if you want to hide the bubble on specific pages
const HIDDEN_ROUTE_PREFIXES: string[] = [];

// Lifts the mobile chat bubble above MobileStickyCTA & the legal-page floating Contents pill
const DESKTOP_OFFSET_PX = 20;
const MOBILE_X_OFFSET_PX = 16;
const MOBILE_Y_OFFSET_PX = 88;

interface TawkApi {
  onLoad?: () => void;
  showWidget?: () => void;
  hideWidget?: () => void;
  minimize?: () => void;
  customStyle?: Record<string, unknown>;
}

type TawkWindow = Window & {
  Tawk_API?: TawkApi;
  Tawk_LoadStart?: Date;
  __hiilboxTawkLoaded?: boolean;
};

function shouldHideWidget(pathname: string | null): boolean {
  if (!pathname || HIDDEN_ROUTE_PREFIXES.length === 0) return false;
  return HIDDEN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export default function TawkToWidget() {
  const pathname = usePathname();

  useEffect(() => {
    const syncVisibility = () => {
      const win = window as TawkWindow;
      if (!win.__hiilboxTawkLoaded || !win.Tawk_API) return;

      if (shouldHideWidget(pathname)) {
        win.Tawk_API.minimize?.();
        win.Tawk_API.hideWidget?.();
      } else {
        win.Tawk_API.showWidget?.();
      }
    };

    syncVisibility();
    window.addEventListener("hiilbox:tawk-loaded", syncVisibility);
    return () => {
      window.removeEventListener("hiilbox:tawk-loaded", syncVisibility);
    };
  }, [pathname]);

  if (!TAWK_PROPERTY_ID || !TAWK_WIDGET_ID) return null;

  const embedUrl = `https://embed.tawk.to/${TAWK_PROPERTY_ID}/${TAWK_WIDGET_ID}`;

  return (
    <Script id="hiilbox-tawk-init" strategy="lazyOnload">
      {`
        (function () {
          if (document.getElementById("hiilbox-tawk-embed")) return;

          window.Tawk_API = window.Tawk_API || {};
          window.Tawk_LoadStart = new Date();

          window.Tawk_API.customStyle = {
            visibility: {
              desktop: {
                position: "br",
                xOffset: ${DESKTOP_OFFSET_PX},
                yOffset: ${DESKTOP_OFFSET_PX}
              },
              mobile: {
                position: "br",
                xOffset: ${MOBILE_X_OFFSET_PX},
                yOffset: ${MOBILE_Y_OFFSET_PX}
              }
            }
          };

          var previousOnLoad = window.Tawk_API.onLoad;
          window.Tawk_API.onLoad = function () {
            window.__hiilboxTawkLoaded = true;
            if (typeof previousOnLoad === "function") {
              previousOnLoad();
            }
            window.dispatchEvent(new Event("hiilbox:tawk-loaded"));
          };

          var s1 = document.createElement("script");
          var s0 = document.getElementsByTagName("script")[0];
          s1.id = "hiilbox-tawk-embed";
          s1.async = true;
          s1.src = ${JSON.stringify(embedUrl)};
          s1.charset = "UTF-8";
          s1.setAttribute("crossorigin", "*");

          if (s0 && s0.parentNode) {
            s0.parentNode.insertBefore(s1, s0);
          } else {
            document.head.appendChild(s1);
          }
        })();
      `}
    </Script>
  );
}