"use client";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import ThemeShell from "@/components/theme/ThemeShell";
import StartCampaignButton from "@/app/components/front-pages/StartCampaignButton";

type TopicId =
  | "fundraisers"
  | "withdrawals"
  | "donors"
  | "general"
  | "payments"
  | "security";

type ViewTab = "topics" | "top" | "all";

interface RawFaqItem {
  id: string;
  topicId: TopicId;
  q: string;
  a: string;
  isTop?: boolean;
}

interface IndexedFaqItem extends RawFaqItem {
  topicTitle: string;
  qLower: string;
  aLower: string;
}

interface TopicMeta {
  id: TopicId;
  title: string;
  shortLabel: string;
  description: string;
  icon: string;
}

const SITE_URL = "https://hiilbox.com";
const HELP_URL = `${SITE_URL}/help`;
const HELP_TITLE = "Hiilbox Help Center | Fundraiser, Donor & Payout FAQs";
const HELP_DESCRIPTION =
  "Get answers in the Hiilbox Help Center on starting a verified fundraiser, KYC checks, ZAAD, EVC Plus, eDahab, Sahal, or card donations, receipts, and payouts.";

const KNOWLEDGE_BASE_URL = "https://hiilbox.tawk.help/";

const TOPICS: readonly TopicMeta[] = [
  {
    id: "fundraisers",
    title: "Starting and running a fundraiser",
    shortLabel: "Fundraisers",
    description:
      "Creating, verifying, editing, and sharing updates on your campaign.",
    icon: "solar:rocket-2-linear",
  },
  {
    id: "withdrawals",
    title: "Withdrawing funds",
    shortLabel: "Withdrawals",
    description:
      "All the steps to move funds from your HiilBox wallet to your bank or mobile money.",
    icon: "solar:banknote-2-linear",
  },
  {
    id: "donors",
    title: "Donations and receipts",
    shortLabel: "Donations",
    description:
      "Giving securely, donating anonymously, and downloading your receipt.",
    icon: "solar:hand-heart-linear",
  },
  {
    id: "general",
    title: "Your HiilBox account and basics",
    shortLabel: "General",
    description:
      "How HiilBox works, eligible causes, and managing your account.",
    icon: "solar:user-id-linear",
  },
  {
    id: "payments",
    title: "Payments, mobile money, and fees",
    shortLabel: "Payments & fees",
    description:
      "ZAAD, EVC Plus, Sahal, eDahab, cards, currencies, and refund requests.",
    icon: "solar:card-transfer-linear",
  },
  {
    id: "security",
    title: "Trust and safety",
    shortLabel: "Trust & safety",
    description:
      "Identity verification (KYC), donor protection, and reporting a fundraiser.",
    icon: "solar:shield-check-linear",
  },
];

const TOPIC_MAP = new Map<TopicId, TopicMeta>(
  TOPICS.map((topic) => [topic.id, topic])
);

const QUICK_SEARCH_CHIPS: readonly string[] = [
  "ZAAD & EVC Plus",
  "Verify identity",
  "Withdraw funds",
  "Anonymous donation",
  "Receipt",
];

const RAW_FAQS: readonly RawFaqItem[] = [
  // General
  {
    id: "gen-1",
    topicId: "general",
    q: "What is HiilBox?",
    a: "HiilBox is a verified crowdfunding and donation platform that helps individuals, families, and organizations raise funds for personal, community, and humanitarian causes. Every fundraiser is reviewed before going live so supporters can give with confidence from anywhere in the world.",
    isTop: true,
  },
  {
    id: "gen-2",
    topicId: "general",
    q: "How do I start a fundraising campaign?",
    a: "Click 'Start a fundraiser', create your account, and follow the guided setup. You will set a funding goal, write your story explaining how the funds will be used, upload photos or a video, and complete identity verification so our team can review and publish your campaign.",
    isTop: true,
  },
  {
    id: "gen-3",
    topicId: "general",
    q: "Is it free to create a campaign?",
    a: "Yes. Creating and publishing a campaign on HiilBox is free with no upfront charges. Standard payment gateway and platform processing fees apply only when a donation is received, and donors can optionally add a voluntary tip at checkout.",
    isTop: true,
  },
  {
    id: "gen-4",
    topicId: "general",
    q: "What types of campaigns can I create?",
    a: "You can raise funds for medical treatment, education and school fees, emergency relief, clean water and community infrastructure, registered non-profit projects, religious initiatives such as mosque construction, and family support—provided the campaign complies with our Terms of Service.",
  },
  {
    id: "gen-5",
    topicId: "general",
    q: "How do donors make donations?",
    a: "Supporters visit your campaign page, tap 'Donate', choose an amount in USD or SLSH, and pay using local mobile money (such as ZAAD, EVC Plus, Sahal, or eDahab) or an international debit or credit card via SifaloPay.",
  },
  {
    id: "gen-6",
    topicId: "general",
    q: "What payment methods are available?",
    a: "HiilBox accepts major international debit and credit cards (Visa and Mastercard via SifaloPay) alongside regional mobile money wallets including ZAAD, EVC Plus, Sahal, Jeeb, Kaash Plus, and eDahab.",
  },
  {
    id: "gen-7",
    topicId: "general",
    q: "How and when can I receive the funds?",
    a: "Once your identity (KYC) and payout account are verified, you can request a withdrawal from your HiilBox dashboard wallet. Approved payouts are transferred directly to your verified local bank account or mobile money wallet within a few working days.",
  },

  // Fundraisers
  {
    id: "fun-1",
    topicId: "fundraisers",
    q: "Who can create a fundraising campaign?",
    a: "Anyone aged 18 or older with a valid government-issued ID and a local bank account or mobile money wallet registered in their own verified name can start a fundraiser. Registered NGOs, schools, and community organizations can also fundraise through an authorized representative.",
    isTop: true,
  },
  {
    id: "fun-2",
    topicId: "fundraisers",
    q: "What documents do I need to verify my identity?",
    a: "You will need a clear photo of a valid national ID card or passport, a live selfie check, and basic address or location details. Depending on the cause—such as hospital care or an organization project—our review team may also ask for supporting documents like a medical estimate or registration certificate.",
    isTop: true,
  },
  {
    id: "fun-3",
    topicId: "fundraisers",
    q: "Can I edit my campaign after it has been published?",
    a: "Yes. You can post progress updates and add photos or videos from your dashboard at any time. Significant changes to the approved purpose, target goal, beneficiary, or payout account require a quick review by our team to keep donors protected.",
  },
  {
    id: "fun-4",
    topicId: "fundraisers",
    q: "How do I post an update to my donors?",
    a: "Sign in to your HiilBox dashboard, open your campaign, and select the 'Updates' tab. Write your progress note and attach photos if available—your update will appear on your public campaign page so supporters can follow your impact.",
  },
  {
    id: "fun-5",
    topicId: "fundraisers",
    q: "Are there any deadlines for my campaign?",
    a: "You can set an end date for time-sensitive needs like urgent medical treatment or emergency relief, or run an ongoing campaign. Even after a deadline passes, you can still withdraw the cleared funds raised for your approved purpose.",
  },
  {
    id: "fun-6",
    topicId: "fundraisers",
    q: "What happens if I don't reach my fundraising goal?",
    a: "If your target is not reached in full but the approved purpose can still go ahead, the net funds raised remain available to withdraw for that purpose. Every contribution helps move your cause forward.",
  },

  // Donors
  {
    id: "don-1",
    topicId: "donors",
    q: "Is my donation secure?",
    a: "Yes. All checkout traffic is encrypted, and your payment credentials (card numbers or mobile money PINs) are handled directly by licensed payment gateways. HiilBox never sees or stores your card number or mobile wallet PIN.",
    isTop: true,
  },
  {
    id: "don-2",
    topicId: "donors",
    q: "Can I make a donation anonymously?",
    a: "Yes. Toggle 'Make my donation anonymous' on the checkout page before completing payment. Your name will be hidden from the public campaign feed while your contribution is still counted toward the campaign goal.",
  },
  {
    id: "don-3",
    topicId: "donors",
    q: "Will I receive a receipt for my donation?",
    a: "Yes. Immediately after your payment is confirmed, you can download an official PDF donation receipt directly on screen, and a confirmation record is sent to the email address entered at checkout.",
  },
  {
    id: "don-4",
    topicId: "donors",
    q: "Are my donations tax-deductible?",
    a: "Donations to personal or community campaigns are voluntary gifts and are generally not tax-deductible. If you donate to a registered charity or NGO, check directly with that organization regarding local tax documentation.",
  },
  {
    id: "don-5",
    topicId: "donors",
    q: "What happens if a campaign doesn't hit its goal?",
    a: "Unless a campaign is cancelled because its purpose is no longer possible, your donation still goes toward helping the verified organizer carry out the stated cause.",
  },

  // Payments
  {
    id: "pay-1",
    topicId: "payments",
    q: "What payment methods does HiilBox accept?",
    a: "We accept Visa and Mastercard (including Apple Pay and Google Pay where supported via SifaloPay) as well as Somali mobile money wallets including ZAAD, EVC Plus, Sahal, eDahab, Jeeb, and Kaash Plus.",
    isTop: true,
  },
  {
    id: "pay-2",
    topicId: "payments",
    q: "Are there any transaction fees for donations?",
    a: "Starting a fundraiser is free. A small combined payment gateway and platform fee is deducted from each donation (3.9% total on mobile money; 6% total on cards via SifaloPay). Donors may also leave an optional tip to support HiilBox, which can be set to zero at checkout.",
  },
  {
    id: "pay-3",
    topicId: "payments",
    q: "What currencies are supported on the platform?",
    a: "Checkout and payouts support US Dollars (USD) and Somaliland Shillings (SLSH). When donating in SLSH, the live exchange rate is displayed clearly on your checkout summary and PDF receipt.",
  },
  {
    id: "pay-4",
    topicId: "payments",
    q: "Why was my payment declined?",
    a: "Declines usually happen due to insufficient wallet or card balance, an expired PIN prompt on your phone, or an international online-payment block from your card issuer. Check your balance or try again, and contact us if the issue continues.",
  },
  {
    id: "pay-5",
    topicId: "payments",
    q: "Can I get a refund if I made a mistake?",
    a: "If you made a donation by mistake, contact support@hiilbox.com within 48 hours with your receipt reference. Provided the funds have not yet been paid out, our team can review and process a refund back to the original payment method.",
  },

  // Withdrawals
  {
    id: "wit-1",
    topicId: "withdrawals",
    q: "How long does it take to receive a withdrawal?",
    a: "Once your campaign payout is requested and all verification checks are complete, payouts are typically sent within 2 to 5 working days. Mobile money transfers arrive quickly once dispatched, while bank transfers depend on your bank's clearing schedule.",
    isTop: true,
  },
  {
    id: "wit-2",
    topicId: "withdrawals",
    q: "Are there fees for withdrawing funds?",
    a: "HiilBox does not charge an extra withdrawal fee on top of standard donation processing fees. Your receiving bank or mobile money operator may apply their own standard account or transfer tariff.",
  },
  {
    id: "wit-3",
    topicId: "withdrawals",
    q: "How do I request a withdrawal?",
    a: "Sign in to your HiilBox dashboard, open the 'Wallet' section, enter the available amount you wish to withdraw, confirm your verified payout account (mobile wallet or local bank account in your name), and submit the request.",
  },
  {
    id: "wit-4",
    topicId: "withdrawals",
    q: "What accounts can receive payouts?",
    a: "Payouts are sent in USD or SLSH to a local mobile money wallet or local bank account registered in the verified organizer's (or registered organization's) exact legal name.",
  },
  {
    id: "wit-5",
    topicId: "withdrawals",
    q: "Why might a withdrawal be pending or on hold?",
    a: "A withdrawal may show as pending while recent donations finish gateway settlement, if a payout account was recently changed (which carries a 48-hour security cooling period), or if our compliance team has requested proof of how prior funds were delivered.",
  },

  // Security
  {
    id: "sec-1",
    topicId: "security",
    q: "How does HiilBox keep my personal information secure?",
    a: "We encrypt all traffic in transit, store passwords in encrypted form, restrict identity documents to trained compliance staff with logged access, and never sell your personal data to third parties.",
  },
  {
    id: "sec-2",
    topicId: "security",
    q: "How do you verify the legitimacy of a campaign?",
    a: "Every organizer completes manual identity verification (government ID and live selfie review) alongside supporting evidence checks—such as hospital estimates or NGO registration certificates—before campaigns and payouts are approved.",
    isTop: true,
  },
  {
    id: "sec-3",
    topicId: "security",
    q: "Are my payment details safe when donating?",
    a: "Yes. Card payments are processed on SifaloPay's secure checkout and mobile money payments are authorized via USSD/PIN on your own phone. HiilBox never receives your PIN, full card number, or CVV.",
  },
  {
    id: "sec-4",
    topicId: "security",
    q: "What happens if I suspect a campaign is fraudulent?",
    a: "Contact us right away at support@hiilbox.com or use the report option on the campaign page. You can report anonymously. Our Trust & Safety team investigates every report and freezes payouts while reviewing evidence.",
  },
  {
    id: "sec-5",
    topicId: "security",
    q: "How does the HiilBox Guarantee protect donors?",
    a: "If our investigation finds that a fundraiser was fraudulent or funds were misused rather than delivered to the stated beneficiary, eligible donors are protected under the HiilBox Guarantee as detailed in Section 7.5 of our Terms of Service.",
  },
];

// Hoist indexed FAQs & per-topic lookup maps once at module load (vercel-react-best-practices)
const INDEXED_FAQS: readonly IndexedFaqItem[] = RAW_FAQS.map((item) => ({
  ...item,
  topicTitle: TOPIC_MAP.get(item.topicId)?.title ?? "General",
  qLower: item.q.toLowerCase(),
  aLower: item.a.toLowerCase(),
}));

const FAQ_BY_ID = new Map<string, IndexedFaqItem>(
  INDEXED_FAQS.map((item) => [item.id, item])
);

const TOP_FAQS: readonly IndexedFaqItem[] = INDEXED_FAQS.filter(
  (item) => item.isTop
);

const FAQS_BY_TOPIC = new Map<TopicId, IndexedFaqItem[]>();
for (const topic of TOPICS) {
  FAQS_BY_TOPIC.set(
    topic.id,
    INDEXED_FAQS.filter((item) => item.topicId === topic.id)
  );
}

// Hoist & pre-serialize JSON-LD once at module load so search keystrokes never re-serialize schema
const HELP_CENTER_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${HELP_URL}#webpage`,
      url: HELP_URL,
      name: HELP_TITLE,
      description: HELP_DESCRIPTION,
      inLanguage: "en-US",
      isPartOf: {
        "@id": `${SITE_URL}/#website`,
      },
      about: {
        "@id": `${SITE_URL}/#organization`,
      },
      breadcrumb: {
        "@id": `${HELP_URL}#breadcrumb`,
      },
      mainEntity: {
        "@id": `${HELP_URL}#faq`,
      },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${HELP_URL}#breadcrumb`,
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
          name: "Help Center",
          item: HELP_URL,
        },
      ],
    },
    {
      "@type": "FAQPage",
      "@id": `${HELP_URL}#faq`,
      url: HELP_URL,
      isPartOf: {
        "@id": `${HELP_URL}#webpage`,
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

const HELP_CENTER_JSON_LD_HTML = JSON.stringify(HELP_CENTER_JSON_LD).replace(
  /</g,
  "\\u003c"
);

// Hoist static decorative SVGs outside component to avoid re-creation on render
const SUPPORT_BANNER_DECOR = (
  <svg
    aria-hidden="true"
    viewBox="0 0 480 260"
    fill="none"
    className="pointer-events-none absolute right-0 bottom-0 h-full w-auto max-w-[65%] opacity-90 dark:opacity-30"
  >
    <circle cx="380" cy="40" r="115" fill="#7AD9A0" fillOpacity="0.45" />
    <circle cx="445" cy="210" r="130" fill="#01A14B" fillOpacity="0.28" />
    <circle cx="265" cy="255" r="95" fill="#4CC37D" fillOpacity="0.35" />
  </svg>
);

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({
  text,
  query,
}: {
  text: string;
  query: string;
}) {
  const trimmed = query.trim();
  if (trimmed.length < 2) return <>{text}</>;

  const parts = text.split(new RegExp(`(${escapeRegExp(trimmed)})`, "gi"));
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <mark
            key={idx}
            className="rounded-xs bg-[#FDE08D]/75 px-0.5 text-inherit dark:bg-[#FDE08D]/30 dark:text-emerald-200"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export default function HelpCenterPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);

  const [activeView, setActiveView] = useState<ViewTab>("topics");
  const [selectedTopicId, setSelectedTopicId] = useState<TopicId | null>(null);
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    "gen-1": true,
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resultsAnchorRef = useRef<HTMLDivElement | null>(null);

  // Support URL hash deep-links (e.g. /help#payments or /help#wit-1) on client mount
  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, "").trim();
    if (!rawHash) return;

    if (TOPIC_MAP.has(rawHash as TopicId)) {
      const topicId = rawHash as TopicId;
      setSelectedTopicId(topicId);
      setActiveView("topics");
      const firstFaq = FAQS_BY_TOPIC.get(topicId)?.[0];
      if (firstFaq) {
        setOpenFaqIds((prev) => ({ ...prev, [firstFaq.id]: true }));
      }
      return;
    }

    const matchedFaq = FAQ_BY_ID.get(rawHash);
    if (matchedFaq) {
      setSelectedTopicId(matchedFaq.topicId);
      setActiveView("topics");
      setOpenFaqIds((prev) => ({ ...prev, [matchedFaq.id]: true }));
    }
  }, []);

  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const isSearchStale = searchQuery !== deferredQuery;

  // Compute filtered FAQs during render via useMemo + deferredQuery
  const searchResults = useMemo<readonly IndexedFaqItem[]>(() => {
    if (!normalizedQuery) return [];
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return INDEXED_FAQS.filter((item) =>
      tokens.every(
        (tok) => item.qLower.includes(tok) || item.aLower.includes(tok)
      )
    );
  }, [normalizedQuery]);

  const searchMatchedIds = useMemo(
    () => new Set(searchResults.map((item) => item.id)),
    [searchResults]
  );

  const selectedTopic = selectedTopicId
    ? (TOPIC_MAP.get(selectedTopicId) ?? null)
    : null;

  const showTopicCardsGrid =
    !isSearching && activeView === "topics" && selectedTopicId === null;

  const activeFaqList: readonly IndexedFaqItem[] = isSearching
    ? searchResults
    : selectedTopicId
      ? (FAQS_BY_TOPIC.get(selectedTopicId) ?? [])
      : activeView === "top"
        ? TOP_FAQS
        : INDEXED_FAQS;

  const isFaqVisibleInReader = useCallback(
    (faq: IndexedFaqItem): boolean => {
      if (isSearching) return searchMatchedIds.has(faq.id);
      if (selectedTopicId !== null) return faq.topicId === selectedTopicId;
      if (activeView === "top") return Boolean(faq.isTop);
      // For "all" view AND initial SSR mount (while outer reader is hidden behind topic cards),
      // keep all 33 Q&As mounted in structured order.
      return true;
    },
    [isSearching, searchMatchedIds, selectedTopicId, activeView]
  );

  const firstVisibleFaqId = useMemo(() => {
    const first = INDEXED_FAQS.find((faq) => isFaqVisibleInReader(faq));
    return first?.id ?? null;
  }, [isFaqVisibleInReader]);

  const toggleFaq = useCallback((id: string) => {
    setOpenFaqIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }, []);

  const handleSelectTopic = useCallback((topicId: TopicId) => {
    setSelectedTopicId(topicId);
    setActiveView("topics");
    const firstFaq = FAQS_BY_TOPIC.get(topicId)?.[0];
    if (firstFaq) {
      setOpenFaqIds((prev) => ({ ...prev, [firstFaq.id]: true }));
    }
  }, []);

  const handleSwitchTab = useCallback((tab: ViewTab) => {
    setActiveView(tab);
    setSelectedTopicId(null);
    if (tab === "top" && TOP_FAQS[0]) {
      setOpenFaqIds((prev) => ({ ...prev, [TOP_FAQS[0].id]: true }));
    }
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery("");
    searchInputRef.current?.focus();
  }, []);

  const handleQuickChip = useCallback((chipText: string) => {
    const mapped =
      chipText === "ZAAD & EVC Plus"
        ? "ZAAD"
        : chipText === "Verify identity"
          ? "verify"
          : chipText === "Withdraw funds"
            ? "withdraw"
            : chipText === "Anonymous donation"
              ? "anonymous"
              : "receipt";
    setSearchQuery(mapped);
  }, []);

  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F7F9F7] dark:bg-[#0B1410] text-[#0F1F17] dark:text-white transition-colors duration-200">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: HELP_CENTER_JSON_LD_HTML,
          }}
        />

        <div className="mx-auto w-full max-w-[1060px] px-4 sm:px-6 pt-12 sm:pt-16 pb-20 sm:pb-24">
          {/* =====================================================
              1. HERO & FAQ SEARCH
          ===================================================== */}
          <section aria-labelledby="help-hero-heading" className="text-center">
            <h1
              id="help-hero-heading"
              className="text-[34px] sm:text-[44px] lg:text-[48px] font-extrabold tracking-[-0.03em] leading-[1.12] text-[#0F1F17] dark:text-white"
            >
              <span className="mb-2 block text-sm font-semibold tracking-normal text-[#018B41] dark:text-[#34D399]">
                HiilBox Help Center
              </span>
              How can we help?
            </h1>

            <p className="mx-auto mt-3.5 max-w-[60ch] text-[15px] sm:text-base leading-relaxed text-[#4E5E54] dark:text-gray-300">
              Find answers on starting a verified fundraiser, completing KYC
              checks, donating via ZAAD, EVC Plus, Sahal, eDahab, or bank cards,
              downloading receipts, and withdrawing payouts across Somalia,
              Somaliland, the Horn of Africa, and worldwide.
            </p>

            {/* Centered Search Pill (16px font-size prevents iPhone Safari/Chrome auto-zoom) */}
            <div className="mx-auto mt-6 sm:mt-7 max-w-[580px]">
              <div className="group relative flex items-center rounded-full border border-[#DCE4DF] dark:border-[#22352B] bg-white dark:bg-[#121E18] shadow-[0_2px_10px_rgba(15,31,23,0.04)] transition-all focus-within:border-[#01A14B] focus-within:ring-2 focus-within:ring-[#01A14B]/20">
                <Icon
                  icon="solar:magnifer-linear"
                  className="pointer-events-none ml-5 h-5 w-5 shrink-0 text-[#5C6B62] group-focus-within:text-[#01A14B] dark:text-gray-400"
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
                  placeholder="Search the HiilBox Help Center"
                  aria-label="Search frequently asked questions"
                  style={{ fontSize: "16px" }}
                  className="h-12 sm:h-[52px] w-full bg-transparent pl-3.5 pr-11 text-[#0F1F17] dark:text-white placeholder:text-[#6D7B73] dark:placeholder:text-gray-400 outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {searchQuery.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    className="mr-3 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <Icon icon="solar:close-circle-bold" className="h-5 w-5" />
                  </button>
                ) : null}
              </div>

              {/* Helpful 1-tap FAQ search chips */}
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                <span className="text-xs font-medium text-[#66756C] dark:text-gray-400 mr-0.5">
                  Popular:
                </span>
                {QUICK_SEARCH_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleQuickChip(chip)}
                    className="cursor-pointer rounded-full border border-[#DCE4DF] dark:border-[#22352B] bg-white/80 dark:bg-[#121E18] px-3 py-1 text-xs font-semibold text-[#2E4035] dark:text-gray-300 transition-colors hover:border-[#01A14B] hover:text-[#018B41] dark:hover:border-[#01A14B] dark:hover:text-[#34D399]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Warm Amber Callout Strip: Find a Fundraiser */}
            <div className="mt-8 sm:mt-9 rounded-2xl bg-[#FDE08D] px-5 py-3.5 text-center text-[14px] sm:text-[14.5px] font-medium text-[#172B1F]">
              <span>Trying to find a fundraiser? </span>
              <Link
                href="/campaigns"
                className="font-bold text-[#0F2418] underline decoration-[#0F2418]/50 underline-offset-4 transition-colors hover:decoration-[#0F2418]"
              >
                Browse HiilBox&apos;s verified campaigns.
              </Link>
            </div>
          </section>

          {/* =====================================================
              2. TOPICS & FAQ ARTICLES HUB
          ===================================================== */}
          <section
            ref={resultsAnchorRef}
            aria-labelledby="help-hub-heading"
            className="mt-8 sm:mt-10"
          >
            <h2 id="help-hub-heading" className="sr-only">
              Help topics and frequently asked questions
            </h2>

            {/* Segmented Mode Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="FAQ view options"
                className="flex flex-wrap items-center gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  id="help-tab-topics"
                  aria-selected={!isSearching && activeView === "topics"}
                  onClick={() => {
                    setSearchQuery("");
                    handleSwitchTab("topics");
                  }}
                  className={`cursor-pointer rounded-full px-4 py-2 text-sm font-bold transition-colors ${
                    !isSearching && activeView === "topics"
                      ? "bg-[#14261C] text-white dark:bg-white dark:text-[#0F1F17]"
                      : "text-[#3B4D42] hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/10"
                  }`}
                >
                  All topics
                </button>

                <button
                  type="button"
                  role="tab"
                  id="help-tab-top"
                  aria-selected={!isSearching && activeView === "top"}
                  onClick={() => {
                    setSearchQuery("");
                    handleSwitchTab("top");
                  }}
                  className={`cursor-pointer rounded-full px-4 py-2 text-sm font-bold transition-colors ${
                    !isSearching && activeView === "top"
                      ? "bg-[#14261C] text-white dark:bg-white dark:text-[#0F1F17]"
                      : "text-[#3B4D42] hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/10"
                  }`}
                >
                  Top articles
                </button>

                <button
                  type="button"
                  role="tab"
                  id="help-tab-all"
                  aria-selected={!isSearching && activeView === "all"}
                  onClick={() => {
                    setSearchQuery("");
                    handleSwitchTab("all");
                  }}
                  className={`cursor-pointer rounded-full px-4 py-2 text-sm font-bold transition-colors ${
                    !isSearching && activeView === "all"
                      ? "bg-[#14261C] text-white dark:bg-white dark:text-[#0F1F17]"
                      : "text-[#3B4D42] hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/10"
                  }`}
                >
                  All FAQs ({INDEXED_FAQS.length})
                </button>
              </div>

              {selectedTopic !== null && !isSearching ? (
                <button
                  type="button"
                  onClick={() => setSelectedTopicId(null)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DCE4DF] dark:border-[#22352B] bg-white dark:bg-[#121E18] px-3.5 py-1.5 text-xs font-bold text-[#14261C] dark:text-gray-200 transition-colors hover:border-[#01A14B] hover:text-[#018B41]"
                >
                  <Icon icon="solar:arrow-left-linear" className="h-3.5 w-3.5" />
                  Back to 6 topics
                </button>
              ) : null}
            </div>

            {/* VIEW A: 3x2 Topic Cards Grid */}
            <div
              hidden={!showTopicCardsGrid}
              className={
                showTopicCardsGrid
                  ? "mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
                  : "hidden"
              }
            >
              {TOPICS.map((topic) => {
                const count = FAQS_BY_TOPIC.get(topic.id)?.length ?? 0;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => handleSelectTopic(topic.id)}
                    className="group flex cursor-pointer items-start gap-4 rounded-2xl border border-[#E1E8E3] dark:border-[#1E3026] bg-white dark:bg-[#121E18] p-5 sm:p-6 text-left transition-all duration-150 hover:border-[#01A14B] hover:shadow-[0_10px_28px_rgba(1,161,75,0.07)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#01A14B]"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF6F1] dark:bg-[#01A14B]/15 text-[#0F3D24] dark:text-[#34D399] transition-colors group-hover:bg-[#01A14B] group-hover:text-white">
                      <Icon icon={topic.icon} className="h-5 w-5" />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[15.5px] font-bold leading-snug text-[#0F1F17] dark:text-white group-hover:text-[#018B41] dark:group-hover:text-[#34D399]">
                          {topic.title}
                        </span>
                      </span>

                      <span className="mt-1.5 block text-[13.5px] leading-relaxed text-[#5F6F65] dark:text-gray-400">
                        {topic.description}
                      </span>

                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#018B41] dark:text-[#34D399]">
                        <span>{count} FAQs</span>
                        <Icon
                          icon="solar:alt-arrow-right-linear"
                          className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                        />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* VIEW B: Interactive FAQ Reader (Always mounted in SSR DOM so all 33 Q&As are crawlable) */}
            <div
              hidden={showTopicCardsGrid}
              style={{ opacity: isSearchStale ? 0.72 : 1 }}
              className={
                showTopicCardsGrid
                  ? "hidden"
                  : "mt-5 transition-opacity duration-150"
              }
            >
              {/* Horizontal Topic Switcher Pills when browsing inside a specific topic */}
              {selectedTopic !== null && !isSearching ? (
                <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {TOPICS.map((topic) => {
                    const active = topic.id === selectedTopicId;
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => handleSelectTopic(topic.id)}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          active
                            ? "bg-[#01A14B] text-white"
                            : "border border-[#DCE4DF] dark:border-[#22352B] bg-white dark:bg-[#121E18] text-[#3B4D42] dark:text-gray-300 hover:border-[#01A14B]"
                        }`}
                      >
                        <Icon icon={topic.icon} className="h-3.5 w-3.5" />
                        <span>{topic.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Reader Context Heading */}
              <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2 px-1">
                <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#0F1F17] dark:text-white">
                  {isSearching
                    ? `Search results for “${deferredQuery.trim()}”`
                    : selectedTopic
                      ? selectedTopic.title
                      : activeView === "top"
                        ? "Most frequently asked questions"
                        : "All frequently asked questions"}
                </h2>
                <span className="text-xs font-semibold text-[#66756C] dark:text-gray-400">
                  {activeFaqList.length}{" "}
                  {activeFaqList.length === 1 ? "article" : "articles"}
                </span>
              </div>

              {/* FAQ Accordion List (All 33 Q&As mounted in SSR DOM) */}
              <div
                hidden={isSearching && activeFaqList.length === 0}
                className={
                  isSearching && activeFaqList.length === 0
                    ? "hidden"
                    : "overflow-hidden rounded-2xl border border-[#E1E8E3] dark:border-[#1E3026] bg-white dark:bg-[#121E18]"
                }
              >
                {INDEXED_FAQS.map((faq) => {
                  const isItemVisible = isFaqVisibleInReader(faq);
                  const isOpen =
                    isItemVisible &&
                    (Boolean(openFaqIds[faq.id]) ||
                      (isSearching && activeFaqList.length <= 2));
                  const showTopicBadge =
                    isSearching ||
                    activeView === "top" ||
                    activeView === "all";
                  const needsTopDivider =
                    isItemVisible && faq.id !== firstVisibleFaqId;

                  return (
                    <div
                      key={faq.id}
                      hidden={!isItemVisible}
                      className={
                        isItemVisible
                          ? `transition-colors ${
                              needsTopDivider
                                ? "border-t border-[#E6ECE8] dark:border-[#1E3026]"
                                : ""
                            }`
                          : "hidden"
                      }
                    >
                      <h3 className="m-0">
                        <button
                          type="button"
                          id={`faq-trigger-${faq.id}`}
                          aria-expanded={isOpen}
                          aria-controls={`faq-panel-${faq.id}`}
                          onClick={() => toggleFaq(faq.id)}
                          className="flex w-full cursor-pointer items-start justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 text-left transition-colors hover:bg-[#F7FAF8] dark:hover:bg-white/[0.02] focus-visible:outline-none focus-visible:bg-[#F2F8F4]"
                        >
                          <div className="min-w-0 flex-1">
                            {showTopicBadge ? (
                              <span className="mb-1.5 inline-block rounded-md bg-[#EEF6F1] dark:bg-[#01A14B]/15 px-2 py-0.5 text-[11px] font-bold text-[#018B41] dark:text-[#34D399]">
                                {TOPIC_MAP.get(faq.topicId)?.shortLabel ??
                                  "FAQ"}
                              </span>
                            ) : null}
                            <span className="block text-[15.5px] sm:text-base font-bold leading-snug text-[#0F1F17] dark:text-white">
                              <HighlightedText
                                text={faq.q}
                                query={isSearching ? deferredQuery : ""}
                              />
                            </span>
                          </div>

                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
                              isOpen
                                ? "border-[#01A14B] bg-[#01A14B] text-white"
                                : "border-[#DCE4DF] dark:border-[#253A2F] text-[#5C6B62] dark:text-gray-400"
                            }`}
                          >
                            <Icon
                              icon="solar:alt-arrow-down-linear"
                              className={`h-4 w-4 transition-transform duration-200 ${
                                isOpen ? "rotate-180" : ""
                              }`}
                            />
                          </span>
                        </button>
                      </h3>

                      <div
                        id={`faq-panel-${faq.id}`}
                        role="region"
                        aria-labelledby={`faq-trigger-${faq.id}`}
                        hidden={!isOpen}
                        className={
                          isOpen
                            ? "bg-[#FAFDFB] dark:bg-[#0E1813] px-5 sm:px-6 pb-5 pt-1"
                            : "hidden"
                        }
                      >
                        <p className="max-w-[70ch] text-[14.5px] sm:text-[15px] leading-[1.7] text-[#415248] dark:text-gray-300">
                          <HighlightedText
                            text={faq.a}
                            query={isSearching ? deferredQuery : ""}
                          />
                        </p>

                        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[#E6ECE8] dark:border-[#1E3026] pt-3 text-xs font-semibold text-[#66756C] dark:text-gray-400">
                          <span>Need more detail?</span>
                          <a
                            href={KNOWLEDGE_BASE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-[#018B41] hover:underline dark:text-[#34D399]"
                          >
                            Browse Knowledge Base
                            <Icon
                              icon="solar:arrow-right-up-linear"
                              className="h-3.5 w-3.5"
                            />
                          </a>
                          <Link
                            href="/contact"
                            className="font-bold text-[#0F1F17] underline decoration-gray-300 underline-offset-4 hover:text-[#018B41] dark:text-gray-200 dark:hover:text-[#34D399]"
                          >
                            Ask support
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Actionable Empty State when Search Matches 0 FAQs */}
              {isSearching && activeFaqList.length === 0 ? (
                <div className="rounded-2xl border border-[#E1E8E3] dark:border-[#1E3026] bg-white dark:bg-[#121E18] px-6 py-12 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EEF6F1] dark:bg-[#01A14B]/15 text-[#018B41] dark:text-[#34D399]">
                    <Icon icon="solar:magnifer-linear" className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#0F1F17] dark:text-white">
                    No FAQ matched &ldquo;{deferredQuery.trim()}&rdquo;
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5F6F65] dark:text-gray-400">
                    Try searching with a simpler keyword like{" "}
                    <strong className="font-semibold text-[#0F1F17] dark:text-gray-200">
                      payout
                    </strong>
                    ,{" "}
                    <strong className="font-semibold text-[#0F1F17] dark:text-gray-200">
                      ZAAD
                    </strong>
                    , or{" "}
                    <strong className="font-semibold text-[#0F1F17] dark:text-gray-200">
                      receipt
                    </strong>
                    , or reach out to our team directly.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      className="cursor-pointer rounded-full border border-[#DCE4DF] dark:border-[#253A2F] px-4 py-2 text-xs font-bold text-[#0F1F17] dark:text-white transition-colors hover:border-[#01A14B]"
                    >
                      Clear search
                    </button>
                    <Link
                      href="/contact"
                      className="rounded-full bg-[#022A15] dark:bg-[#01A14B] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#043F21]"
                    >
                      Contact support
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          {/* =====================================================
              3. ASYMMETRIC BENTO CTA GRID
          ===================================================== */}
          <section
            aria-label="Fundraising guides and personalized assistance"
            className="mt-12 sm:mt-14 grid grid-cols-1 gap-5 lg:grid-cols-12"
          >
            {/* LEFT TALL CARD: Reach your goal -> https://hiilbox.tawk.help/ (new tab) */}
            <div className="relative flex flex-col justify-between overflow-hidden rounded-[24px] bg-[#03321B] text-white lg:col-span-6 lg:row-span-2">
              <div className="relative z-10 p-7 sm:p-9 pb-4">
                <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-white">
                  Reach your goal
                </h2>
                <p className="mt-2.5 max-w-[44ch] text-[14.5px] sm:text-[15px] leading-relaxed text-emerald-100/85">
                  Read step-by-step guides and practical tips in our Knowledge
                  Base on writing a compelling story, passing verification, and
                  sharing your fundraiser effectively.
                </p>

                <div className="mt-6">
                  <a
                    href={KNOWLEDGE_BASE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-[#B9F3CE] px-5 py-2.5 text-sm font-extrabold text-[#052E16] transition-colors hover:bg-[#A2ECC0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9F3CE]"
                  >
                    <span>Explore fundraising guides</span>
                    <Icon
                      icon="solar:arrow-right-up-linear"
                      className="h-4 w-4"
                    />
                  </a>
                </div>
              </div>

              {/* Editorial Story & Sharing Collage */}
              <div className="relative mt-6 px-6 sm:px-8 pt-4 pb-0">
                <div className="grid grid-cols-12 items-end gap-3.5">
                  {/* Card 1: Telling your story */}
                  <a
                    href={KNOWLEDGE_BASE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="col-span-7 rounded-t-2xl bg-[#CBEFD8] p-4 sm:p-5 text-[#062E17] shadow-lg transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#062E17]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#062E17]">
                      <Icon icon="solar:pen-new-square-linear" className="h-3 w-3" />
                      Guide
                    </span>
                    <p className="mt-2.5 text-base sm:text-lg font-extrabold leading-tight tracking-tight">
                      Telling
                      <br />
                      your story
                    </p>
                    <div className="mt-3 space-y-1.5">
                      <div className="h-1.5 w-4/5 rounded-full bg-[#062E17]/20" />
                      <div className="h-1.5 w-3/5 rounded-full bg-[#062E17]/15" />
                    </div>
                  </a>

                  {/* Card 2: Sharing your fundraiser */}
                  <a
                    href={KNOWLEDGE_BASE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="col-span-5 rounded-t-2xl border border-white/15 border-b-0 bg-[#0A4A2A] p-4 sm:p-5 text-white shadow-lg transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#B9F3CE]/20 text-[#B9F3CE]">
                      <Icon icon="solar:share-circle-linear" className="h-4 w-4" />
                    </span>
                    <p className="mt-3 text-sm sm:text-[15px] font-extrabold leading-snug">
                      Sharing your fundraiser
                    </p>
                    <p className="mt-1.5 text-[11px] leading-snug text-emerald-100/75">
                      WhatsApp, family networks &amp; updates
                    </p>
                  </a>
                </div>
              </div>
            </div>

            {/* TOP-RIGHT CARD: Start a fundraiser + How HiilBox works internal link */}
            <div className="flex flex-col justify-between rounded-[24px] bg-[#FDE08D] p-7 sm:p-9 text-[#172B1F] lg:col-span-6">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#14261C]">
                  Ready to start your fundraiser?
                </h2>
                <p className="mt-2.5 max-w-[46ch] text-[14.5px] sm:text-[15px] leading-relaxed text-[#2A3F32]">
                  Start your fundraising journey today. Follow six clear steps
                  to verify your profile and begin accepting local mobile money
                  and international card donations.
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <StartCampaignButton
                  label="Start a fundraiser"
                  leadingIcon={null}
                  trailingIcon={null}
                  className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#1C2820] px-5 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-[#0F1712] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1C2820] disabled:cursor-not-allowed disabled:opacity-70"
                />
                <Link
                  href="/how-it-works"
                  className="inline-flex items-center justify-center rounded-full border border-[#14261C]/25 px-4 py-2.5 text-sm font-bold text-[#14261C] transition-colors hover:border-[#14261C] hover:bg-[#14261C]/5"
                >
                  How HiilBox works
                </Link>
              </div>
            </div>

            {/* BOTTOM-RIGHT CARD: Donor Giving Advice -> /contact */}
            <div className="flex flex-col justify-between rounded-[24px] border border-[#E1E8E3] dark:border-[#1E3026] bg-[#EFF3F0] dark:bg-[#13211A] p-7 sm:p-9 lg:col-span-6">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0F1F17] dark:text-white">
                  Not sure which cause to support?
                </h2>
                <p className="mt-2.5 max-w-[46ch] text-[14.5px] sm:text-[15px] leading-relaxed text-[#4E5E54] dark:text-gray-300">
                  Tell our team what kind of impact matters most to you—medical
                  care, clean water, education, or emergency relief—and we will
                  gladly help match you with a verified fundraiser in need.
                </p>
              </div>

              <div className="mt-6">
                <Link
                  href="/contact"
                  className="inline-flex items-center justify-center rounded-full bg-[#1C2820] dark:bg-white px-5 py-2.5 text-sm font-extrabold text-white dark:text-[#0F1F17] transition-colors hover:bg-[#0F1712] dark:hover:bg-gray-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#01A14B]"
                >
                  Get giving advice
                </Link>
              </div>
            </div>
          </section>

          {/* =====================================================
              4. BOTTOM SUPPORT BANNER -> /contact
          ===================================================== */}
          <section
            aria-labelledby="help-contact-heading"
            className="relative mt-6 overflow-hidden rounded-[24px] border border-[#BEE8CE] dark:border-[#1D4B32] bg-[#D6F3E1] dark:bg-[#0F2A1C] p-7 sm:p-10 lg:px-12 lg:py-11"
          >
            {SUPPORT_BANNER_DECOR}

            <div className="relative z-10 grid grid-cols-1 items-center gap-8 md:grid-cols-12">
              <div className="md:col-span-7">
                <h2
                  id="help-contact-heading"
                  className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#072615] dark:text-white"
                >
                  We&apos;re here to help
                </h2>
                <p className="mt-2.5 max-w-[46ch] text-[14.5px] sm:text-[15px] leading-relaxed text-[#1F4430] dark:text-emerald-100/85">
                  Have a question about verifying your campaign, checking a
                  donation receipt, or setting up withdrawals? Reach out to our
                  support team for direct, personal assistance.
                </p>

                <div className="mt-6">
                  <Link
                    href="/contact"
                    className="inline-flex items-center justify-center rounded-full bg-[#06371D] dark:bg-[#01A14B] px-6 py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#042613] dark:hover:bg-[#018B41] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#06371D]"
                  >
                    Contact us
                  </Link>
                </div>
              </div>

              {/* Tilted Support Card Preview */}
              <div className="flex justify-center md:col-span-5 md:justify-end">
                <Link
                  href="/contact"
                  aria-label="Send a message to HiilBox Support"
                  className="group w-full max-w-[250px] -rotate-2 rounded-2xl border border-black/5 bg-white dark:bg-[#13221A] p-5 shadow-[0_18px_38px_rgba(6,55,29,0.14)] transition-transform duration-200 hover:rotate-0"
                >
                  <div className="flex flex-col items-center text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D6F3E1] dark:bg-[#01A14B]/20 text-[#018B41] dark:text-[#34D399]">
                      <Icon
                        icon="solar:chat-round-dots-bold"
                        className="h-5 w-5"
                      />
                    </span>
                    <span className="mt-2 text-xs font-extrabold text-[#0F1F17] dark:text-white">
                      HiilBox Support
                    </span>
                  </div>

                  <div className="mt-3.5 rounded-xl bg-[#F4F8F5] dark:bg-[#0B1510] p-3 text-left text-[11.5px] leading-relaxed text-[#2D4035] dark:text-gray-300">
                    Salaam! Need help with a fundraiser, donation, or payout?
                    Tell us how we can assist you today.
                  </div>

                  <div className="mt-3 flex items-center justify-between rounded-full border border-[#DCE4DF] dark:border-[#243B2F] px-3.5 py-1.5 text-[11px] font-medium text-[#7A8A80] dark:text-gray-400 group-hover:border-[#01A14B]">
                    <span>Send a message...</span>
                    <Icon
                      icon="solar:plain-linear"
                      className="h-3.5 w-3.5 text-[#01A14B]"
                    />
                  </div>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>
    </ThemeShell>
  );
}