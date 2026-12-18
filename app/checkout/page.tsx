"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";

import { useRouter, useSearchParams } from "next/navigation";

import {
  getCheckoutCurrencies,
  getCheckoutGateways,
  processCheckout,
  type CheckoutCurrency,
  type CheckoutGateway,
} from "@/lib/donations";
import ThemeShell from "@/components/theme/ThemeShell";
import DonationReceiptDialog, {
  type DonationReceipt,
} from "@/components/DonationReceiptDialog";

import { Icon } from "@iconify/react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  Field,
  Input,
  Label,
  Dialog,
  DialogPanel,
  DialogTitle,
} from "@headlessui/react";

const SHOW_PREMIER_BANK = false;
const SHOW_OFFLINE_PAYMENT = false;

interface CampaignData {
  id: number;
  title: string;
  imageUrl: string;
  goal: number;
  raised_amount: number;
  suggestedAmounts: number[];
  recommendedAmount: number | null;
}

// Read fundraiser-configured suggestions from the campaign API, not fixed checkout values.
function parseSuggestedAmounts(value: unknown): number[] {
  let input: unknown = value;
  if (typeof input === "string") {
    const text = input;
    try {
      input = JSON.parse(text) as unknown;
    } catch {
      input = text.split(/[,;|]/);
    }
  }
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const obj = input as Record<string, unknown>;
    input = obj.amounts ?? obj.values ?? obj.options ?? Object.values(obj);
  }
  const items: unknown[] = Array.isArray(input)
    ? (input as unknown[])
    : input == null
      ? []
      : [input];
  const amounts: number[] = items
    .map((item: unknown): number => {
      const raw: unknown =
        item && typeof item === "object"
          ? (item as Record<string, unknown>).amount ??
          (item as Record<string, unknown>).value
          : item;
      const n = Number(
        typeof raw === "string" ? raw.replace(/[^\d.]/g, "") : raw
      );
      return Number.isFinite(n) && n > 0 ? n : NaN;
    })
    .filter((n: number): boolean => Number.isFinite(n));
  return [...new Set<number>(amounts)];
}

function PaymentProcessingDialog({
  open,
  isCard,
}: {
  open: boolean;
  isCard: boolean;
  walletNumber?: string;
}) {
  return (
    <Dialog open={open} onClose={() => { }} className="relative z-[9999]">
      {/* Dimmed backdrop so checkout elements refract through the frosted glass card */}
      <div
        className="fixed inset-0 bg-black/45 transition-opacity"
        aria-hidden="true"
      />

      {/* Popup container */}
      <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-4">
        <DialogPanel className="relative w-full max-w-[345px] overflow-hidden rounded-[28px] border border-white/65 dark:border-white/15 bg-white/75 dark:bg-[#111916]/75 px-7 py-10 text-center shadow-[0_24px_60px_rgba(0,0,0,0.28)] ring-1 ring-black/5 dark:ring-white/10 backdrop-blur-2xl backdrop-saturate-150 transition-all">
          {/* Subtle top specular glass sheen */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-white/45 to-transparent dark:from-white/10"
            aria-hidden="true"
          />

          {isCard ? (
            <>
              <div className="relative mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#12B886] shadow-[0_10px_24px_rgba(18,184,134,0.35)]">
                <Icon icon="solar:card-linear" className="h-8 w-8 text-white" />
              </div>

              <DialogTitle className="text-[22px] font-extrabold tracking-tight text-gray-900 dark:text-white">
                Redirecting to secure payment
              </DialogTitle>

              <p className="mt-3 text-sm leading-relaxed text-gray-700 dark:text-gray-200">
                You are being redirected to
              </p>

              <p className="mt-1.5 text-[32px] leading-none font-extrabold tracking-tight text-[#01995B] dark:text-[#12C48B]">
                SifaloPay
              </p>

              <p className="mt-3 text-sm text-gray-700 dark:text-gray-200">
                Please complete your card payment on the secure page.
              </p>
            </>
          ) : (
            <>
              <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#12B886] shadow-[0_10px_24px_rgba(18,184,134,0.35)]">
                <Icon
                  icon="solar:smartphone-linear"
                  className="h-8 w-8 text-white"
                />
              </div>

              <DialogTitle className="mt-5 text-[22px] sm:text-2xl font-extrabold tracking-tight text-gray-900 dark:text-white">
                Check your phone
              </DialogTitle>

              <p className="mt-3 text-[15px] font-medium text-gray-700 dark:text-gray-200">
                Magaca waxa kuso bixi doona
              </p>

              <p className="mt-2 text-[34px] sm:text-[38px] leading-none font-extrabold tracking-tight text-[#01995B] dark:text-[#12C48B]">
                SifaloPay
              </p>

              <p className="mt-3.5 text-[15px] font-medium text-gray-700 dark:text-gray-200">
                Kadib Geli{" "}
                <strong className="font-bold text-gray-900 dark:text-white">
                  PIN Numberka
                </strong>
              </p>
            </>
          )}
        </DialogPanel>
      </div>
    </Dialog>
  );
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [campaign, setCampaign] = useState<CampaignData | null>(() => {
    const campaignId = Number(searchParams.get("campaign"));

    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      return null;
    }

    return {
      id: campaignId,
      title: searchParams.get("title") || "Campaign",
      goal: Number(searchParams.get("goal") || 0),
      raised_amount: Number(searchParams.get("raised_amount") || 0),
      imageUrl: "",
      suggestedAmounts: [300, 200, 100, 50, 25, 10],
      recommendedAmount: 50,
    };
  });

  // Keep checkout completely empty initially.
  const [amount, setAmount] = useState("");
  const [tipPreset, setTipPreset] = useState<number | "other">(10);
  const [manualTip, setManualTip] = useState<string | null>(null);
  const tipInputRef = useRef<HTMLInputElement>(null);

  const [currency, setCurrency] = useState("USD");
  const [currencies, setCurrencies] = useState<CheckoutCurrency[]>([
    { code: "USD", name: "US Dollar", rate: 1 },
    { code: "SOS", name: "Somaliland Shilling", rate: 1 },
  ]);

  const [firstName, setFirstName] = useState("");
  const [showFieldErrors, setShowFieldErrors] = useState(false);
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [walletNumber, setWalletNumber] = useState("");

  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentGroup, setPaymentGroup] = useState<
    | "somali-wallets"
    | "ethiopia-wallets"
    | "east-africa-wallets"
    | "other"
    | "card"
    | "bank"
    | "premier"
    | ""
  >("");

  const [isAnonymous, setIsAnonymous] = useState(false);
  // Checked by default and hidden visually; clicking Donate also ensures it is checked.
  const [acceptedTerms, setAcceptedTerms] = useState(true);

  const [gateways, setGateways] = useState<CheckoutGateway[]>([]);
  const [platformRates, setPlatformRates] = useState<
    Record<string, { gateway: string; platform: string }>
  >({});

  const [loadingGateways, setLoadingGateways] = useState(true);
  const [loading, setLoading] = useState(false);
  const paymentInProgress = useRef(false);

  const [error, setError] = useState("");

  const [receipt, setReceipt] = useState<DonationReceipt | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  // --------------------------------------------------
  // LOAD CAMPAIGN
  // --------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    const campaignId = Number(searchParams.get("campaign"));
    const campaignTitle = searchParams.get("title") || "Campaign";
    const campaignGoal = Number(searchParams.get("goal") || 10);
    const campaignRaisedAmount = Number(searchParams.get("raised_amount") || 5);

    if (!campaignId) {
      router.replace("/donate");
      return;
    }

    async function loadCampaign() {
      try {
        const response = await fetch(`/api/campaigns/${campaignId}`, {
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        const payload: any = await response.json().catch(() => null);
        const raw = payload?.data;
        if (!response.ok || !raw) throw new Error("Campaign not found.");

        const imageCandidates = [
          raw?.image_url,
          raw?.featured_image_url,
          raw?.featured_image,
          raw?.thumbnail_url,
          raw?.thumbnail,
          raw?.image?.url,
          raw?.image?.src,
          raw?.images?.[0]?.url,
          raw?.images?.[0]?.sizes?.medium?.url,
          raw?.images?.[0]?.sizes?.woocommerce_thumbnail?.url,
        ];
        const rawImageUrl = String(
          imageCandidates.find(
            (value) => typeof value === "string" && value.trim()
          ) || ""
        ).trim();
        const wpBase = (
          process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://cms.hiilbox.com"
        ).replace(/\/$/, "");
        const imageUrl =
          rawImageUrl && !/^https?:\/\//i.test(rawImageUrl)
            ? `${wpBase}/${rawImageUrl.replace(/^\//, "")}`
            : rawImageUrl;

        const fundraiserSuggestedAmounts = parseSuggestedAmounts(
          raw?.suggested_amounts ??
          raw?.suggested_donation_amounts ??
          raw?.donation_suggestions ??
          raw?.suggested_donations ??
          raw?.meta?.suggested_amounts ??
          raw?.meta?.suggested_donation_amounts ??
          raw?.suggested_amount ??
          raw?.meta?.suggested_amount
        );
        const suggestedAmounts = fundraiserSuggestedAmounts.length
          ? fundraiserSuggestedAmounts
          : [300, 200, 100, 50, 25, 10];
        const recommendation = Number(
          raw?.recommended_amount ??
          raw?.suggested_amount ??
          raw?.meta?.recommended_amount
        );
        const recommendedAmount =
          Number.isFinite(recommendation) &&
            suggestedAmounts.includes(recommendation)
            ? recommendation
            : fundraiserSuggestedAmounts.length === 0
              ? 50
              : suggestedAmounts.length === 1
                ? suggestedAmounts[0]
                : null;

        if (!cancelled) {
          setCampaign({
            id: campaignId,
            title: String(raw?.title || campaignTitle),
            goal: Number(raw?.goal_amount || campaignGoal),
            raised_amount: Number(raw?.fund_raised || campaignRaisedAmount),
            imageUrl,
            suggestedAmounts,
            recommendedAmount,
          });
        }
      } catch {
        if (!cancelled) {
          setCampaign({
            id: campaignId,
            title: campaignTitle,
            goal: campaignGoal,
            raised_amount: campaignRaisedAmount,
            imageUrl: "",
            suggestedAmounts: [300, 200, 100, 50, 25, 10],
            recommendedAmount: 50,
          });
        }
      }
    }

    loadCampaign();
    return () => {
      cancelled = true;
    };
  }, [searchParams, router]);

  // --------------------------------------------------
  // LOAD CURRENCIES
  // --------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    getCheckoutCurrencies()
      .then((available) => {
        if (cancelled || !available.length) return;
        setCurrencies(
          available.map((item) =>
            item.code === "SOS" ? { ...item, rate: 12000 } : item
          )
        );
        setCurrency((current) =>
          available.some((item) => item.code === current) ? current : "USD"
        );
      })
      .catch(() => {
        // USD remains available as the safe fallback.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadPlatformRates() {
      try {
        const response = await fetch("/api/checkout/platform-rates", {
          headers: { Accept: "application/json" },
          cache: "no-store",
        });

        const payload: any = await response.json();

        if (!cancelled && response.ok && payload?.success && payload?.data) {
          setPlatformRates(payload.data);
        }
      } catch {
        if (!cancelled) {
          setPlatformRates({});
        }
      }
    }

    loadPlatformRates();

    return () => {
      cancelled = true;
    };
  }, []);

  // --------------------------------------------------
  // LOAD PAYMENT GATEWAYS
  // --------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    async function loadGateways() {
      try {
        setLoadingGateways(true);
        setError("");

        const available = await getCheckoutGateways();

        if (cancelled) {
          return;
        }

        setGateways(available);

        setPaymentMethod((current) => {
          if (current && available.some((gateway) => gateway.id === current)) {
            return current;
          }

          setPaymentGroup("");
          return "";
        });
      } catch (err) {
        if (!cancelled) {
          setGateways([]);
          setPaymentMethod("");

          setError(
            err instanceof Error
              ? err.message
              : "Unable to load payment methods."
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingGateways(false);
        }
      }
    }

    loadGateways();

    return () => {
      cancelled = true;
    };
  }, []);

  const gatewayById = (id: string) =>
    gateways.find((gateway) => gateway.id === id);

  const gatewayMatching = (patterns: RegExp[]) =>
    gateways.find((gateway) => {
      const haystack = `${gateway.id} ${gateway.title}`.toLowerCase();
      return patterns.some((pattern) => pattern.test(haystack));
    });

  const walletGatewayOptions = [
    {
      key: "zes",
      label: "ZAAD, EVC, SAHAL, CASHPLUS, JEEB",
      gateway: gatewayById("zes_pay"),
    },
    {
      key: "edahab",
      label: "eDahab",
      gateway: gatewayById("edahab_pay"),
    },
  ];

  const premierGateway = gatewayById("premier_wallet_pay");

  // Resolve Somali mobile-money provider from the donor's phone prefix.
  const normalizedWalletNumber = walletNumber.replace(/\D/g, "");
  const localWalletNumber = normalizedWalletNumber.startsWith("252")
    ? `0${normalizedWalletNumber.slice(3)}`
    : normalizedWalletNumber.startsWith("0")
      ? normalizedWalletNumber
      : `0${normalizedWalletNumber}`;
  const mobilePrefix = localWalletNumber.slice(0, 3);
  const mobileProviders: Record<
    string,
    { name: string; gatewayId: string | null }
  > = {
    "061": { name: "EVC Plus", gatewayId: "zes_pay" },
    "077": { name: "EVC Plus", gatewayId: "zes_pay" },
    "062": { name: "eDahab", gatewayId: "edahab_pay" },
    "063": { name: "ZAAD", gatewayId: "zes_pay" },
    "064": { name: "Somlink", gatewayId: null },
    "065": { name: "eDahab", gatewayId: "edahab_pay" },
    "066": { name: "eDahab", gatewayId: "edahab_pay" },
    "067": { name: "Somtelco", gatewayId: "zes_pay" },
    "068": { name: "Jeeb", gatewayId: "zes_pay" },
    "069": { name: "NationLink (Unavailable)", gatewayId: null },
    "090": { name: "Sahal", gatewayId: "zes_pay" },
    "071": { name: "Amtel", gatewayId: null },
  };
  const detectedMobileProvider = mobileProviders[mobilePrefix] ?? null;
  const detectedMobileGateway = detectedMobileProvider?.gatewayId
    ? gatewayById(detectedMobileProvider.gatewayId)
    : null;

  useEffect(() => {
    if (paymentGroup !== "somali-wallets") return;
    setPaymentMethod(detectedMobileGateway?.id ?? "");
  }, [paymentGroup, mobilePrefix, gateways, detectedMobileGateway?.id]);

  const cardGateway =
    gatewayMatching([/shalo/, /sifalo/]) ||
    gatewayById("card_pay") ||
    gatewayMatching([/card/, /visa/, /mastercard/, /credit/, /debit/]);

  const bankGateway =
    gatewayById("bacs") ||
    gatewayById("cod") ||
    gatewayMatching([/bank.?transfer/, /cash.?payment/, /offline.?payment/]);

  // --------------------------------------------------
  // AMOUNT / TIP
  // --------------------------------------------------

  const donationAmount = amount === "" ? 0 : Number(amount);

  // Temporarily disable HiilBox tips
const TIPS_ENABLED = false;

const tipAmount = !TIPS_ENABLED
  ? 0
  : tipPreset === "other"
    ? Math.max(0, Number(manualTip) || 0)
    : Math.round(Math.max(0, donationAmount || 0) * tipPreset) / 100;
  const selectedRates =
    paymentMethod && platformRates[paymentMethod]
      ? platformRates[paymentMethod]
      : null;

  void selectedRates;

  const total = donationAmount + tipAmount;

  const selectedCurrency =
    currencies.find((item) => item.code === currency) ??
    currencies.find((item) => item.code === "USD");

  const minimumDonationUsd = 0.1;
  const selectedRate =
    selectedCurrency?.rate && selectedCurrency.rate > 0
      ? selectedCurrency.rate
      : 1;
  const minimumDonationInSelectedCurrency = minimumDonationUsd * selectedRate;
  const donationAmountUsd =
    currency === "USD" ? donationAmount : donationAmount / selectedRate;

  const currencyLabel = currency === "SOS" ? "SLSH" : currency;

  // --------------------------------------------------
  // VALIDATION
  // --------------------------------------------------

  function validateForm() {
    if (loadingGateways) {
      return "Please wait while we prepare your payment methods.";
    }
    if (!amount || !Number.isFinite(donationAmount) || donationAmount <= 0) {
      return "Please enter a valid donation amount.";
    }

    if (
      !Number.isFinite(donationAmountUsd) ||
      donationAmountUsd < minimumDonationUsd
    ) {
      return `Minimum donation is USD $0.10 equivalent (${currencyLabel} ${minimumDonationInSelectedCurrency.toFixed(2)}).`;
    }

    if (!firstName.trim()) {
      return "Please enter your first name.";
    }

    if (!lastName.trim()) {
      return "Please enter your last name.";
    }

    if (!email.trim()) {
      return "Please enter your email address.";
    }

    if (!acceptedTerms) {
      return "Please accept the Terms & Conditions before donating.";
    }

    if (!paymentMethod) {
      return "Please select a payment method.";
    }

    const selectedGateway = gateways.find(
      (gateway) => gateway.id === paymentMethod
    );

    if (!selectedGateway || selectedGateway.enabled === false) {
      return "The selected payment method is currently unavailable.";
    }

    if (
      (!SHOW_PREMIER_BANK &&
        (paymentGroup === "premier" ||
          paymentMethod === "premier_wallet_pay")) ||
      (!SHOW_OFFLINE_PAYMENT &&
        (paymentGroup === "bank" || ["bacs", "cod"].includes(paymentMethod)))
    ) {
      return "Please select an available payment method.";
    }

    if (
      selectedGateway?.requires_account &&
      paymentGroup !== "bank" &&
      !["bacs", "cod"].includes(paymentMethod) &&
      !walletNumber.trim()
    ) {
      return "Please enter the wallet/account number for this payment method.";
    }

    return null;
  }

  function buildReceipt(result: {
    order_id: number;
    donation_id?: number | null;
    donation_uid?: string | null;
    transaction_id?: string | null;
    payment_method?: string;
    payment_status?: string;
    exchange_rate?: number | null;
  }): DonationReceipt {
    const selectedGateway = gateways.find(
      (gateway) => gateway.id === paymentMethod
    );
    const effectiveRate =
      result.exchange_rate != null && Number(result.exchange_rate) > 0
        ? Number(result.exchange_rate)
        : selectedRate;

    return {
      donationId: result.donation_id ?? null,
      donationUid: result.donation_uid ?? null,
      orderId: result.order_id,
      transactionId: result.transaction_id ?? null,
      campaignTitle: campaign?.title || "Campaign",
      amount: donationAmount,
      tipAmount,
      total,
      currency,
      originalAmount: total,
      originalCurrency: currency,
      exchangeRate: effectiveRate,
      donorName: isAnonymous
        ? "Anonymous"
        : `${firstName.trim()} ${lastName.trim()}`.trim(),
      paymentMethod:
        selectedGateway?.title || result.payment_method || paymentMethod,
      paymentStatus: result.payment_status || "paid",
      date: new Date().toLocaleString(),
    };
  }

  function rememberReceipt(receiptData: DonationReceipt) {
    try {
      sessionStorage.setItem(
        `hiilbox_receipt_${receiptData.orderId}`,
        JSON.stringify(receiptData)
      );
    } catch {
      // Receipt display still works even if storage is unavailable.
    }
  }

  // --------------------------------------------------
  // SUBMIT
  // --------------------------------------------------

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (paymentInProgress.current) {
      return;
    }

    if (!acceptedTerms) {
      setAcceptedTerms(true);
    }

    setError("");

    const validationError = validateForm();

    if (validationError) {
  setShowFieldErrors(true);
  setError(validationError);
  return;
}
    if (!campaign) {
      setError("Campaign information is missing.");
      return;
    }

    paymentInProgress.current = true;
    setLoading(true);

    try {
      const result = await processCheckout({
        campaign_id: campaign.id,
        amount: donationAmount,
        currency,
        tip_amount: tipAmount,

        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),

        phone: walletNumber.trim(),

        address: "",
        address_2: "",
        city: "",
        state: "",
        zip_code: "",
        country: "",

        payment_method: paymentMethod,
        wallet_number: walletNumber.trim(),
        is_anonymous: isAnonymous,
      });

      const confirmedPaid =
        result.payment_status === "paid" ||
        result.status === "processing" ||
        result.status === "completed";

      const isOfflinePayment =
        paymentGroup === "bank" || ["bacs", "cod"].includes(paymentMethod);

      if (
        isOfflinePayment &&
        result.order_id &&
        (["pending", "on-hold"].includes(result.payment_status ?? "") ||
          ["pending", "on-hold"].includes(result.status ?? ""))
      ) {
        const receiptData = buildReceipt(result);
        rememberReceipt(receiptData);
        setReceipt(receiptData);
        setReceiptOpen(true);
        paymentInProgress.current = false;
        setLoading(false);
        return;
      }

      if (confirmedPaid && result.order_id) {
        const receiptData = buildReceipt(result);
        rememberReceipt(receiptData);
        setReceipt(receiptData);
        setReceiptOpen(true);
        paymentInProgress.current = false;
        setLoading(false);
        return;
      }

      if (result.redirect && result.payment_status === "pending") {
        if (result.order_id) {
          rememberReceipt(buildReceipt(result));
        }
        window.location.href = result.redirect;
        return;
      }

      if (result.nextjs_success_path) {
        if (result.order_id) {
          rememberReceipt(buildReceipt(result));
        }
        window.location.href = result.nextjs_success_path;
        return;
      }

      if (result.payment_status === "pending") {
        throw new Error(
          "Your payment request was started, but the gateway has not confirmed the donation yet."
        );
      }

      throw new Error(
        "The payment gateway did not return a confirmed payment result."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while processing your donation."
      );

      paymentInProgress.current = false;
      setLoading(false);
    }
  }

  if (!campaign) {
    return null;
  }

  // --------------------------------------------------
  // CAMPAIGN PROGRESS (display only)
  // --------------------------------------------------
  const progress =
    campaign.goal > 0
      ? Math.min(100, Math.max(0, (campaign.raised_amount / campaign.goal) * 100))
      : 0;
  const progressSize = 36;
  const progressStroke = 3.2;
  const progressRadius = (progressSize - progressStroke) / 2;
  const progressCircumference = 2 * Math.PI * progressRadius;
  const progressOffset = progressCircumference * (1 - progress / 100);

  const formattedRaised = (
    campaign.raised_amount * (currency === "SOS" ? selectedRate : 1)
  ).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const formattedGoal = (
    campaign.goal * (currency === "SOS" ? selectedRate : 1)
  ).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const tipPresets: Array<{ label: string; value: number | "other" }> = [
    { label: "2.5%", value: 2.5 },
    { label: "5%", value: 5 },
    { label: "10%", value: 10 },
    { label: "15%", value: 15 },
    { label: "Other", value: "other" },
  ];

  return (
    <ThemeShell>
      <main className="min-h-screen bg-[#f3f5f4] dark:bg-dark font-['Inter',sans-serif] transition-colors">
        <div className="w-full max-w-[41rem] mx-auto px-3 sm:px-5 pt-3 pb-8">
          <button
            type="button"
            onClick={() => router.back()}
            disabled={loading}
            className="inline-flex items-center gap-1 text-xs sm:text-[13px] font-semibold text-[#15803d] dark:text-primary hover:opacity-80 mb-2.5 transition-opacity disabled:opacity-60"
          >
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.5"
                d="M15 19l-7-7 7-7"
              />
            </svg>
            Back
          </button>

         <form
  onSubmit={handleSubmit}
  onInvalidCapture={() => setShowFieldErrors(true)}
>
            <div className="w-full bg-white dark:bg-darkgray rounded-2xl shadow-[0_2px_16px_rgba(0,0,0,0.04)] dark:shadow-none border border-gray-200/80 dark:border-gray-800 p-5 sm:p-7 flex flex-col">
              {/* Campaign progress and title */}
              <div className="flex items-center gap-3.5 sm:gap-4">
                <div className="relative w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center rounded-full shrink-0">
                  <svg
                    className="absolute inset-0 w-full h-full text-[#16a34a] dark:text-primary"
                    viewBox={`0 0 ${progressSize} ${progressSize}`}
                  >
                    <path
                      className="text-gray-200 dark:text-gray-700"
                      strokeWidth={progressStroke}
                      stroke="currentColor"
                      fill="none"
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    />
                    <path
                      className="text-[#16a34a] dark:text-primary transition-all duration-700 ease-out"
                      strokeDasharray={progressCircumference}
                      strokeDashoffset={progressOffset}
                      strokeWidth={progressStroke}
                      strokeLinecap="round"
                      stroke="currentColor"
                      fill="none"
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    />
                  </svg>
                  <span className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                    {progress.toFixed(0)}%
                  </span>
                </div>

                <div className="min-w-0">
                  <h1 className="text-base sm:text-[19px] font-extrabold text-gray-900 dark:text-white leading-snug mb-0.5">
                    {campaign.title}
                  </h1>
                  <p className="text-xs sm:text-[13px]">
                    <span className="font-bold text-[#15803d] dark:text-emerald-400">
                      {currency === "SOS" ? `SLSH ${formattedRaised}` : `$${formattedRaised}`}
                    </span>{" "}
                    <span className="text-gray-500 dark:text-gray-400">
                      raised of{" "}
                      {currency === "SOS" ? `SLSH ${formattedGoal}` : `$${formattedGoal}`}{" "}
                      goal
                    </span>
                  </p>
                </div>
              </div>

              <hr className="border-gray-100 dark:border-gray-800 my-4 sm:my-5" />

              {/* AMOUNT */}
              <section>
                <h2 className="text-[15px] sm:text-base font-bold text-gray-900 dark:text-white">
                  Enter your donation
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-3">
                  Choose an amount or enter your own.
                </p>

                {campaign.suggestedAmounts.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-4">
                    {[...campaign.suggestedAmounts]
                      .sort((a, b) => a - b)
                      .map((value) => {
                        const convertedValue =
                          currency === "SOS" ? value * 12000 : value;
                        const isRecommended =
                          value === campaign.recommendedAmount;
                        const selected =
                          amount !== ""
                            ? donationAmount === convertedValue
                            : isRecommended;

                        return (
                          <button
                            key={value}
                            type="button"
                            disabled={loading}
                            onClick={() => setAmount(String(convertedValue))}
                            className={`flex flex-col items-center justify-center py-2.5 px-1 rounded-xl transition-all relative group ${selected
                                ? "border-[1.5px] border-[#15803d] bg-[#eff8f3] dark:border-emerald-500 dark:bg-primary/15 text-[#15803d] dark:text-emerald-400"
                                : "border border-gray-200 dark:border-gray-700 bg-white dark:bg-dark/60 hover:border-[#15803d] dark:hover:border-primary"
                              } disabled:cursor-not-allowed disabled:opacity-60`}
                          >
                            <span
                              className={`text-[10px] font-semibold uppercase ${selected
                                  ? "text-[#15803d] dark:text-emerald-400"
                                  : "text-gray-400 dark:text-gray-400 group-hover:text-[#15803d]"
                                }`}
                            >
                              {currencyLabel}
                            </span>
                            <span
                              className={`font-extrabold text-sm sm:text-[15px] leading-tight mt-0.5 ${selected
                                  ? "text-gray-900 dark:text-white"
                                  : "text-gray-900 dark:text-white group-hover:text-[#15803d]"
                                }`}
                            >
                              {convertedValue.toLocaleString("en-US")}
                            </span>
                            {isRecommended && (
                              <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 bg-[#15803d] text-white text-[8px] font-bold px-2 py-[1px] rounded-full uppercase tracking-wider whitespace-nowrap shadow-sm">
                                Suggested
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                )}

                <div className="border border-gray-200 dark:border-gray-700 rounded-xl flex items-stretch h-[72px] sm:h-20 focus-within:border-[#15803d] focus-within:ring-1 focus-within:ring-[#15803d] transition-all bg-white dark:bg-dark/60 overflow-hidden">
                  <div className="flex items-center bg-gray-50/70 dark:bg-white/[0.03] text-gray-800 dark:text-gray-200 font-bold text-sm border-r border-gray-200 dark:border-gray-700 px-3.5 sm:px-4">
                    <Select
                      value={currency}
                      onValueChange={(nextCurrency) => {
                        if (nextCurrency === currency) return;

                        const currentRate =
                          currencies.find((item) => item.code === currency)
                            ?.rate || 1;
                        const nextRate =
                          currencies.find((item) => item.code === nextCurrency)
                            ?.rate || 1;
                        const conversionFactor = nextRate / currentRate;

                        setAmount((current) =>
                          current === ""
                            ? ""
                            : String(
                              Number(
                                (Number(current) * conversionFactor).toFixed(2)
                              )
                            )
                        );

                        setManualTip((current) =>
                          current === null || current === ""
                            ? current
                            : String(
                              Number(
                                (Number(current) * conversionFactor).toFixed(2)
                              )
                            )
                        );

                        setCurrency(nextCurrency);
                      }}
                      disabled={loading}
                    >
                      <SelectTrigger className="border-0 bg-transparent px-0 text-sm font-bold text-gray-800 dark:text-gray-200 shadow-none focus:ring-0 gap-1">
                        <SelectValue placeholder="Currency" />
                      </SelectTrigger>
                      <SelectContent className="dark:bg-darkgray dark:border-gray-700 dark:text-white">
                        <SelectGroup>
                          {currencies.map((item) => (
                            <SelectItem
                              key={item.code}
                              value={item.code}
                              disabled={item.rate <= 0}
                            >
                              {item.code === "SOS" ? "SLSH" : item.code}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <input
                    id="amount"
                    name="amount"
                    type="number"
                    min={minimumDonationInSelectedCurrency}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={loading}
                    required
                    placeholder="0.00"
                    style={{ fontSize: "clamp(1.85rem, 5vw, 2.35rem)" }}
                    className="flex-1 min-w-0 w-full h-full text-right font-extrabold text-gray-900 dark:text-white outline-none pr-4 pl-3 bg-transparent m-0 border-0 focus:ring-0 leading-none placeholder:text-gray-400/70 dark:placeholder:text-gray-600 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>
              </section>

              <hr className="border-gray-100 dark:border-gray-800 my-4 sm:my-5" />

             {/* TIP */}
{TIPS_ENABLED && (
<section>
                <h3 className="text-[15px] sm:text-base font-bold text-gray-900 dark:text-white">
                  HiilBox tip
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-3">
                  Suggested 10% of your donation. You can change it or enter 0.
                </p>

                <div className="grid grid-cols-5 gap-2 mb-2.5">
                  {tipPresets.map((preset) => {
                    const active = tipPreset === preset.value;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          if (preset.value === "other") {
                            setTipPreset("other");
                            setManualTip(
                              tipAmount > 0 ? tipAmount.toFixed(2) : ""
                            );
                            setTimeout(() => tipInputRef.current?.focus(), 0);
                          } else {
                            setTipPreset(preset.value);
                            setManualTip(null);
                          }
                        }}
                        className={`py-2 rounded-lg text-xs font-semibold transition-all ${active
                            ? "border-[1.5px] border-[#15803d] bg-[#eff8f3] text-[#15803d] dark:border-emerald-500 dark:bg-primary/15 dark:text-emerald-400"
                            : "border border-gray-200 dark:border-gray-700 bg-white dark:bg-dark/60 text-gray-700 dark:text-gray-300 hover:border-[#15803d]"
                          } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center border border-gray-200 dark:border-gray-700 rounded-lg px-3.5 py-2.5 focus-within:border-[#15803d] focus-within:ring-1 focus-within:ring-[#15803d] transition-all bg-white dark:bg-dark/60 overflow-hidden">
                  <span className="text-gray-600 dark:text-gray-300 font-bold text-xs mr-3">
                    {currencyLabel}
                  </span>
                  <input
                    ref={tipInputRef}
                    id="hiilbox_tip"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={
                      tipPreset === "other"
                        ? (manualTip ?? "")
                        : tipAmount.toFixed(2)
                    }
                    onChange={(e) => {
                      setTipPreset("other");
                      setManualTip(e.target.value);
                    }}
                    disabled={loading}
                    className="flex-1 text-right text-sm sm:text-base text-gray-900 dark:text-white font-bold outline-none bg-transparent border-0 focus:ring-0 p-0 m-0 leading-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>
</section>
)}

<hr className="border-gray-100 dark:border-gray-800 my-4 sm:my-5" />

{/* PERSONAL INFORMATION */}
              <section>
                <h2 className="text-[15px] sm:text-base font-bold text-gray-900 dark:text-white">
                  Your information
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-3">
                  Enter your information exactly as it appears on your account.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field>
                    <Label
                      htmlFor="first_name"
                      className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1"
                    >
                      First &amp; middle name
                    </Label>
                    <Input
                      id="first_name"
                      name="first_name"
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
onBlur={() => setShowFieldErrors(true)}
aria-invalid={showFieldErrors && !firstName.trim()}
                      disabled={loading}
                      required
                      placeholder="E.g. Hebel Hebel"
className="w-full px-3.5 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-dark/60 text-gray-900 dark:text-white focus:ring-1 focus:ring-[#15803d] focus:border-[#15803d] outline-none transition-all placeholder-gray-400 dark:placeholder-gray-500 aria-[invalid=true]:!border-red-500 aria-[invalid=true]:!ring-red-500"                    />
                    {showFieldErrors && !firstName.trim() && (
  <p className="mt-1 text-xs font-medium text-red-500">
    Please enter your first name.
  </p>
)}
                  </Field>

                  <Field>
                    <Label
                      htmlFor="last_name"
                      className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1"
                    >
                      Last name
                    </Label>
                    <Input
                      id="last_name"
                      name="last_name"
                      type="text"
                      value={lastName}
                     onChange={(e) => setLastName(e.target.value)}
onBlur={() => setShowFieldErrors(true)}
aria-invalid={showFieldErrors && !lastName.trim()}
                      disabled={loading}
                      required
                      placeholder="E.g. Hebel"
className="w-full px-3.5 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-dark/60 text-gray-900 dark:text-white focus:ring-1 focus:ring-[#15803d] focus:border-[#15803d] outline-none transition-all placeholder-gray-400 dark:placeholder-gray-500 aria-[invalid=true]:!border-red-500 aria-[invalid=true]:!ring-red-500"                    />
                    {showFieldErrors && !lastName.trim() && (
  <p className="mt-1 text-xs font-medium text-red-500">
    Please enter your last name.
  </p>
)}
                  </Field>

                  <Field className="sm:col-span-2">
                    <Label
                      htmlFor="email"
                      className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1"
                    >
                      Email address
                    </Label>
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      value={email}
                     onChange={(e) => setEmail(e.target.value)}
onBlur={() => setShowFieldErrors(true)}
aria-invalid={
  showFieldErrors &&
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}
                      disabled={loading}
                      required
                      placeholder="E.g. hebel@mail.com"
                      className="w-full px-3.5 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-dark/60 text-gray-900 dark:text-white focus:ring-1 focus:ring-[#15803d] focus:border-[#15803d] outline-none transition-all placeholder-gray-400 dark:placeholder-gray-500 aria-[invalid=true]:!border-red-500 aria-[invalid=true]:!ring-red-500"
                    />
{showFieldErrors && !email.trim() && (
  <p className="mt-1 text-xs font-medium text-red-500">
    Please enter your email address.
  </p>
)}

{showFieldErrors &&
  email.trim() &&
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && (
    <p className="mt-1 text-xs font-medium text-red-500">
      Please enter a valid email address.
    </p>
)}

                  </Field>
                </div>
              </section>

              <hr className="border-gray-100 dark:border-gray-800 my-4 sm:my-5" />

              {/* PAYMENT */}
              <section>
                <div className="flex justify-between items-center gap-2">
                  <h2 className="text-[15px] sm:text-base font-bold text-gray-900 dark:text-white">
                    Complete your payment
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803d] dark:text-emerald-400 bg-[#eff8f3] dark:bg-primary/15 border border-[#cde8d8] dark:border-primary/30 px-2.5 py-1 rounded-full shrink-0">
                    <svg
                      className="w-3 h-3"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                    Secure &amp; encrypted
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-3">
                  Your support makes a real difference. Choose how you&apos;d
                  like to pay.
                </p>

                <div className="space-y-2.5">
                  {[
                    {
                      key: "mobile",
                      label: "Mobile Payment",
                      description:
                        "EVC Plus, ZAAD, Sahal, Kaashplus, Jeeb, EDahab",
                      available: walletGatewayOptions.some((item) =>
                        Boolean(item.gateway)
                      ),
                      icon: "solar:smartphone-2-linear",
                    },
                    {
                      key: "premier",
                      label: "Premier Bank",
                      description: "Pay securely using Premier Bank",
                      available: Boolean(premierGateway),
                      icon: "solar:buildings-2-linear",
                    },
                    {
                      key: "card",
                      label: "Credit / Debit Card",
                      description:
                        "Secure card payment through your enabled gateway",
                      available: Boolean(cardGateway),
                      icon: "solar:card-linear",
                    },
                    {
                      key: "bank",
                      label: "Bank Transfer and Cash Payment",
                      description: "Offline payment via bank transfer or cash",
                      available: Boolean(bankGateway),
                      icon: "solar:buildings-2-linear",
                    },
                  ]
                    .filter((option) => {
                      if (option.key === "premier" && !SHOW_PREMIER_BANK) {
                        return false;
                      }
                      if (option.key === "bank" && !SHOW_OFFLINE_PAYMENT) {
                        return false;
                      }
                      return loadingGateways || option.available;
                    })
                    .map((option) => {
                      const selected =
                        option.key === "mobile"
                          ? paymentGroup === "somali-wallets"
                          : paymentGroup === option.key;

                      return (
                        <div key={option.key}>
                          <label className="relative block cursor-pointer group">
                            <input
                              type="radio"
                              name="payment"
                              className="payment-radio sr-only"
                              checked={selected}
                              disabled={loading || loadingGateways}
                              onChange={() => {
                                setWalletNumber("");
                                setError("");
                                if (option.key === "mobile") {
                                  setPaymentGroup("somali-wallets");
                                  setPaymentMethod("");
                                } else if (option.key === "premier") {
                                  setPaymentGroup("premier");
                                  setPaymentMethod(premierGateway?.id || "");
                                } else {
                                  setPaymentGroup(
                                    option.key === "card" ? "card" : "bank"
                                  );
                                  setPaymentMethod(
                                    option.key === "card"
                                      ? cardGateway?.id || ""
                                      : bankGateway?.id || ""
                                  );
                                }
                              }}
                            />
                            <div
                              className={`border rounded-xl px-4 py-3.5 transition-all ${selected
                                  ? "border-[#15803d] bg-[#eff8f3]/40 dark:border-emerald-500 dark:bg-primary/10"
                                  : "border-gray-200 dark:border-gray-700 bg-white dark:bg-dark/40 hover:border-gray-300"
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <div
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${selected
                                      ? "border-[#15803d] dark:border-emerald-400"
                                      : "border-gray-300 dark:border-gray-600"
                                    }`}
                                >
                                  <div
                                    className={`w-2 h-2 rounded-full transition-transform ${selected
                                        ? "bg-[#15803d] dark:bg-emerald-400 scale-100"
                                        : "scale-0"
                                      }`}
                                  />
                                </div>

                                <div className="w-8 h-8 flex items-center justify-center bg-gray-50 dark:bg-darkgray rounded-lg border border-gray-200 dark:border-gray-700 shrink-0">
                                  {option.icon && (
                                    <Icon
                                      icon={option.icon}
                                      className="w-4 h-4 text-gray-700 dark:text-gray-300"
                                    />
                                  )}
                                </div>

                                <div className="flex-1 min-w-0">
                                  <div className="font-bold text-gray-900 dark:text-white text-[13px] leading-snug">
                                    {option.label}
                                  </div>
                                  <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                                    {option.description}
                                  </div>
                                </div>
                              </div>

                              {option.key === "mobile" && selected && (
                                <div className="mt-3 pt-3 border-t border-emerald-100 dark:border-gray-700 pl-7">
                                  <Input
                                    type="text"
                                    value={walletNumber}
                                    onChange={(e) => {
                                      setWalletNumber(e.target.value);
                                      if (error) setError("");
                                    }}
                                    disabled={loading}
                                    placeholder="063XXXXXXX"
                                    className="w-full px-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-1 focus:ring-[#15803d] focus:border-[#15803d] outline-none text-sm bg-white dark:bg-darkgray text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                                  />

                                  {detectedMobileProvider ? (
                                    <p
                                      className={`mt-1.5 text-xs font-semibold ${detectedMobileGateway
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-amber-600 dark:text-amber-400"
                                        }`}
                                    >
                                      {detectedMobileGateway
                                        ? `Payment method: ${detectedMobileProvider.name}`
                                        : `${detectedMobileProvider.name} — currently unavailable`}
                                    </p>
                                  ) : (
                                    walletNumber.trim() && (
                                      <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                                        Enter a supported mobile prefix.
                                      </p>
                                    )
                                  )}
                                </div>
                              )}

                              {option.key === "premier" &&
                                selected &&
                                premierGateway?.requires_account && (
                                  <div className="mt-3 pt-3 border-t border-emerald-100 dark:border-gray-700 pl-7">
                                    <Input
                                      type="text"
                                      value={walletNumber}
                                      onChange={(e) => {
                                        setWalletNumber(e.target.value);
                                        if (error) setError("");
                                      }}
                                      disabled={loading}
                                      placeholder="Enter your Premier Bank wallet/account number"
                                      className="w-full px-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-1 focus:ring-[#15803d] outline-none text-sm bg-white dark:bg-darkgray text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                                    />
                                  </div>
                                )}

                              {option.key === "card" && selected && (
                                <div className="mt-3 pt-3 border-t border-emerald-100 dark:border-gray-700 pl-7">
                                  <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Continue to the secure card payment page
                                    provided by HiilBox card gateway.
                                  </p>
                                </div>
                              )}
                            </div>
                          </label>
                        </div>
                      );
                    })}
                </div>
              </section>

              {/* SUMMARY, ANONYMOUS SWITCH & DONATE CTA */}
              <section className="mt-5">
                <div className="rounded-xl border border-gray-200/90 dark:border-gray-700/80 bg-[#fafcfb] dark:bg-dark/40 p-4 mb-3">
                  <h3 className="text-sm sm:text-[15px] font-bold text-gray-900 dark:text-white mb-3">
                    Donation summary
                  </h3>

                  <div className="space-y-2 text-xs sm:text-[13px]">
                    <div className="flex justify-between items-center text-gray-500 dark:text-gray-400">
                      <span>Donation</span>
                      <span className="font-bold text-gray-900 dark:text-white">
                        {currencyLabel} {donationAmount.toFixed(2)}
                      </span>
                    </div>
                    {TIPS_ENABLED && (
  <div className="flex justify-between items-center text-gray-500 dark:text-gray-400">
    <span>HiilBox tip</span>
    <span className="font-bold text-gray-900 dark:text-white">
      {currencyLabel} {tipAmount.toFixed(2)}
    </span>
  </div>
)}
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-gray-200/70 dark:border-gray-700/70 flex justify-between items-center">
                    <span className="text-sm font-bold text-gray-900 dark:text-white">
                      Total
                    </span>
                    <span className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                      {currencyLabel} {total.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Anonymous Toggle Card */}
                <label className="flex items-center justify-between gap-4 rounded-xl border border-gray-200/90 dark:border-gray-700/80 bg-white dark:bg-dark/40 px-4 py-3 mb-4 cursor-pointer">
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-[13px] font-bold text-gray-900 dark:text-white">
                      Make my donation anonymous
                    </span>
                    <span className="block text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      Your name will not be shown publicly with this donation.
                    </span>
                  </div>
                  <div className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={isAnonymous}
                      onChange={(e) => setIsAnonymous(e.target.checked)}
                      disabled={loading}
                      className="sr-only peer"
                    />
                    <div className="w-10 h-6 bg-gray-200 dark:bg-gray-700 rounded-full peer peer-checked:bg-[#15803d] transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:shadow-sm after:transition-all peer-checked:after:translate-x-4" />
                  </div>
                </label>

                {/* Hidden Terms & Conditions Checkbox (checked by default) */}
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => {
                    setAcceptedTerms(e.target.checked);
                    if (error) setError("");
                  }}
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                />

                {error && (
                  <div
                    role="alert"
                    className="mb-3.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs sm:text-sm leading-5 text-red-700 dark:text-red-300"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  onClick={() => {
                    if (!acceptedTerms) setAcceptedTerms(true);
                  }}
                  disabled={
                    loading ||
                    loadingGateways ||
                    gateways.length === 0 ||
                    !paymentMethod ||
                    Boolean(
                      gateways.find((gateway) => gateway.id === paymentMethod)
                        ?.requires_account &&
                      paymentGroup !== "bank" &&
                      !["bacs", "cod"].includes(paymentMethod) &&
                      !walletNumber.trim()
                    )
                  }
                  className="w-full bg-[#166534] hover:bg-[#14532d] dark:bg-[#15803d] dark:hover:bg-[#166534] text-white font-bold py-3.5 rounded-xl transition-colors shadow-sm flex justify-center items-center gap-2 text-sm sm:text-[15px] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <>
                      <Icon
                        icon="solar:refresh-circle-linear"
                        className="animate-spin w-4 h-4"
                      />
                      Processing...
                    </>
                  ) : (
                    <>
                      <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                        />
                      </svg>
                      Donate {currencyLabel} {total.toFixed(2)}
                    </>
                  )}
                </button>

                <p className="mt-3 text-center text-[11px] leading-relaxed text-gray-400 dark:text-gray-500 px-2">
                  By tapping Donate, you agree to HiilBox&apos;s{" "}
                  <a
                    href="/terms-and-conditions"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#15803d] dark:text-emerald-400 hover:underline"
                  >
                    Terms &amp; Conditions
                  </a>{" "}
                  and{" "}
                  <a
                    href="/privacy-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#15803d] dark:text-emerald-400 hover:underline"
                  >
                    Privacy Policy
                  </a>
                  , and confirm this donation is voluntary and non-refundable.
                </p>

                <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-gray-400 dark:text-gray-500 font-medium">
                  <Icon
                    icon="solar:shield-check-linear"
                    className="w-3.5 h-3.5 text-[#15803d] dark:text-emerald-400"
                  />
                  Secure payment powered by HiilBox
                </div>
              </section>
            </div>
          </form>

          <PaymentProcessingDialog
            open={
              loading &&
              (paymentGroup === "somali-wallets" || paymentGroup === "card")
            }
            isCard={paymentGroup === "card"}
            walletNumber={walletNumber}
          />

          <DonationReceiptDialog
            open={receiptOpen}
            receipt={receipt}
            onOpenChange={setReceiptOpen}
          />
        </div>
      </main>
    </ThemeShell>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={null}>
      <CheckoutContent />
    </Suspense>
  );
}