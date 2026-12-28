"use client";

import React, {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";
import ThemeShell from "@/components/theme/ThemeShell";

type FaqCategoryId =
  | "general"
  | "fundraisers"
  | "donors"
  | "payments"
  | "withdrawals"
  | "security";

interface FaqCategoryMeta {
  id: FaqCategoryId;
  label: string;
  icon: string;
}

interface RawFaqEntry {
  id: string;
  category: FaqCategoryId;
  q: string;
  a: string;
}

interface IndexedFaqEntry extends RawFaqEntry {
  categoryLabel: string;
  qLower: string;
  aLower: string;
}

const FAQ_CATEGORIES: readonly FaqCategoryMeta[] = [
  { id: "general", label: "General", icon: "solar:chat-round-line-linear" },
  {
    id: "fundraisers",
    label: "For Fundraisers",
    icon: "solar:users-group-two-rounded-linear",
  },
  { id: "donors", label: "For Donors", icon: "solar:hand-heart-linear" },
  { id: "payments", label: "Payments", icon: "solar:card-linear" },
  { id: "withdrawals", label: "Withdrawals", icon: "solar:banknote-2-linear" },
  { id: "security", label: "Security", icon: "solar:shield-check-linear" },
];

const CATEGORY_LABEL_MAP = new Map<FaqCategoryId, string>(
  FAQ_CATEGORIES.map((cat) => [cat.id, cat.label])
);

const RAW_FAQS: readonly RawFaqEntry[] = [
  // General
  {
    id: "general-1",
    category: "general",
    q: "What is HiilBox?",
    a: "HiilBox is a trusted crowdfunding and donation platform that helps individuals, families, and organizations raise funds for personal, community, and humanitarian causes. Every campaign is reviewed before launch so supporters can give securely and transparently from anywhere in the world.",
  },
  {
    id: "general-2",
    category: "general",
    q: "How do I start a fundraising campaign?",
    a: "Click 'Start a fundraiser', create your account, and follow the guided setup. You will set a funding goal, write a clear story explaining how the funds will help, upload photos or a video, and complete identity verification so our team can review and publish your campaign.",
  },
  {
    id: "general-3",
    category: "general",
    q: "Is it free to create a campaign?",
    a: "Yes, creating a campaign on HiilBox is free with no upfront charges. A small platform and payment gateway processing fee is only deducted from each donation received to maintain secure payment processing and verification.",
  },
  {
    id: "general-4",
    category: "general",
    q: "What types of campaigns can I create?",
    a: "You can raise funds for medical care, education and scholarships, emergency relief, clean water and community development projects, non-profit initiatives, religious causes such as mosque construction, and family support, provided the campaign complies with our Terms of Service.",
  },
  {
    id: "general-5",
    category: "general",
    q: "How do donors make donations?",
    a: "Donors visit your campaign page, tap 'Donate', choose an amount in USD or SLSH, and complete payment using local mobile money (such as ZAAD, EVC Plus, Sahal, or eDahab) or an international debit or credit card.",
  },
  {
    id: "general-6",
    category: "general",
    q: "What payment methods are available?",
    a: "HiilBox accepts international debit and credit cards (Visa and Mastercard via SifaloPay) alongside popular local mobile money wallets including ZAAD, EVC Plus, Sahal, and eDahab.",
  },
  {
    id: "general-7",
    category: "general",
    q: "How and when can I receive the funds?",
    a: "Once your campaign receives donations and your identity and payout account are verified, you can request a withdrawal from your HiilBox dashboard. Approved payouts are transferred directly to your verified bank account or mobile money wallet within a few working days.",
  },

  // For Fundraisers
  {
    id: "fundraisers-1",
    category: "fundraisers",
    q: "Who can create a fundraising campaign?",
    a: "Anyone aged 18 or older with a valid government-issued ID and a local bank account or mobile money wallet in their verified name can create a campaign. Registered charities, schools, and NGOs can also fundraise by providing official registration documents.",
  },
  {
    id: "fundraisers-2",
    category: "fundraisers",
    q: "What documents do I need to verify my identity?",
    a: "You will need a clear photo of a valid government-issued ID (Passport or National ID card), a live selfie check, and your address or location details. Depending on the cause—such as medical treatment or an NGO project—supporting evidence may also be requested.",
  },
  {
    id: "fundraisers-3",
    category: "fundraisers",
    q: "Can I edit my campaign after it has been published?",
    a: "Yes, you can add new photos or videos and post progress updates to keep supporters informed. Changing the core purpose, funding goal, or beneficiary details after donations have been received requires a quick review by our team to protect donors.",
  },
  {
    id: "fundraisers-4",
    category: "fundraisers",
    q: "How do I post an update to my donors?",
    a: "Open your HiilBox dashboard, select your campaign, and go to the 'Updates' tab. Write your progress message and attach photos or videos to show the impact of supporters' contributions on your public campaign page.",
  },
  {
    id: "fundraisers-5",
    category: "fundraisers",
    q: "Are there any deadlines for my campaign?",
    a: "You can set a specific end date for time-sensitive needs such as urgent medical care, or run an ongoing campaign. Even after a deadline passes, you can still withdraw the cleared funds raised for your approved purpose.",
  },
  {
    id: "fundraisers-6",
    category: "fundraisers",
    q: "What happens if I don't reach my fundraising goal?",
    a: "If your full target is not reached but the approved purpose is still possible, you can still withdraw the net funds raised toward that cause. Every contribution counts toward making a tangible difference.",
  },

  // For Donors
  {
    id: "donors-1",
    category: "donors",
    q: "Is my donation secure?",
    a: "Yes. We use encrypted connections across checkout and partner with licensed local and international payment gateways. HiilBox never sees or stores your card numbers, CVV, or mobile money PINs.",
  },
  {
    id: "donors-2",
    category: "donors",
    q: "Can I make a donation anonymously?",
    a: "Yes. During checkout, check the anonymous donation option to hide your name from the public campaign page. Your contribution amount will still support the campaign goal.",
  },
  {
    id: "donors-3",
    category: "donors",
    q: "Will I receive a receipt for my donation?",
    a: "Yes. As soon as your payment is confirmed, you can download a branded PDF donation receipt immediately on screen, and a confirmation receipt is sent to your email address.",
  },
  {
    id: "donors-4",
    category: "donors",
    q: "Are my donations tax-deductible?",
    a: "Donations to personal or community fundraisers are voluntary gifts and are generally not tax-deductible. If you donate to a registered charity or NGO campaign, check directly with that organization regarding tax documentation.",
  },
  {
    id: "donors-5",
    category: "donors",
    q: "What happens if a campaign doesn't hit its goal?",
    a: "Unless a campaign is cancelled because its purpose can no longer take place, the net funds raised are still delivered to the verified organizer to help advance the stated cause.",
  },

  // Payments
  {
    id: "payments-1",
    category: "payments",
    q: "What payment methods does HiilBox accept?",
    a: "We accept Visa and Mastercard (including Apple Pay and Google Pay where supported via SifaloPay) as well as local mobile money wallets including ZAAD, EVC Plus, eDahab, and Sahal.",
  },
  {
    id: "payments-2",
    category: "payments",
    q: "Are there any transaction fees for donations?",
    a: "Starting a campaign is free. A small payment gateway and platform processing fee is deducted from each donation (3.9% total on mobile money and 6% total on cards), and donors can optionally leave a voluntary tip at checkout.",
  },
  {
    id: "payments-3",
    category: "payments",
    q: "What currencies are supported on the platform?",
    a: "Campaigns and checkout support US Dollars (USD) and Somaliland Shillings (SLSH), with the live exchange rate displayed clearly before you confirm payment.",
  },
  {
    id: "payments-4",
    category: "payments",
    q: "Why was my payment declined?",
    a: "Payments can be declined due to insufficient funds, an expired USSD PIN prompt on your phone, incorrect card details, or an online-transaction block from your bank. Verify your balance and try again, or contact your provider if the decline persists.",
  },
  {
    id: "payments-5",
    category: "payments",
    q: "Can I get a refund if I made a mistake?",
    a: "Yes. Mistaken donations reported within 48 hours—before funds are paid out to the organizer—can be refunded back to your original wallet or card. Contact support@hiilbox.com with your receipt reference.",
  },

  // Withdrawals
  {
    id: "withdrawals-1",
    category: "withdrawals",
    q: "How long does it take to receive a withdrawal?",
    a: "Once your payout request is submitted and verification checks are complete, payouts are normally processed within 2 to 5 working days to your verified mobile money wallet or local bank account.",
  },
  {
    id: "withdrawals-2",
    category: "withdrawals",
    q: "Are there fees for withdrawing funds?",
    a: "HiilBox does not charge an extra withdrawal fee. Your receiving bank or mobile money operator may apply their standard account or transfer tariff.",
  },
  {
    id: "withdrawals-3",
    category: "withdrawals",
    q: "How do I request a withdrawal?",
    a: "Sign in to your HiilBox account, open your dashboard Wallet, enter the available amount you want to withdraw, select your verified bank account or mobile money wallet, and submit the request.",
  },
  {
    id: "withdrawals-4",
    category: "withdrawals",
    q: "What is the minimum amount I can withdraw?",
    a: "HiilBox does not hold back completed fundraiser balances with arbitrary minimums. As long as your net balance covers standard network transfer requirements and your KYC verification is approved, you can request your payout.",
  },
  {
    id: "withdrawals-5",
    category: "withdrawals",
    q: "Which accounts can receive payouts?",
    a: "For security and compliance, payouts are sent in USD or SLSH to a local mobile money wallet or local bank account registered in the verified organizer's (or organization's) own legal name.",
  },

  // Security
  {
    id: "security-1",
    category: "security",
    q: "How does HiilBox keep my personal information secure?",
    a: "We encrypt data in transit using SSL/TLS, store credentials in encrypted form, restrict KYC verification documents to trained compliance staff, and never sell your personal information.",
  },
  {
    id: "security-2",
    category: "security",
    q: "How do you verify the legitimacy of a campaign?",
    a: "Every organizer completes manual identity verification (government-issued ID and live selfie check) and provides supporting evidence of need before campaigns go live and before payouts are released.",
  },
  {
    id: "security-3",
    category: "security",
    q: "Are my payment details safe when donating?",
    a: "Yes. Card payments are processed through PCI-compliant checkout via SifaloPay and mobile money payments are authorized directly on your phone. HiilBox never stores card numbers or mobile wallet PINs.",
  },
  {
    id: "security-4",
    category: "security",
    q: "What happens if I suspect a campaign is fraudulent?",
    a: "Use the report link on any campaign page or email support@hiilbox.com. Our Trust & Safety team investigates every report promptly and places payouts on hold while reviewing the campaign.",
  },
  {
    id: "security-5",
    category: "security",
    q: "Does HiilBox have a refund policy for fraud?",
    a: "Yes. Under the HiilBox Guarantee, if an investigation confirms a campaign was fraudulent or funds were misused, eligible donors are protected as outlined in our Terms of Service.",
  },
];

// Hoist indexed FAQs & per-category lookup map once at module load
const INDEXED_FAQS: readonly IndexedFaqEntry[] = RAW_FAQS.map((item) => ({
  ...item,
  categoryLabel: CATEGORY_LABEL_MAP.get(item.category) ?? "General",
  qLower: item.q.toLowerCase(),
  aLower: item.a.toLowerCase(),
}));

const FAQS_BY_CATEGORY = new Map<FaqCategoryId, IndexedFaqEntry[]>();
for (const cat of FAQ_CATEGORIES) {
  FAQS_BY_CATEGORY.set(
    cat.id,
    INDEXED_FAQS.filter((faq) => faq.category === cat.id)
  );
}

const FAQ_CATEGORY_INDEX = new Map<string, number>();
for (const list of FAQS_BY_CATEGORY.values()) {
  list.forEach((entry, idx) => FAQ_CATEGORY_INDEX.set(entry.id, idx + 1));
}

const JOURNEY_STEPS_SUMMARY: readonly { num: string; label: string }[] = [
  { num: "01", label: "Create account" },
  { num: "02", label: "Tell your story" },
  { num: "03", label: "Verify & review" },
  { num: "04", label: "Share link" },
  { num: "05", label: "Receive gifts" },
  { num: "06", label: "Withdraw funds" },
];

// Hoist static revenue sparkline SVG outside component
const ANALYTICS_SPARKLINE_SVG = (
  <svg
    viewBox="0 0 240 68"
    className="h-20 sm:h-24 w-full overflow-visible"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="hiilboxHowChartArea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#01A14B" stopOpacity="0.24" />
        <stop offset="100%" stopColor="#01A14B" stopOpacity="0.0" />
      </linearGradient>
    </defs>
    <path
      d="M0,64 L0,56 C24,55 42,46 66,42 C88,38 106,10 124,10 C142,10 162,36 184,34 C204,32 222,20 240,16 L240,64 Z"
      fill="url(#hiilboxHowChartArea)"
    />
    <path
      d="M0,56 C24,55 42,46 66,42 C88,38 106,10 124,10 C142,10 162,36 184,34 C204,32 222,20 240,16"
      fill="none"
      stroke="#01A14B"
      strokeWidth="2.25"
      strokeLinecap="round"
    />
    <circle cx="124" cy="10" r="4" fill="#01A14B" />
    <circle
      cx="124"
      cy="10"
      r="7"
      fill="none"
      stroke="#01A14B"
      strokeOpacity="0.3"
      strokeWidth="2"
    />
  </svg>
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const clean = query.trim();
  if (clean.length < 2) return <>{text}</>;

  const parts = text.split(new RegExp(`(${escapeRegExp(clean)})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === clean.toLowerCase() ? (
          <mark
            key={i}
            className="rounded-xs bg-[#FDE08D]/80 px-0.5 text-inherit dark:bg-[#FDE08D]/30 dark:text-emerald-200"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

interface FaqCategoryTabsProps {
  activeTab: FaqCategoryId;
  onSelectTab: (tab: FaqCategoryId) => void;
}

const FaqCategoryTabs = memo(function FaqCategoryTabs({
  activeTab,
  onSelectTab,
}: FaqCategoryTabsProps) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<
    Partial<Record<FaqCategoryId, HTMLButtonElement | null>>
  >({});
  const thumbMetricsRef = useRef({ widthPct: 36, leftPct: 0 });
  const hasMountedRef = useRef(false);

  const [scrollState, setScrollState] = useState({
    canScroll: true,
    canScrollLeft: false,
    canScrollRight: true,
  });
  const [isDraggingThumb, setIsDraggingThumb] = useState(false);

  const syncScrollMetrics = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;

    const { clientWidth, scrollWidth, scrollLeft } = el;
    const maxScroll = Math.max(0, scrollWidth - clientWidth);
    const canScroll = maxScroll > 2;
    const canScrollLeft = scrollLeft > 2;
    const canScrollRight = scrollLeft < maxScroll - 2;

    let widthPct = 100;
    let leftPct = 0;

    if (canScroll && scrollWidth > 0) {
      widthPct = Math.max(22, Math.min(100, (clientWidth / scrollWidth) * 100));
      const progress = Math.min(1, Math.max(0, scrollLeft / maxScroll));
      leftPct = progress * (100 - widthPct);
    }

    thumbMetricsRef.current = { widthPct, leftPct };

    // Update thumb position directly on the DOM node for 60-120fps scrolling with zero parent re-renders
    if (thumbRef.current) {
      thumbRef.current.style.width = `${widthPct.toFixed(2)}%`;
      thumbRef.current.style.left = `${leftPct.toFixed(2)}%`;
    }

    setScrollState((prev) =>
      prev.canScroll === canScroll &&
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { canScroll, canScrollLeft, canScrollRight }
    );
  }, []);

  // Measure horizontal overflow on mount and resize
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;

    syncScrollMetrics();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", syncScrollMetrics, { passive: true });
      return () => window.removeEventListener("resize", syncScrollMetrics);
    }

    const observer = new ResizeObserver(() => {
      syncScrollMetrics();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncScrollMetrics]);

  // Center the active category pill when tapped (or if remounted after clearing search)
  useEffect(() => {
    const isFirstMount = !hasMountedRef.current;
    hasMountedRef.current = true;

    const container = stripRef.current;
    const activeBtn = tabRefs.current[activeTab];
    if (!container || !activeBtn) {
      syncScrollMetrics();
      return;
    }

    if (container.scrollWidth - container.clientWidth <= 2) {
      syncScrollMetrics();
      return;
    }

    if (isFirstMount && activeTab === "general") {
      syncScrollMetrics();
      return;
    }

    const targetLeft =
      activeBtn.offsetLeft -
      container.clientWidth / 2 +
      activeBtn.clientWidth / 2;

    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: isFirstMount ? "auto" : "smooth",
    });
    syncScrollMetrics();
  }, [activeTab, syncScrollMetrics]);

  const handleArrowScroll = useCallback((direction: "left" | "right") => {
    const el = stripRef.current;
    if (!el) return;

    const step = Math.max(150, Math.round(el.clientWidth * 0.68));
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextLeft =
      direction === "left"
        ? Math.max(0, el.scrollLeft - step)
        : Math.min(maxScroll, el.scrollLeft + step);

    el.scrollTo({ left: nextLeft, behavior: "smooth" });
  }, []);

  // Tap anywhere on the scrollbar track to jump smoothly
  const handleTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const container = stripRef.current;
      const track = trackRef.current;
      if (!container || !track) return;

      const maxScroll = container.scrollWidth - container.clientWidth;
      if (maxScroll <= 2) return;

      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;

      const { widthPct } = thumbMetricsRef.current;
      const clickPct = ((e.clientX - rect.left) / rect.width) * 100;
      const travelRange = Math.max(1, 100 - widthPct);
      const targetProgress = Math.min(
        1,
        Math.max(0, (clickPct - widthPct / 2) / travelRange)
      );

      container.scrollTo({
        left: targetProgress * maxScroll,
        behavior: "smooth",
      });
    },
    []
  );

  // Drag the emerald scrollbar thumb 1:1 on touch or mouse
  const handleThumbPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.preventDefault();

      const container = stripRef.current;
      const track = trackRef.current;
      if (!container || !track) return;

      const maxScroll = container.scrollWidth - container.clientWidth;
      if (maxScroll <= 2) return;

      setIsDraggingThumb(true);
      const startX = e.clientX;
      const startScrollLeft = container.scrollLeft;
      const { widthPct } = thumbMetricsRef.current;

      const onPointerMove = (moveEvent: PointerEvent) => {
        const trackWidth = track.getBoundingClientRect().width;
        if (trackWidth <= 0) return;

        const thumbPx = (widthPct / 100) * trackWidth;
        const usableTrackPx = Math.max(1, trackWidth - thumbPx);
        const deltaX = moveEvent.clientX - startX;

        container.scrollLeft =
          startScrollLeft + (deltaX / usableTrackPx) * maxScroll;
      };

      const onPointerUp = () => {
        setIsDraggingThumb(false);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
      };

      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
    },
    []
  );

  const arrowDisplayClass = scrollState.canScroll ? "flex" : "flex md:hidden";

  return (
    <div className="mt-5 w-full select-none">
      {/* Row 1: Left Arrow + Scrollable Category Pill Rail + Right Arrow */}
      <div className="flex w-full items-center gap-2">
        <button
          type="button"
          onClick={() => handleArrowScroll("left")}
          disabled={!scrollState.canScrollLeft}
          aria-label="Scroll FAQ categories left"
          className={`${arrowDisplayClass} h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-150 ${
            scrollState.canScrollLeft
              ? "cursor-pointer border-[#CFE0D5] bg-white text-[#0F1F17] shadow-xs hover:border-[#01A14B] hover:text-[#018B41] active:scale-95 dark:border-[#243A2E] dark:bg-[#121F18] dark:text-white dark:hover:border-[#01A14B] dark:hover:text-[#34D399]"
              : "cursor-not-allowed border-[#E5ECE7] bg-[#F1F5F2] text-[#9AA9A0] opacity-55 dark:border-[#1B2C23] dark:bg-[#0E1813] dark:text-gray-600"
          }`}
        >
          <Icon icon="solar:alt-arrow-left-linear" className="h-4 w-4" />
        </button>

        {/* Scrollable Pill Viewport with edge fade gradients */}
        <div className="relative min-w-0 flex-1">
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-4 bg-gradient-to-r from-[#F6F9F7] to-transparent transition-opacity duration-150 dark:from-[#0B1410] ${
              scrollState.canScrollLeft ? "opacity-100" : "opacity-0"
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 right-0 z-10 w-4 bg-gradient-to-l from-[#F6F9F7] to-transparent transition-opacity duration-150 dark:from-[#0B1410] ${
              scrollState.canScrollRight ? "opacity-100" : "opacity-0"
            }`}
          />

          <div
            ref={stripRef}
            role="tablist"
            aria-label="FAQ categories"
            onScroll={syncScrollMetrics}
            className={`flex w-full items-center gap-2 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${
              scrollState.canScroll ? "" : "md:justify-center"
            }`}
          >
            {FAQ_CATEGORIES.map((tab, idx) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTab(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                      e.preventDefault();
                      const delta = e.key === "ArrowRight" ? 1 : -1;
                      const nextIdx =
                        (idx + delta + FAQ_CATEGORIES.length) %
                        FAQ_CATEGORIES.length;
                      const nextTab = FAQ_CATEGORIES[nextIdx];
                      if (nextTab) {
                        onSelectTab(nextTab.id);
                        tabRefs.current[nextTab.id]?.focus();
                      }
                    }
                  }}
                  className={`inline-flex min-h-[42px] shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
                    active
                      ? "bg-[#01A14B] text-white shadow-xs"
                      : "border border-[#DCE6DF] dark:border-[#21362B] bg-white dark:bg-[#121F18] text-[#3B4D42] dark:text-gray-300 hover:border-[#01A14B] hover:text-[#018B41]"
                  }`}
                >
                  <Icon icon={tab.icon} className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleArrowScroll("right")}
          disabled={!scrollState.canScrollRight}
          aria-label="Scroll FAQ categories right"
          className={`${arrowDisplayClass} h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-150 ${
            scrollState.canScrollRight
              ? "cursor-pointer border-[#CFE0D5] bg-white text-[#0F1F17] shadow-xs hover:border-[#01A14B] hover:text-[#018B41] active:scale-95 dark:border-[#243A2E] dark:bg-[#121F18] dark:text-white dark:hover:border-[#01A14B] dark:hover:text-[#34D399]"
              : "cursor-not-allowed border-[#E5ECE7] bg-[#F1F5F2] text-[#9AA9A0] opacity-55 dark:border-[#1B2C23] dark:bg-[#0E1813] dark:text-gray-600"
          }`}
        >
          <Icon icon="solar:alt-arrow-right-linear" className="h-4 w-4" />
        </button>
      </div>

      {/* Row 2: Always-Visible Interactive Mobile Scrollbar (Works on iOS Safari/Chrome & Android) */}
      <div
        aria-hidden="true"
        className={`${
          scrollState.canScroll ? "block" : "block md:hidden"
        } mt-2.5 px-11`}
      >
        <div
          ref={trackRef}
          onPointerDown={handleTrackPointerDown}
          className="relative cursor-pointer py-2 -my-2 touch-none"
        >
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#DCE6DF] dark:bg-[#1E3127]">
            <div
              ref={thumbRef}
              onPointerDown={handleThumbPointerDown}
              style={{ width: "36%", left: "0%" }}
              className={`absolute inset-y-0 rounded-full transition-colors duration-150 ${
                isDraggingThumb
                  ? "cursor-grabbing bg-[#018B41] dark:bg-emerald-300"
                  : "cursor-grab bg-[#01A14B] hover:bg-[#018B41] dark:bg-[#34D399] dark:hover:bg-emerald-300"
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
});



 const SITE_URL = "https://hiilbox.com";
const HOW_IT_WORKS_URL = `${SITE_URL}/how-it-works`;

const HOW_IT_WORKS_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${HOW_IT_WORKS_URL}#webpage`,
      url: HOW_IT_WORKS_URL,
      name: "How Hiilbox Works | Start a Verified Fundraiser in 6 Steps",
      description:
        "See how Hiilbox works in 6 steps: launch a free fundraiser, complete KYC, accept ZAAD, EVC Plus, eDahab, Sahal, or card donations, and withdraw payouts.",
      inLanguage: "en-US",
      isPartOf: {
        "@id": `${SITE_URL}/#website`,
      },
      about: {
        "@id": `${SITE_URL}/#organization`,
      },
      breadcrumb: {
        "@id": `${HOW_IT_WORKS_URL}#breadcrumb`,
      },
      mainEntity: {
        "@id": `${HOW_IT_WORKS_URL}#howto`,
      },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${HOW_IT_WORKS_URL}#breadcrumb`,
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: SITE_URL,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "How It Works",
          item: HOW_IT_WORKS_URL,
        },
      ],
    },
    {
      "@type": "HowTo",
      "@id": `${HOW_IT_WORKS_URL}#howto`,
      name: "How to Start a Verified Fundraiser on Hiilbox",
      description:
        "Turn your cause into verified support in six steps—from account setup and KYC review to mobile money or card donations and local payouts.",
      totalTime: "PT5M",
      estimatedCost: {
        "@type": "MonetaryAmount",
        currency: "USD",
        value: "0",
      },
      step: [
        {
          "@type": "HowToStep",
          position: 1,
          name: "Create your Hiilbox account",
          text: "Register with your email and phone number to set up your organizer profile in under two minutes.",
          url: `${HOW_IT_WORKS_URL}#step-01`,
        },
        {
          "@type": "HowToStep",
          position: 2,
          name: "Tell your story",
          text: "Set your target goal, upload photos or an MP4 story video, and explain clearly how every dollar helps.",
          url: `${HOW_IT_WORKS_URL}#step-02`,
        },
        {
          "@type": "HowToStep",
          position: 3,
          name: "Verification and review",
          text: "Submit your government-issued ID and supporting documents for manual review before launch.",
          url: `${HOW_IT_WORKS_URL}#step-03`,
        },
        {
          "@type": "HowToStep",
          position: 4,
          name: "Share your campaign",
          text: "Use built-in WhatsApp, Facebook, X, and direct link tools to reach family, diaspora networks, and global supporters.",
          url: `${HOW_IT_WORKS_URL}#step-04`,
        },
        {
          "@type": "HowToStep",
          position: 5,
          name: "Receive donations globally and locally",
          text: "Accept contributions in USD and SLSH via ZAAD, EVC Plus, Sahal, eDahab, and international Visa or Mastercard cards.",
          url: `${HOW_IT_WORKS_URL}#step-05`,
        },
        {
          "@type": "HowToStep",
          position: 6,
          name: "Request your payout",
          text: "Withdraw cleared net funds from your Hiilbox Wallet directly to your verified local bank account or mobile money wallet.",
          url: `${HOW_IT_WORKS_URL}#step-06`,
        },
      ],
    },
    {
      "@type": "FAQPage",
      "@id": `${HOW_IT_WORKS_URL}#faq`,
      url: `${HOW_IT_WORKS_URL}#faqs`,
      isPartOf: {
        "@id": `${HOW_IT_WORKS_URL}#webpage`,
      },
      mainEntity: RAW_FAQS.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.a,
        },
      })),
    },
  ],
  
};

const HOW_IT_WORKS_JSON_LD_HTML = JSON.stringify(HOW_IT_WORKS_JSON_LD).replace(
  /</g,
  "\\u003c"
);

export default function HowItWorksPage() {
  const [activeTab, setActiveTab] = useState<FaqCategoryId>("general");
  const [openFaqId, setOpenFaqId] = useState<string | null>("general-1");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const handleTabClick = useCallback((tab: FaqCategoryId) => {
    setActiveTab(tab);
    setSearchQuery("");
    const firstInTab = FAQS_BY_CATEGORY.get(tab)?.[0];
    setOpenFaqId(firstInTab ? firstInTab.id : null);
  }, []);

  const handleToggleFaq = useCallback((id: string) => {
    setOpenFaqId((prev) => (prev === id ? null : id));
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery("");
    searchInputRef.current?.focus();
  }, []);

  // When typing in search, match across all 6 FAQ categories so answers are never hidden in inactive tabs
  const displayedFaqs = useMemo<readonly IndexedFaqEntry[]>(() => {
    if (!normalizedQuery) {
      return FAQS_BY_CATEGORY.get(activeTab) ?? [];
    }
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return INDEXED_FAQS.filter((faq) =>
      tokens.every(
        (tok) => faq.qLower.includes(tok) || faq.aLower.includes(tok)
      )
    );
  }, [activeTab, normalizedQuery]);

 

  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F6F9F7] dark:bg-[#0B1410] text-[#0F1F17] dark:text-white transition-colors duration-200">
        <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: HOW_IT_WORKS_JSON_LD_HTML,
        }}
      />
        {/* =====================================================
            1. HERO & 6-STEP JOURNEY RAIL
        ===================================================== */}
        <section
          aria-labelledby="how-hero-heading"
          className="border-b border-[#E2EAE4] dark:border-[#1B2D23] bg-white dark:bg-[#0E1914]"
        >
          <div className="mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8 pt-10 pb-12 sm:pt-14 sm:pb-16 lg:pt-20 lg:pb-20">
            <div className="mx-auto max-w-3xl text-left sm:text-center">
              <p className="text-sm font-semibold text-[#018B41] dark:text-[#34D399]">
                How HiilBox works
              </p>

              <h1
                id="how-hero-heading"
                className="mt-2.5 text-[30px] sm:text-[42px] lg:text-[52px] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0F1F17] dark:text-white"
              >
                Turn your cause into verified support in six clear steps
              </h1>

              <p className="mt-4 sm:mx-auto max-w-[62ch] text-[15.5px] sm:text-[17px] leading-[1.65] text-[#4E5E54] dark:text-gray-300">
              Built for fundraisers across Somalia, Somaliland, the Horn of
              Africa, and the global diaspora—from KYC verification to
              receiving ZAAD, EVC Plus, eDahab, Sahal, or card donations and
              withdrawing payouts.

            </p>
              {/* Primary Hero Actions */}
              <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center sm:justify-center gap-3">
                <Link
                  href="/signup?type=fundraiser"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-[#01A14B] px-7 py-3 text-[15px] font-extrabold text-white transition-colors hover:bg-[#018B41] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#01A14B]"
                >
                  Start a fundraiser
                </Link>
                <a
                  href="#steps"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-[#D5E0D8] dark:border-[#243A2E] bg-[#F6F9F7] dark:bg-[#13221B] px-7 py-3 text-[15px] font-bold text-[#0F1F17] dark:text-white transition-colors hover:border-[#01A14B] hover:text-[#018B41] dark:hover:text-[#34D399]"
                >
                  See the 6 steps
                </a>
              </div>
            </div>

            {/* Responsive 6-Step Overview Strip (2x3 on phones, 3x2 on tablets, 6-across on desktop) */}
            <div className="mt-10 sm:mt-12 rounded-2xl border border-[#E2EAE4] dark:border-[#1E3127] bg-[#F6F9F7] dark:bg-[#111E17] p-3.5 sm:p-5">
              <ol className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 sm:gap-3">
                {JOURNEY_STEPS_SUMMARY.map((item) => (
                  <li key={item.num} className="min-w-0">
                    <a
                      href={`#step-${item.num}`}
                      className="group flex items-center gap-2.5 rounded-xl bg-white dark:bg-[#16271E] px-3 py-2.5 border border-[#E5ECE7] dark:border-[#21362B] transition-colors hover:border-[#01A14B]"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[11px] font-extrabold text-[#018B41] dark:text-[#34D399] group-hover:bg-[#01A14B] group-hover:text-white transition-colors">
                        {item.num}
                      </span>
                      <span className="truncate text-xs sm:text-[13px] font-bold text-[#14261C] dark:text-gray-200">
                        {item.label}
                      </span>
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* =====================================================
            2. THE 6 STEPS GRID (FLUID & OVERFLOW-PROOF)
        ===================================================== */}
        <section
          id="steps"
          aria-labelledby="steps-section-heading"
          className="mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 lg:pt-24"
        >
          <div className="mb-8 sm:mb-12 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-xl">
              <h2
                id="steps-section-heading"
                className="text-[24px] sm:text-[32px] lg:text-[36px] font-extrabold leading-[1.15] tracking-[-0.025em] text-[#0F1F17] dark:text-white"
              >
                How a fundraiser moves from idea to payout
              </h2>
            </div>
            <p className="max-w-[44ch] text-sm sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
              Zero upfront fees to launch. Every organizer is verified before
              funds move.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-2">
            {/* ---------- STEP 01 ---------- */}
            <article
              id="step-01"
              className="scroll-mt-24 flex flex-col justify-between gap-6 rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 lg:p-8 shadow-[0_6px_24px_rgba(15,31,23,0.03)] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 sm:w-[46%]">
                <div className="inline-flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:user-plus-bold" className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                    Step 01
                  </span>
                </div>

                <h3 className="mt-3.5 text-[19px] sm:text-[21px] font-extrabold leading-snug text-[#0F1F17] dark:text-white">
                  Create your HiilBox account
                </h3>
                <p className="mt-2 text-[14.5px] sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Register with your email and phone number to set up your
                  organizer profile in under two minutes.
                </p>
              </div>

              {/* Fluid UI Preview */}
              <div className="w-full min-w-0 sm:w-[54%]">
                <div className="rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-gray-300 dark:bg-gray-600" />
                      <span className="h-2 w-2 rounded-full bg-gray-300 dark:bg-gray-600" />
                      <span className="h-2 w-2 rounded-full bg-gray-300 dark:bg-gray-600" />
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F6EE] dark:bg-[#01A14B]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                      <Icon icon="solar:user-circle-bold" className="h-3.5 w-3.5" />
                      Organizer
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2 text-xs text-[#526358] dark:text-gray-300">
                      <Icon
                        icon="solar:user-rounded-linear"
                        className="h-4 w-4 shrink-0 text-[#01A14B]"
                      />
                      <span className="truncate">Amina Hassan</span>
                    </div>
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2 text-xs text-[#526358] dark:text-gray-300">
                      <Icon
                        icon="solar:letter-linear"
                        className="h-4 w-4 shrink-0 text-[#01A14B]"
                      />
                      <span className="truncate">amina@example.com</span>
                    </div>
                  </div>

                  <div className="mt-3 flex h-9 items-center justify-center rounded-xl bg-[#01A14B] text-xs font-extrabold text-white">
                    Create account
                  </div>
                </div>
              </div>
            </article>

            {/* ---------- STEP 02 ---------- */}
            <article
              id="step-02"
              className="scroll-mt-24 flex flex-col justify-between gap-6 rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 lg:p-8 shadow-[0_6px_24px_rgba(15,31,23,0.03)] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 sm:w-[46%]">
                <div className="inline-flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:pen-new-square-bold" className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                    Step 02
                  </span>
                </div>

                <h3 className="mt-3.5 text-[19px] sm:text-[21px] font-extrabold leading-snug text-[#0F1F17] dark:text-white">
                  Tell your story
                </h3>
                <p className="mt-2 text-[14.5px] sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Set your target goal, upload photos or an MP4 story video,
                  and explain clearly how every dollar will help.
                </p>
              </div>

              <div className="w-full min-w-0 sm:w-[54%]">
                <div className="rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                  <div className="grid grid-cols-12 items-center gap-3">
                    <div className="col-span-5 flex aspect-[4/3] flex-col items-center justify-center rounded-xl bg-[#032D18] text-white relative overflow-hidden">
                      <Icon
                        icon="solar:play-circle-bold"
                        className="h-8 w-8 text-[#34D399]"
                      />
                      <span className="mt-1 text-[11px] font-semibold text-emerald-100/90">
                        Story video
                      </span>
                    </div>

                    <div className="col-span-7 min-w-0">
                      <div className="text-xs font-semibold text-[#5E7065] dark:text-gray-400">
                        Fundraising goal
                      </div>
                      <div className="mt-0.5 text-xl sm:text-2xl font-extrabold tracking-tight text-[#0F1F17] dark:text-white">
                        $5,000
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#DCE6DF] dark:border-[#22382C] bg-white dark:bg-[#13221B] px-2 py-1 text-[11px] font-semibold text-[#2E4035] dark:text-gray-300">
                          <Icon icon="solar:gallery-bold" className="h-3.5 w-3.5 text-[#01A14B]" />
                          Photos
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#DCE6DF] dark:border-[#22382C] bg-white dark:bg-[#13221B] px-2 py-1 text-[11px] font-semibold text-[#2E4035] dark:text-gray-300">
                          <Icon icon="solar:videocamera-record-bold" className="h-3.5 w-3.5 text-[#01A14B]" />
                          Video
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* ---------- STEP 03 ---------- */}
            <article
              id="step-03"
              className="scroll-mt-24 flex flex-col justify-between gap-6 rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 lg:p-8 shadow-[0_6px_24px_rgba(15,31,23,0.03)] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 sm:w-[46%]">
                <div className="inline-flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:shield-check-bold" className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                    Step 03
                  </span>
                </div>

                <h3 className="mt-3.5 text-[19px] sm:text-[21px] font-extrabold leading-snug text-[#0F1F17] dark:text-white">
                  Verification and review
                </h3>
                <p className="mt-2 text-[14.5px] sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Submit your ID and supporting documents. Our team reviews
                  every fundraiser by hand before it goes live.
                </p>
              </div>

              <div className="w-full min-w-0 sm:w-[54%]">
                <div className="rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0F1F17] dark:text-white">
                      KYC Checklist
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#01A14B] px-2.5 py-0.5 text-[11px] font-bold text-white">
                      <Icon icon="solar:check-read-linear" className="h-3.5 w-3.5" />
                      Approved
                    </span>
                  </div>

                  <div className="space-y-2">
                    {[
                      { icon: "solar:id-card-bold", label: "Government ID & selfie" },
                      { icon: "solar:document-text-bold", label: "Supporting evidence" },
                      { icon: "solar:wallet-2-bold", label: "Verified payout account" },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2"
                      >
                        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#2B3D32] dark:text-gray-200">
                          <Icon
                            icon={row.icon}
                            className="h-4 w-4 shrink-0 text-[#01A14B]"
                          />
                          <span className="truncate">{row.label}</span>
                        </span>
                        <Icon
                          icon="solar:check-circle-bold"
                          className="h-4 w-4 shrink-0 text-[#01A14B] dark:text-[#34D399]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>

            {/* ---------- STEP 04 ---------- */}
            <article
              id="step-04"
              className="scroll-mt-24 flex flex-col justify-between gap-6 rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 lg:p-8 shadow-[0_6px_24px_rgba(15,31,23,0.03)] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 sm:w-[46%]">
                <div className="inline-flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:share-circle-bold" className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                    Step 04
                  </span>
                </div>

                <h3 className="mt-3.5 text-[19px] sm:text-[21px] font-extrabold leading-snug text-[#0F1F17] dark:text-white">
                  Share your campaign
                </h3>
                <p className="mt-2 text-[14.5px] sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Use built-in WhatsApp, Facebook, X, and direct link tools to
                  reach family, diaspora networks, and supporters worldwide.
                </p>
              </div>

              <div className="w-full min-w-0 sm:w-[54%]">
                <div className="rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE6DF] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2">
                    <span className="truncate text-xs font-medium text-[#526358] dark:text-gray-300">
                      hiilbox.com/campaign/clean-water
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#E8F6EE] dark:bg-[#01A14B]/20 px-2 py-0.5 text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                      <Icon icon="solar:copy-bold" className="h-3 w-3" />
                      Copy
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {[
                      {
                        label: "WhatsApp",
                        icon: "fa-brands:whatsapp",
                        bg: "bg-[#25D366] text-white",
                      },
                      {
                        label: "Facebook",
                        icon: "fa-brands:facebook-f",
                        bg: "bg-[#1877F2] text-white",
                      },
                      {
                        label: "X",
                        icon: "fa-brands:x-twitter",
                        bg: "bg-[#0F171A] text-white dark:bg-white/15",
                      },
                      {
                        label: "QR / Link",
                        icon: "solar:share-bold",
                        bg: "bg-white dark:bg-[#16271E] text-[#14261C] dark:text-gray-200 border border-[#DCE6DF] dark:border-[#243B2F]",
                      },
                    ].map((net) => (
                      <div
                        key={net.label}
                        className="flex flex-col items-center gap-1"
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full shadow-xs ${net.bg}`}
                        >
                          <Icon icon={net.icon} className="h-4 w-4" />
                        </span>
                        <span className="truncate text-[11px] font-semibold text-[#526358] dark:text-gray-400">
                          {net.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>

            {/* ---------- STEP 05 ---------- */}
            <article
              id="step-05"
              className="scroll-mt-24 flex flex-col justify-between gap-6 rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 lg:p-8 shadow-[0_6px_24px_rgba(15,31,23,0.03)] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 sm:w-[46%]">
                <div className="inline-flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:hand-money-bold" className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                    Step 05
                  </span>
                </div>

                <h3 className="mt-3.5 text-[19px] sm:text-[21px] font-extrabold leading-snug text-[#0F1F17] dark:text-white">
                  Receive donations globally &amp; locally
                </h3>
                <p className="mt-2 text-[14.5px] sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Accept instant contributions via regional mobile money
                  wallets alongside international Visa and Mastercard cards.
                </p>
              </div>

              <div className="w-full min-w-0 sm:w-[54%]">
                <div className="rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#0F1F17] dark:text-white">
                      Active Gateways
                    </span>
                    <span className="text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                      USD &amp; SLSH
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { badge: "ZAAD", name: "Zaad Service", color: "bg-[#00A651]" },
                      { badge: "EVC", name: "EVC Plus", color: "bg-[#00529B]" },
                      { badge: "SAHAL", name: "Sahal / eDahab", color: "bg-[#D97706]" },
                      { badge: "CARD", name: "Visa & Mastercard", color: "bg-[#16324F]" },
                    ].map((gw) => (
                      <div
                        key={gw.badge}
                        className="flex flex-col justify-between rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-white ${gw.color}`}
                          >
                            {gw.badge}
                          </span>
                          <span className="h-2 w-2 rounded-full bg-[#01A14B]" />
                        </div>
                        <span className="mt-2 truncate text-xs font-semibold text-[#2B3D32] dark:text-gray-200">
                          {gw.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>

            {/* ---------- STEP 06 ---------- */}
            <article
              id="step-06"
              className="scroll-mt-24 flex flex-col justify-between gap-6 rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 lg:p-8 shadow-[0_6px_24px_rgba(15,31,23,0.03)] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 sm:w-[46%]">
                <div className="inline-flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:banknote-2-bold" className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                    Step 06
                  </span>
                </div>

                <h3 className="mt-3.5 text-[19px] sm:text-[21px] font-extrabold leading-snug text-[#0F1F17] dark:text-white">
                  Request your payout
                </h3>
                <p className="mt-2 text-[14.5px] sm:text-[15px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Withdraw cleared funds from your HiilBox Wallet directly to
                  your verified local bank account or mobile money wallet.
                </p>
              </div>

              <div className="w-full min-w-0 sm:w-[54%]">
                <div className="rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold text-[#5E7065] dark:text-gray-400">
                        Available balance
                      </div>
                      <div className="text-lg sm:text-xl font-extrabold text-[#0F1F17] dark:text-white">
                        $4,680.00
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F6EE] dark:bg-[#01A14B]/20 px-2.5 py-1 text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                      <Icon icon="solar:check-circle-bold" className="h-3.5 w-3.5" />
                      Ready
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-semibold text-[#2B3D32] dark:text-gray-200">
                      <Icon
                        icon="solar:wallet-money-bold"
                        className="h-4 w-4 shrink-0 text-[#01A14B]"
                      />
                      <span className="truncate">Verified Bank / Wallet</span>
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                      2–5 days
                    </span>
                  </div>

                  <div className="mt-3 flex h-9 items-center justify-center rounded-xl bg-[#032D18] dark:bg-[#01A14B] text-xs font-extrabold text-white">
                    Request payout
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* =====================================================
            3. ORGANIZER WORKSPACE & PLATFORM FEATURES
        ===================================================== */}
        <section
          aria-labelledby="features-section-heading"
          className="mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8 pt-16 sm:pt-20 lg:pt-28 pb-16 sm:pb-20 lg:pb-24 [content-visibility:auto] [contain-intrinsic-size:1px_900px]"
        >
          <div className="mx-auto max-w-2xl text-left sm:text-center">
            <p className="text-sm font-semibold text-[#018B41] dark:text-[#34D399]">
              Organizer dashboard
            </p>
            <h2
              id="features-section-heading"
              className="mt-2 text-[24px] sm:text-[32px] lg:text-[40px] font-extrabold leading-[1.15] tracking-[-0.025em] text-[#0F1F17] dark:text-white"
            >
              Everything you need to run and track your campaign
            </h2>
            <p className="mt-3.5 text-[15px] sm:text-base leading-relaxed text-[#526358] dark:text-gray-300">
              Monitor gross and net donations in real time, publish media-rich
              stories, stay connected with supporters, and request payouts from
              one clean workspace.
            </p>
          </div>

          {/* Top Row: 2 Wide Feature Cards */}
          <div className="mt-10 sm:mt-12 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Feature 1: Dashboard Analytics */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#CFE5D7] dark:border-[#1E382B] bg-[#EAF5EE] dark:bg-[#112119] p-5 sm:p-7 lg:p-8 lg:col-span-7">
              <div>
                <div className="flex items-center gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399] shadow-xs">
                    <Icon icon="solar:chart-square-bold" className="h-6 w-6" />
                  </span>
                  <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0F1F17] dark:text-white">
                    Real-time dashboard analytics
                  </h3>
                </div>
                <p className="mt-3 max-w-[56ch] text-[14.5px] sm:text-[15.5px] leading-relaxed text-[#43564B] dark:text-gray-300">
                  Track gross raised, net balance after gateway fees, average
                  gift size, and daily momentum at a glance.
                </p>
              </div>

              {/* Responsive Analytics Mockup (2x2 KPIs on mobile -> 4x1 on sm+) */}
              <div className="mt-6 rounded-2xl border border-[#DCE8E0] dark:border-[#21382C] bg-white dark:bg-[#0D1712] p-4 sm:p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-[#0F1F17] dark:text-white">
                    Campaign overview
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2EAE4] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#14231B] px-2.5 py-1 text-xs font-semibold text-[#526358] dark:text-gray-300">
                    <Icon icon="solar:calendar-linear" className="h-3.5 w-3.5" />
                    Last 30 days
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                  <div className="rounded-xl bg-[#F0F9FF] dark:bg-sky-950/40 p-3">
                    <div className="text-[11px] font-semibold text-[#526358] dark:text-gray-400">
                      Gross raised
                    </div>
                    <div className="mt-1 text-sm sm:text-base font-extrabold text-[#0369A1] dark:text-sky-300">
                      $9,250
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#ECFDF3] dark:bg-emerald-950/40 p-3">
                    <div className="text-[11px] font-semibold text-[#526358] dark:text-gray-400">
                      Net balance
                    </div>
                    <div className="mt-1 text-sm sm:text-base font-extrabold text-[#018B41] dark:text-emerald-300">
                      $8,860
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF5FF] dark:bg-purple-950/40 p-3">
                    <div className="text-[11px] font-semibold text-[#526358] dark:text-gray-400">
                      Avg. gift
                    </div>
                    <div className="mt-1 text-sm sm:text-base font-extrabold text-[#6B21A8] dark:text-purple-300">
                      $28.90
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FFFBEB] dark:bg-amber-950/40 p-3">
                    <div className="text-[11px] font-semibold text-[#526358] dark:text-gray-400">
                      Supporters
                    </div>
                    <div className="mt-1 text-sm sm:text-base font-extrabold text-[#B45309] dark:text-amber-300">
                      320
                    </div>
                  </div>
                </div>

                <div className="mt-5">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-[#2E4035] dark:text-gray-300">
                      Donation volume
                    </span>
                    <span className="font-semibold text-[#018B41] dark:text-[#34D399]">
                      +24% this week
                    </span>
                  </div>
                  {ANALYTICS_SPARKLINE_SVG}
                  <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-[#6C7D72] dark:text-gray-400">
                    <span>Week 1</span>
                    <span>Week 2</span>
                    <span>Week 3</span>
                    <span>Week 4</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Feature 2: Guided Campaign Builder */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#CFE5D7] dark:border-[#1E382B] bg-[#EAF5EE] dark:bg-[#112119] p-5 sm:p-7 lg:p-8 lg:col-span-5">
              <div>
                <div className="flex items-center gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399] shadow-xs">
                    <Icon icon="solar:pen-bold" className="h-6 w-6" />
                  </span>
                  <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0F1F17] dark:text-white">
                    Guided campaign builder
                  </h3>
                </div>
                <p className="mt-3 text-[14.5px] sm:text-[15.5px] leading-relaxed text-[#43564B] dark:text-gray-300">
                  Draft your title and story, attach high-resolution photos or
                  vertical MP4 video, and choose your category in minutes.
                </p>
              </div>

              {/* Mobile-First Stacked Builder Mockup */}
              <div className="mt-6 rounded-2xl border border-[#DCE8E0] dark:border-[#21382C] bg-white dark:bg-[#0D1712] p-4 sm:p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2EE] dark:border-[#1D3025] pb-3">
                  <span className="text-xs sm:text-sm font-extrabold text-[#0F1F17] dark:text-white">
                    Edit campaign
                  </span>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <span className="rounded-lg bg-[#E8F6EE] dark:bg-[#01A14B]/20 px-2.5 py-1 text-[#018B41] dark:text-[#34D399]">
                      Story
                    </span>
                    <span className="rounded-lg px-2 py-1 text-[#6C7D72] dark:text-gray-400">
                      Goal
                    </span>
                    <span className="rounded-lg px-2 py-1 text-[#6C7D72] dark:text-gray-400">
                      Media
                    </span>
                  </div>
                </div>

                <div className="mt-3.5 space-y-3">
                  <div>
                    <div className="text-[11px] font-semibold text-[#5E7065] dark:text-gray-400">
                      Campaign title
                    </div>
                    <div className="mt-1 rounded-xl border border-[#E2EAE4] dark:border-[#21362B] bg-[#F8FBF9] dark:bg-[#13221B] px-3 py-2 text-xs font-semibold text-[#0F1F17] dark:text-gray-100">
                      Clean Water Borehole for Rural Families
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-[#BFD4C7] dark:border-[#294637] bg-[#F8FBF9] dark:bg-[#13221B] p-3">
                      <Icon
                        icon="solar:gallery-send-bold"
                        className="h-5 w-5 shrink-0 text-[#01A14B]"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#0F1F17] dark:text-white">
                          Cover photos
                        </div>
                        <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                          JPG, PNG, WebP
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-[#BFD4C7] dark:border-[#294637] bg-[#F8FBF9] dark:bg-[#13221B] p-3">
                      <Icon
                        icon="solar:videocamera-record-bold"
                        className="h-5 w-5 shrink-0 text-[#01A14B]"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#0F1F17] dark:text-white">
                          Story video
                        </div>
                        <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                          MP4 or YouTube
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-[#E2EAE4] dark:border-[#21362B] px-3 py-2">
                      <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                        Category
                      </div>
                      <div className="mt-0.5 truncate text-xs font-bold text-[#0F1F17] dark:text-white">
                        Community Water
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E2EAE4] dark:border-[#21362B] px-3 py-2">
                      <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                        Target goal
                      </div>
                      <div className="mt-0.5 truncate text-xs font-bold text-[#018B41] dark:text-[#34D399]">
                        $12,000 USD
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Row: 3 Equal Cards (1 col mobile -> 2 col md -> 3 col lg so inner previews never cramp) */}
          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {/* Feature 3: Manage Donations */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 shadow-[0_6px_24px_rgba(15,31,23,0.03)]">
              <div>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:hand-heart-bold" className="h-5 w-5" />
                  </span>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0F1F17] dark:text-white">
                    Manage donations
                  </h3>
                </div>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-[#526358] dark:text-gray-400">
                  Follow every contribution as it arrives with clear payment
                  status, original currency, and campaign attribution.
                </p>
              </div>

              <div className="mt-6 rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F1F17] dark:text-white">
                    Recent donations
                  </span>
                  <span className="text-[11px] font-semibold text-[#018B41] dark:text-[#34D399]">
                    Live sync
                  </span>
                </div>

                <div className="space-y-2">
                  {[
                    { id: "#274", title: "Clean Water Well", amt: "$50.00" },
                    { id: "#273", title: "Medical Care Fund", amt: "$100.00" },
                    { id: "#272", title: "Scholarship Appeal", amt: "$25.00" },
                  ].map((don) => (
                    <div
                      key={don.id}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#0F1F17] dark:text-white">
                          {don.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#6C7D72] dark:text-gray-400">
                          {don.id} · Completed
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-[#E8F6EE] dark:bg-[#01A14B]/20 px-2.5 py-1 text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                        {don.amt}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Feature 4: Supporter Directory */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 shadow-[0_6px_24px_rgba(15,31,23,0.03)]">
              <div>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon
                      icon="solar:users-group-two-rounded-bold"
                      className="h-5 w-5"
                    />
                  </span>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0F1F17] dark:text-white">
                    Know your supporters
                  </h3>
                </div>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-[#526358] dark:text-gray-400">
                  See repeat donors, total contributions per supporter, and
                  anonymous gifts while respecting donor privacy.
                </p>
              </div>

              <div className="mt-6 rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F1F17] dark:text-white">
                    Top supporters
                  </span>
                  <span className="text-[11px] font-medium text-[#6C7D72] dark:text-gray-400">
                    All campaigns
                  </span>
                </div>

                <div className="space-y-2">
                  {[
                    { initials: "RA", name: "Ridwan Ahmed", gifts: "3 gifts", total: "$102.00" },
                    { initials: "SA", name: "Saeed Abdilahi", gifts: "1 gift", total: "$50.00" },
                    { initials: "AA", name: "Abdilahi Abdirisaq", gifts: "5 gifts", total: "$50.00" },
                  ].map((donor) => (
                    <div
                      key={donor.name}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E4ECE6] dark:border-[#1E3127] bg-white dark:bg-[#13221B] px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[11px] font-extrabold text-[#018B41] dark:text-[#34D399]">
                          {donor.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-[#0F1F17] dark:text-white">
                            {donor.name}
                          </div>
                          <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                            {donor.gifts}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-extrabold text-[#018B41] dark:text-[#34D399]">
                        {donor.total}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Feature 5: Wallet & Withdrawals */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] p-5 sm:p-7 shadow-[0_6px_24px_rgba(15,31,23,0.03)] md:col-span-2 lg:col-span-1">
              <div>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6EE] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:wallet-bold" className="h-5 w-5" />
                  </span>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0F1F17] dark:text-white">
                    Transparent wallet payouts
                  </h3>
                </div>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-[#526358] dark:text-gray-400">
                  View available, pending, and paid-out balances clearly and
                  withdraw directly to your verified local account.
                </p>
              </div>

              <div className="mt-6 rounded-2xl border border-[#E5EDE7] dark:border-[#22382C] bg-[#F8FBF9] dark:bg-[#0D1712] p-4">
                <div className="flex items-center justify-between gap-2 border-b border-[#E5EDE7] dark:border-[#1E3127] pb-3">
                  <div>
                    <div className="text-[11px] font-medium text-[#6C7D72] dark:text-gray-400">
                      Available to withdraw
                    </div>
                    <div className="mt-0.5 text-xl font-extrabold text-[#0F1F17] dark:text-white">
                      $1,240.00
                    </div>
                  </div>
                  <span className="rounded-xl bg-[#01A14B] px-3 py-1.5 text-xs font-extrabold text-white">
                    Withdraw
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-white dark:bg-[#13221B] border border-[#E4ECE6] dark:border-[#1E3127] p-2.5">
                    <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                      Pending settlement
                    </div>
                    <div className="mt-0.5 font-bold text-[#B45309] dark:text-amber-300">
                      $185.00
                    </div>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#13221B] border border-[#E4ECE6] dark:border-[#1E3127] p-2.5">
                    <div className="text-[11px] text-[#6C7D72] dark:text-gray-400">
                      Total withdrawn
                    </div>
                    <div className="mt-0.5 font-bold text-[#018B41] dark:text-[#34D399]">
                      $3,420.00
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================
            4. SHARED CALL TO ACTION BANNER
        ===================================================== */}
        <div className="w-full">
          <MakeADifferenceCTA />
        </div>

        {/* =====================================================
            5. FREQUENTLY ASKED QUESTIONS
        ===================================================== */}
        <section
          id="faqs"
          aria-labelledby="faq-section-heading"
          className="mx-auto w-full max-w-[920px] px-4 sm:px-6 lg:px-8 py-16 sm:py-20 lg:py-24 [content-visibility:auto] [contain-intrinsic-size:1px_800px]"
        >
          <div className="text-left sm:text-center">
            <p className="text-sm font-semibold text-[#018B41] dark:text-[#34D399]">
              Frequently asked questions
            </p>
            <h2
              id="faq-section-heading"
              className="mt-2 text-[24px] sm:text-[32px] lg:text-[38px] font-extrabold leading-[1.15] tracking-[-0.025em] text-[#0F1F17] dark:text-white"
            >
              Answers to common questions
            </h2>
            <p className="mt-3 sm:mx-auto max-w-[56ch] text-[15px] sm:text-base leading-relaxed text-[#526358] dark:text-gray-300">
              Search across all topics or browse by category to learn how
              campaigns, donations, mobile money payments, and payouts work.
            </p>
          </div>

          {/* Search Pill (16px font-size prevents iOS Safari & Chrome input zoom) */}
          <div className="mt-7 sm:mt-8">
            <div className="relative flex items-center rounded-full border border-[#D6E1D9] dark:border-[#22382C] bg-white dark:bg-[#121F18] p-1.5 shadow-[0_2px_10px_rgba(15,31,23,0.04)] focus-within:border-[#01A14B] focus-within:ring-2 focus-within:ring-[#01A14B]/20">
              <Icon
                icon="solar:magnifer-linear"
                className="pointer-events-none ml-4 h-5 w-5 shrink-0 text-[#66776C] dark:text-gray-400"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && searchQuery) {
                    setSearchQuery("");
                  }
                }}
                placeholder="Search questions (e.g. ZAAD, verification, payout, anonymous)..."
                aria-label="Search frequently asked questions"
                style={{ fontSize: "16px" }}
                className="h-11 sm:h-12 w-full bg-transparent px-3 text-base sm:text-[15px] text-[#0F1F17] dark:text-white placeholder:text-[#738379] dark:placeholder:text-gray-400 outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear search"
                  className="mr-1.5 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#66776C] hover:bg-gray-100 hover:text-[#0F1F17] dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <Icon icon="solar:close-circle-bold" className="h-5 w-5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Category Filter Pills with Mobile Left/Right Arrows & Synced Scrollbar */}
          {!isSearching ? (
            <FaqCategoryTabs
              activeTab={activeTab}
              onSelectTab={handleTabClick}
            />
          ) : (
            <div className="mt-5 flex items-center justify-between gap-2 px-1 text-xs sm:text-sm">
              <span className="font-semibold text-[#4E5E54] dark:text-gray-300">
                Showing {displayedFaqs.length}{" "}
                {displayedFaqs.length === 1 ? "match" : "matches"} across all
                categories
              </span>
              <button
                type="button"
                onClick={handleClearSearch}
                className="cursor-pointer font-bold text-[#018B41] hover:underline dark:text-[#34D399]"
              >
                Reset search
              </button>
            </div>
          )}

          {/* Accordion List (All 33 Q&As mounted in SSR DOM when not searching) */}
          <div className="mt-4 space-y-3">
            {(isSearching ? displayedFaqs.length > 0 : INDEXED_FAQS.length > 0) ? (
              (isSearching ? displayedFaqs : INDEXED_FAQS).map((faq, index) => {
                const isVisibleInTab = isSearching || faq.category === activeTab;
                const isOpen =
                  isVisibleInTab &&
                  (openFaqId === faq.id ||
                    (isSearching && displayedFaqs.length <= 2));
                const badgeNumber = isSearching
                  ? index + 1
                  : (FAQ_CATEGORY_INDEX.get(faq.id) ?? index + 1);

                return (
                  <div
                    key={faq.id}
                    hidden={!isVisibleInTab}
                    className={`${
                      isVisibleInTab ? "block" : "hidden"
                    } overflow-hidden rounded-2xl border transition-colors duration-150 ${
                      isOpen
                        ? "border-[#01A14B]/45 bg-white dark:border-[#01A14B]/50 dark:bg-[#13231B]"
                        : "border-[#E1E9E3] bg-white hover:border-[#BFD6C8] dark:border-[#1E3127] dark:bg-[#121F18] dark:hover:border-[#2C4739]"
                    }`}
                  >
                    <h3 className="m-0">
                      <button
                        type="button"
                        id={`how-faq-btn-${faq.id}`}
                        aria-expanded={isOpen}
                        aria-controls={`how-faq-panel-${faq.id}`}
                        onClick={() => handleToggleFaq(faq.id)}
                        className="flex w-full cursor-pointer items-start justify-between gap-3.5 px-4 sm:px-6 py-4 sm:py-5 text-left focus-visible:outline-none"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition-colors ${
                              isOpen
                                ? "bg-[#01A14B] text-white"
                                : "bg-[#EEF5F0] text-[#4E5E54] dark:bg-[#1B2E24] dark:text-gray-400"
                            }`}
                          >
                            {badgeNumber}
                          </span>

                          <div className="min-w-0 flex-1">
                            {isSearching ? (
                              <span className="mb-1 inline-block rounded-md bg-[#E8F6EE] dark:bg-[#01A14B]/20 px-2 py-0.5 text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                                {faq.categoryLabel}
                              </span>
                            ) : null}
                            <span
                              className={`block text-[15px] sm:text-base font-bold leading-snug ${
                                isOpen
                                  ? "text-[#018B41] dark:text-[#34D399]"
                                  : "text-[#0F1F17] dark:text-white"
                              }`}
                            >
                              <HighlightMatch
                                text={faq.q}
                                query={isSearching ? deferredQuery : ""}
                              />
                            </span>
                          </div>
                        </div>

                        <Icon
                          icon="solar:alt-arrow-down-linear"
                          className={`mt-1 h-5 w-5 shrink-0 transition-transform duration-200 ${
                            isOpen
                              ? "rotate-180 text-[#01A14B] dark:text-[#34D399]"
                              : "text-[#6C7D72] dark:text-gray-400"
                          }`}
                        />
                      </button>
                    </h3>

                    <div
                      id={`how-faq-panel-${faq.id}`}
                      role="region"
                      aria-labelledby={`how-faq-btn-${faq.id}`}
                      hidden={!isOpen}
                      className={
                        isOpen
                          ? "px-4 pb-5 pt-0 sm:px-6 sm:pl-[3.75rem]"
                          : "hidden"
                      }
                    >
                      <p className="max-w-[68ch] text-[14.5px] sm:text-[15px] leading-[1.7] text-[#46574D] dark:text-gray-300">
                        <HighlightMatch
                          text={faq.a}
                          query={isSearching ? deferredQuery : ""}
                        />
                      </p>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="rounded-2xl border border-[#E1E9E3] dark:border-[#1E3127] bg-white dark:bg-[#121F18] px-6 py-10 text-center">
                <p className="text-base font-bold text-[#0F1F17] dark:text-white">
                  No questions matched &ldquo;{deferredQuery.trim()}&rdquo;
                </p>
                <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#526358] dark:text-gray-400">
                  Try a broader keyword like{" "}
                  <strong className="font-semibold text-[#0F1F17] dark:text-gray-200">
                    ZAAD
                  </strong>
                  ,{" "}
                  <strong className="font-semibold text-[#0F1F17] dark:text-gray-200">
                    verify
                  </strong>
                  , or{" "}
                  <strong className="font-semibold text-[#0F1F17] dark:text-gray-200">
                    payout
                  </strong>
                  , or visit our Help Center.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="cursor-pointer rounded-full border border-[#D5E0D8] dark:border-[#243A2E] px-4 py-2 text-xs font-bold text-[#0F1F17] dark:text-white hover:border-[#01A14B]"
                  >
                    Clear search
                  </button>
                  <Link
                    href="/help"
                    className="rounded-full bg-[#01A14B] px-4 py-2 text-xs font-bold text-white hover:bg-[#018B41]"
                  >
                    Open Help Center
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Subtle Support Footer Bar */}
          <div className="mt-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border border-[#DCE8E0] dark:border-[#1E3328] bg-white dark:bg-[#121F18] p-5 sm:px-6">
            <div>
              <p className="text-[15px] font-extrabold text-[#0F1F17] dark:text-white">
                Still have a question before launching?
              </p>
              <p className="mt-0.5 text-sm text-[#526358] dark:text-gray-400">
                Explore our full Help Center or message our support team
                directly.
              </p>
            </div>
            <div className="flex w-full sm:w-auto flex-wrap items-center gap-2.5">
            
            <Link
              href="/help"
              className="inline-flex flex-1 sm:flex-initial min-h-[42px] items-center justify-center rounded-full border border-[#D5E0D8] dark:border-[#243A2E] px-4 py-2 text-xs sm:text-sm font-bold text-[#0F1F17] dark:text-white transition-colors hover:border-[#01A14B]"
            >
              Help Center
            </Link>
            <Link
              href="/contact"
              className="inline-flex flex-1 sm:flex-initial min-h-[42px] items-center justify-center rounded-full bg-[#032D18] dark:bg-[#01A14B] px-5 py-2 text-xs sm:text-sm font-extrabold text-white transition-colors hover:bg-[#054024] dark:hover:bg-[#018B41]"
            >
              Contact us
            </Link>
          </div>
          </div>
        </section>
      </main>
    </ThemeShell>
  );
}