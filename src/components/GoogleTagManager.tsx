"use client";

import Script from "next/script";

const DEFAULT_GTM_ID = "GTM-P9R6DFFN";
const CONSENT_STORAGE_KEY = "hiilbox_cookie_consent";

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
  }
  interface Navigator {
    globalPrivacyControl?: boolean;
  }
}

export interface ConsentPreferences {
  preferences?: boolean;
  analytics?: boolean;
  marketing?: boolean;
}

/**
 * Call from your Cookie Banner when a visitor clicks
 * "Accept all", "Reject all", or "Save my choices".
 */
export function updateGtmConsent(choices: ConsentPreferences) {
  if (typeof window === "undefined") return;

  const gpcEnabled = Boolean(window.navigator?.globalPrivacyControl);
  const allowPreferences = Boolean(choices.preferences);
  const allowAnalytics = !gpcEnabled && Boolean(choices.analytics);
  const allowMarketing = !gpcEnabled && Boolean(choices.marketing);

  try {
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({
        preferences: allowPreferences,
        analytics: allowAnalytics,
        marketing: allowMarketing,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage errors in private browsing modes
  }

  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments);
    };
  }

  window.gtag("consent", "update", {
    functionality_storage: allowPreferences ? "granted" : "denied",
    personalization_storage: allowPreferences ? "granted" : "denied",
    analytics_storage: allowAnalytics ? "granted" : "denied",
    ad_storage: allowMarketing ? "granted" : "denied",
    ad_user_data: allowMarketing ? "granted" : "denied",
    ad_personalization: allowMarketing ? "granted" : "denied",
  });
}

/**
 * Push custom events to GTM (e.g. begin_checkout, donation_complete)
 */
export function pushGtmEvent(
  eventName: string,
  params: Record<string, unknown> = {}
) {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: eventName, ...params });
}

export interface GoogleTagManagerProps {
  gtmId?: string;
  /**
   * Set to `true` once your Cookie Banner UI is mounted so preference,
   * analytics, and marketing storage default to "denied" until opt-in.
   */
  enforceConsentMode?: boolean;
}

export default function GoogleTagManager({
  gtmId = process.env.NEXT_PUBLIC_GTM_ID || DEFAULT_GTM_ID,
  enforceConsentMode = false,
}: GoogleTagManagerProps) {
  const cleanId = gtmId.trim();
  if (!cleanId) return null;

  const initScript = enforceConsentMode
    ? `
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      window.gtag = window.gtag || gtag;

      (function() {
        var gpc = !!navigator.globalPrivacyControl;
        var saved = null;
        try {
          var raw = localStorage.getItem('${CONSENT_STORAGE_KEY}');
          if (raw) saved = JSON.parse(raw);
        } catch (e) {}

        var pref = saved && saved.preferences ? 'granted' : 'denied';
        var analytics = !gpc && saved && saved.analytics ? 'granted' : 'denied';
        var marketing = !gpc && saved && saved.marketing ? 'granted' : 'denied';

        gtag('consent', 'default', {
          security_storage: 'granted',
          functionality_storage: pref,
          personalization_storage: pref,
          analytics_storage: analytics,
          ad_storage: marketing,
          ad_user_data: marketing,
          ad_personalization: marketing,
          wait_for_update: 500
        });
      })();

      gtag('js', new Date());
    `
    : `
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      window.gtag = window.gtag || gtag;
      gtag('js', new Date());
    `;

  return (
    <>
      <Script
        id="hiilbox-gtm-init"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{ __html: initScript }}
      />
      <Script
        id="hiilbox-gtm-loader"
        src={`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(cleanId)}`}
        strategy="afterInteractive"
      />
    </>
  );
}