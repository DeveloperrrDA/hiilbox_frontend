"use client";

import {
  ChangeEvent,
  DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { Icon } from "@iconify/react";
import useSWR from "swr";

import {
  adminApi,
  fmtDate,
  money,
  nameOf,
  rowsFrom,
} from "./adminApi";

import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

interface WithdrawalServerSummary {
  total_pending: number;
  total_approved: number;
  total_pending_fundraisers: number;
}

const CMS_BASE_URL = "https://cms.hiilbox.com";

const ALLOWED_INVOICE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/png",
  "image/x-png",
  "application/pdf",
]);

const ALLOWED_INVOICE_EXTENSIONS = /\.(jpe?g|png|pdf)$/i;
const MAX_INVOICE_BYTES = 15 * 1024 * 1024; // 15 MB

function isPdfFile(file: File): boolean {
  return (
    (file.type || "").toLowerCase() === "application/pdf" ||
    /\.pdf$/i.test(file.name)
  );
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateInvoiceFile(file: File): string | null {
  const mime = (file.type || "").toLowerCase();

  if (mime === "image/svg+xml" || /\.svg$/i.test(file.name)) {
    return "SVG files are not supported. Please upload a JPG, PNG, or PDF invoice.";
  }

  const hasAllowedExt = ALLOWED_INVOICE_EXTENSIONS.test(file.name);
  const hasAllowedMime = mime === "" || ALLOWED_INVOICE_MIME_TYPES.has(mime);

  if (!hasAllowedExt || !hasAllowedMime) {
    return "Invalid file type. Please upload a JPG, PNG, or PDF invoice.";
  }

  if (file.size <= 0) {
    return "The selected file is empty.";
  }

  if (file.size > MAX_INVOICE_BYTES) {
    return "File is too large. Maximum allowed size is 15 MB.";
  }

  return null;
}

function resolveCanonicalMimeType(file: File): string {
  const raw = (file.type || "").toLowerCase().trim();
  if (
    raw === "image/png" ||
    raw === "image/x-png" ||
    /\.png$/i.test(file.name)
  ) {
    return "image/png";
  }
  if (
    raw === "image/jpeg" ||
    raw === "image/jpg" ||
    raw === "image/pjpeg" ||
    /\.jpe?g$/i.test(file.name)
  ) {
    return "image/jpeg";
  }
  if (raw === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return "application/pdf";
  }
  return raw || "application/octet-stream";
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64) {
        reject(new Error("Unable to read the selected invoice file."));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => {
      reject(new Error("Failed to read the selected invoice file."));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Sends pure 7-bit ASCII Base64 JSON to Next.js so OpenNext/Edge request streams
 * never corrupt binary image/PDF bytes; `route.ts` decodes it back into an exact
 * binary RFC 7578 multipart/form-data upload for WordPress.
 */
async function submitApproveWithdrawal(
  withdrawalRequestId: number,
  file: File | null
): Promise<any> {
  const payload: Record<string, unknown> = {
    withdrawal_request_id: withdrawalRequestId,
    action: "approve",
  };

  if (file) {
    payload.attachment_base64 = await fileToBase64(file);
    payload.attachment_name = file.name;
    payload.attachment_type = resolveCanonicalMimeType(file);
  }

  return adminApi("fundraiser/withdrawal/request/update-status", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

function hasInvoiceAttachment(row: any): boolean {
  if (!row || typeof row !== "object") return false;

  const flag = row.has_attachment ?? row.hasAttachment;
  if (
    flag === true ||
    flag === 1 ||
    flag === "1" ||
    String(flag ?? "").trim().toLowerCase() === "true"
  ) {
    return true;
  }

  const rawAttachment = row.attachment;
  if (typeof rawAttachment === "string") {
    const trimmed = rawAttachment.trim().toLowerCase();
    return (
      trimmed !== "" &&
      trimmed !== "null" &&
      trimmed !== "false" &&
      trimmed !== "0"
    );
  }

  return Boolean(rawAttachment && typeof rawAttachment === "object");
}

function invoiceDownloadUrl(id: number): string {
  return `${CMS_BASE_URL}/withdrawal-requests/${id}/invoices/download`;
}

function deepValue(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") {
    return undefined;
  }

  for (const key of keys) {
    if (
      input[key] !== undefined &&
      input[key] !== null &&
      input[key] !== ""
    ) {
      return input[key];
    }
  }

  for (const value of Object.values(input)) {
    if (value && typeof value === "object") {
      const found = deepValue(value, keys);

      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function requestId(row: any) {
  return Number(
    row?.withdrawal_request_id ??
      row?.withdrawal_id ??
      row?.request_id ??
      row?.id ??
      row?.ID ??
      0
  );
}

function requestStatus(row: any) {
  return String(
    row?.status ??
      row?.withdrawal_status ??
      row?.request_status ??
      "pending"
  )
    .trim()
    .toLowerCase();
}

function statusVariant(
  status: string
):
  | "lightSuccess"
  | "lightError"
  | "lightWarning"
  | "lightPrimary" {
  if (
    [
      "approved",
      "paid",
      "completed",
      "complete",
      "success",
      "successful",
    ].includes(status)
  ) {
    return "lightSuccess";
  }

  if (
    [
      "declined",
      "rejected",
      "failed",
      "cancelled",
      "canceled",
    ].includes(status)
  ) {
    return "lightError";
  }

  if (["pending", "processing", "review", "submitted"].includes(status)) {
    return "lightWarning";
  }

  return "lightPrimary";
}

function fundraiserFromRow(row: any) {
  const raw =
    row?.fundraiser ??
    row?.user ??
    row?.requester ??
    row?.owner ??
    null;

  if (typeof raw === "string" && raw.trim().startsWith("{")) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  return raw;
}

function fundraiserIdFromRow(row: any) {
  const fundraiser = fundraiserFromRow(row);
  return Number(
    row?.fundraiser_id ??
      fundraiser?.id ??
      fundraiser?.ID ??
      row?.user_id ??
      0
  );
}

function resolveFundraiserDisplayName(row: any): string {
  if (!row) return "Fundraiser";
  const fundraiser = fundraiserFromRow(row);
  const fundraiserId = fundraiserIdFromRow(row);
  const resolved =
    nameOf(fundraiser) ||
    String(
      deepValue(row, ["fundraiser_name", "display_name", "user_name"]) ?? ""
    ).trim();

  if (resolved) return resolved;
  if (fundraiserId > 0) return `Fundraiser #${fundraiserId}`;
  return "Fundraiser";
}

function resolveFormattedAmount(row: any): string {
  if (!row) return money(0);
  const rowCurrency = String(
    deepValue(row, ["currency", "currency_code", "currency_symbol"]) ?? "$"
  );
  const amount = deepValue(row, [
    "amount",
    "withdrawal_amount",
    "requested_amount",
  ]);
  return money(amount ?? 0, rowCurrency);
}

function resolveMethodLabel(row: any): string {
  if (!row) return "";
  const method = deepValue(row, [
    "method",
    "payment_method",
    "payout_method",
    "withdrawal_method",
  ]);
  return method ? String(method).trim() : "";
}

function decisionDate(row: any, status: string) {
  if (
    status === "approved" ||
    status === "declined" ||
    status === "rejected"
  ) {
    return deepValue(row, [
      "approved_at",
      "declined_at",
      "rejected_at",
      "approval_date",
      "decline_date",
      "updated_at",
    ]);
  }

  return undefined;
}

function parseLocalTimestamp(raw: unknown): number {
  if (!raw) return Number.NaN;
  const str = String(raw).trim();
  if (!str) return Number.NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return new Date(`${str}T00:00:00`).getTime();
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  return new Date(normalized).getTime();
}

function fmtDateTime(value: any) {
  if (!value) return "";

  const ts = parseLocalTimestamp(value);
  if (Number.isNaN(ts)) {
    return String(value);
  }

  return new Date(ts).toLocaleString();
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

async function fetchAllWithdrawalPages(): Promise<{
  rows: any[];
  serverSummary: WithdrawalServerSummary | null;
}> {
  const allRows: any[] = [];
  let currentPage = 1;
  let expectedTotal: number | null = null;
  let serverSummary: WithdrawalServerSummary | null = null;
  const perPage = 200;

  while (true) {
    const q = new URLSearchParams({
      page: String(currentPage),
      per_page: String(perPage),
      orderby: "id",
      order: "desc",
    });

    const response: any = await adminApi(
      `fundraiser/withdrawal/requests/paginated?${q.toString()}`
    );
    const batch = rowsFrom(response);

    if (
      currentPage === 1 &&
      response?.summary &&
      typeof response.summary === "object"
    ) {
      serverSummary = {
        total_pending: Number(response.summary.total_pending ?? 0),
        total_approved: Number(response.summary.total_approved ?? 0),
        total_pending_fundraisers: Number(
          response.summary.total_pending_fundraisers ?? 0
        ),
      };
    }

    if (expectedTotal === null) {
      const totalCandidates = [
        response?.total,
        response?.paginated?.total,
        response?.pagination?.total,
        response?.data?.total,
      ];
      const found = totalCandidates
        .map(Number)
        .find((n) => Number.isFinite(n) && n >= 0);
      expectedTotal = found ?? batch.length;
    }

    allRows.push(...batch);

    if (
      batch.length === 0 ||
      (expectedTotal !== null &&
        expectedTotal > 0 &&
        allRows.length >= expectedTotal) ||
      batch.length < perPage
    ) {
      break;
    }

    currentPage += 1;
    if (currentPage > 50) break;
  }

  const seen = new Set<number>();
  const deduped: any[] = [];
  for (const row of allRows) {
    const id = requestId(row);
    if (id > 0) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    deduped.push(row);
  }

  deduped.sort((a: any, b: any) => {
    const aTime =
      parseLocalTimestamp(
        deepValue(a, [
          "created_at",
          "date_created",
          "requested_at",
          "request_date",
          "date",
        ])
      ) || 0;
    const bTime =
      parseLocalTimestamp(
        deepValue(b, [
          "created_at",
          "date_created",
          "requested_at",
          "request_date",
          "date",
        ])
      ) || 0;
    return bTime - aTime || requestId(b) - requestId(a);
  });

  return { rows: deduped, serverSummary };
}

export default function AdminWithdrawalManager() {
  const [busy, setBusy] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  // Approve modal state
  const [approveTarget, setApproveTarget] = useState<any | null>(null);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [invoicePreviewUrl, setInvoicePreviewUrl] = useState<string | null>(
    null
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approveModalError, setApproveModalError] = useState("");
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);

  // Decline modal state
  const [declineTarget, setDeclineTarget] = useState<any | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [declining, setDeclining] = useState(false);
  const [declineModalError, setDeclineModalError] = useState("");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("all");

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("this_year");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);

  // Create & clean up object URL preview for selected image invoices
  useEffect(() => {
    if (!invoiceFile || isPdfFile(invoiceFile)) {
      setInvoicePreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(invoiceFile);
    setInvoicePreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [invoiceFile]);

  // Debounce search input by 250ms (instant clear)
  useEffect(() => {
    const cleaned = normalizeIdSearch(search);
    if (!cleaned) {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearch(cleaned), 250);
    return () => clearTimeout(timer);
  }, [search]);

  // Wait until BOTH custom dates are selected on the calendar before committing
  const activeDates = useMemo(() => {
    if (dateRange === "all") {
      const next = { start: "", end: "" };
      lastCommittedDatesRef.current = next;
      return next;
    }

    if (dateRange === "custom") {
      if (startDate && endDate) {
        const next =
          startDate <= endDate
            ? { start: startDate, end: endDate }
            : { start: endDate, end: startDate };
        lastCommittedDatesRef.current = next;
        return next;
      }
      return lastCommittedDatesRef.current;
    }

    const range = getDateRange(dateRange);
    const next = {
      start: range.start ? formatDateParam(range.start) : "",
      end: range.end ? formatDateParam(range.end) : "",
    };
    lastCommittedDatesRef.current = next;
    return next;
  }, [dateRange, startDate, endDate]);

  // 1. SWR Fetcher for Withdrawal Requests
  const {
    data: fetchResult,
    error: swrError,
    isLoading: isRowsLoading,
    isValidating: isRowsValidating,
    mutate: mutateRows,
  } = useSWR(["admin_withdrawals"], fetchAllWithdrawalPages, {
    revalidateOnFocus: false,
    dedupingInterval: 30000,
    keepPreviousData: true,
  });

  // 2. SWR Fetcher for Total Payable Summary
  const {
    data: totalPayableResult,
    error: payableError,
    isLoading: isPayableLoading,
    isValidating: isPayableValidating,
    mutate: mutatePayable,
  } = useSWR(
    ["admin_total_payable"],
    async () => {
      const token = localStorage.getItem("access_token") || "";
      const response = await fetch("/api/admin/total-payable", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      const result: any = await response.json();
      if (!response.ok) {
        throw new Error(result.message || "Unable to load Total Payable.");
      }
      return result.total_payable;
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      keepPreviousData: true,
    }
  );

  const rows: any[] = fetchResult?.rows ?? [];
  const serverSummary = fetchResult?.serverSummary ?? null;
  const totalPayable = totalPayableResult ?? null;

  const loading = isRowsLoading;
  const payableLoading = isPayableLoading;
  const isValidating = isRowsValidating || isPayableValidating;

  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load withdrawal requests."
        : "") ||
    (payableError instanceof Error
      ? payableError.message
      : payableError
        ? "Unable to load total payable."
        : "");

  const localSummary = useMemo(() => {
    let totalPending = 0;
    let totalApproved = 0;
    const pendingFundraisers = new Set<number>();

    for (const row of rows) {
      const rawAmount = deepValue(row, [
        "amount",
        "withdrawal_amount",
        "requested_amount",
      ]);

      const parsedAmount = Number(rawAmount);
      const amount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
      const rowStatus = requestStatus(row);

      if (
        ["pending", "processing", "review", "submitted"].includes(rowStatus)
      ) {
        totalPending += amount;

        const fundraiserId = fundraiserIdFromRow(row);
        if (fundraiserId > 0) {
          pendingFundraisers.add(fundraiserId);
        }
      }

      if (
        [
          "approved",
          "paid",
          "completed",
          "complete",
          "success",
          "successful",
        ].includes(rowStatus)
      ) {
        totalApproved += amount;
      }
    }

    return {
      totalPending,
      totalApproved,
      totalPendingFundraisers: pendingFundraisers.size,
    };
  }, [rows]);

  const effectiveSummary = {
    totalPending: serverSummary
      ? serverSummary.total_pending
      : localSummary.totalPending,
    totalApproved: serverSummary
      ? serverSummary.total_approved
      : localSummary.totalApproved,
    totalPendingFundraisers: serverSummary
      ? serverSummary.total_pending_fundraisers
      : localSummary.totalPendingFundraisers,
  };

  const visibleRows: any[] = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    const startMs = activeDates.start
      ? new Date(`${activeDates.start}T00:00:00`).getTime()
      : null;
    const endMs = activeDates.end
      ? new Date(`${activeDates.end}T23:59:59.999`).getTime()
      : null;

    return rows.filter((row: any) => {
      const st = requestStatus(row);

      if (status !== "all") {
        if (status === "declined") {
          if (st !== "declined" && st !== "rejected") return false;
        } else if (st !== status) {
          return false;
        }
      }

      if (q) {
        const fundraiser = fundraiserFromRow(row);
        const fundraiserId = fundraiserIdFromRow(row);

        const haystack = [
          requestId(row),
          fundraiserId,
          nameOf(fundraiser),
          fundraiser?.email,
          fundraiser?.user_email,
          deepValue(row, ["fundraiser_name", "display_name", "user_name"]),
          deepValue(row, ["fundraiser_email", "email", "user_email"]),
          deepValue(row, [
            "method",
            "payment_method",
            "payout_method",
            "withdrawal_method",
          ]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(q)) {
          return false;
        }
      }

      if (startMs !== null || endMs !== null) {
        const rawDate = deepValue(row, [
          "created_at",
          "date_created",
          "requested_at",
          "request_date",
          "date",
        ]);
        const ts = parseLocalTimestamp(rawDate);
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }

      return true;
    });
  }, [rows, debouncedSearch, status, activeDates.start, activeDates.end]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const pageRows = useMemo(
    () => visibleRows.slice((page - 1) * 10, page * 10),
    [visibleRows, page]
  );

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, status, activeDates.start, activeDates.end]);

  const refreshAll = useCallback(async () => {
    await Promise.all([mutateRows(), mutatePayable()]);
  }, [mutateRows, mutatePayable]);

  function openApproveDialog(row: any) {
    const id = requestId(row);
    if (!id) {
      setActionError("Unable to identify this withdrawal request.");
      return;
    }
    setActionError("");
    setApproveModalError("");
    setInvoiceFile(null);
    setIsDragOver(false);
    setApproving(false);
    if (invoiceInputRef.current) {
      invoiceInputRef.current.value = "";
    }
    setApproveTarget(row);
  }

  function closeApproveDialog() {
    if (approving) return;
    setApproveTarget(null);
    setInvoiceFile(null);
    setIsDragOver(false);
    setApproveModalError("");
    if (invoiceInputRef.current) {
      invoiceInputRef.current.value = "";
    }
  }

  function handleSelectInvoiceFile(file: File | null | undefined) {
    if (!file) return;
    const validationError = validateInvoiceFile(file);
    if (validationError) {
      setApproveModalError(validationError);
      if (invoiceInputRef.current) {
        invoiceInputRef.current.value = "";
      }
      return;
    }
    setApproveModalError("");
    setInvoiceFile(file);
  }

  function handleInvoiceInputChange(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    handleSelectInvoiceFile(picked);
  }

  function handleInvoiceDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (approving) return;
    if (!isDragOver) setIsDragOver(true);
  }

  function handleInvoiceDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
      return;
    }
    setIsDragOver(false);
  }

  function handleInvoiceDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (approving) return;
    const droppedFile = e.dataTransfer.files?.[0];
    handleSelectInvoiceFile(droppedFile);
  }

  async function submitApprove() {
    if (!approveTarget || approving) return;

    const id = requestId(approveTarget);
    if (!id) {
      setApproveModalError("Unable to identify this withdrawal request.");
      return;
    }

    setApproving(true);
    setBusy(id);
    setActionError("");
    setApproveModalError("");
    setNotice("");

    try {
      const response = await submitApproveWithdrawal(id, invoiceFile);

      setNotice(
        response?.message || "Withdrawal request approved successfully."
      );
      setApproveTarget(null);
      setInvoiceFile(null);
      if (invoiceInputRef.current) {
        invoiceInputRef.current.value = "";
      }
      await refreshAll();
    } catch (e) {
      setApproveModalError(
        e instanceof Error
          ? e.message
          : "Unable to approve withdrawal request."
      );
    } finally {
      setApproving(false);
      setBusy(null);
    }
  }

  function openDeclineDialog(row: any) {
    const id = requestId(row);
    if (!id) {
      setActionError("Unable to identify this withdrawal request.");
      return;
    }
    setActionError("");
    setDeclineModalError("");
    setDeclineNote("");
    setDeclineTarget(row);
  }

  function closeDeclineDialog() {
    if (declining) return;
    setDeclineTarget(null);
    setDeclineNote("");
    setDeclineModalError("");
  }

  async function submitDecline() {
    if (!declineTarget || declining) return;

    const id = requestId(declineTarget);
    if (!id) {
      setDeclineModalError("Unable to identify this withdrawal request.");
      return;
    }

    const trimmedNote = declineNote.trim();
    if (!trimmedNote) {
      setDeclineModalError(
        "Please enter a decline reason for this withdrawal request."
      );
      return;
    }

    setDeclining(true);
    setBusy(id);
    setActionError("");
    setDeclineModalError("");
    setNotice("");

    try {
      const response: any = await adminApi(
        "fundraiser/withdrawal/request/update-status",
        {
          method: "POST",
          body: JSON.stringify({
            withdrawal_request_id: id,
            action: "decline",
            note: trimmedNote,
          }),
        }
      );

      setNotice(
        response?.message || "Withdrawal request declined successfully."
      );
      setDeclineTarget(null);
      setDeclineNote("");
      await refreshAll();
    } catch (e) {
      setDeclineModalError(
        e instanceof Error
          ? e.message
          : "Unable to decline withdrawal request."
      );
    } finally {
      setDeclining(false);
      setBusy(null);
    }
  }

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  const approveFundraiserName = resolveFundraiserDisplayName(approveTarget);
  const approveAmountFormatted = resolveFormattedAmount(approveTarget);
  const approveRequestId = approveTarget ? requestId(approveTarget) : 0;
  const approveMethod = resolveMethodLabel(approveTarget);

  const declineFundraiserName = resolveFundraiserDisplayName(declineTarget);
  const declineAmountFormatted = resolveFormattedAmount(declineTarget);
  const declineRequestId = declineTarget ? requestId(declineTarget) : 0;
  const declineMethod = resolveMethodLabel(declineTarget);

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Withdrawals</h5>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>

          <p className="mt-1 text-sm text-darklink">
            Review fundraiser withdrawal requests and approve or decline them.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={() => void refreshAll()}
          disabled={loading}
        >
          <Icon
            icon="solar:refresh-line-duotone"
            className={isValidating && !loading ? "animate-spin" : ""}
          />
          Refresh
        </Button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">Total Payable</p>

              <h4 className="mt-2 text-2xl font-semibold flex items-center gap-2">
                {payableLoading
                  ? "…"
                  : totalPayable === null
                    ? "—"
                    : money(totalPayable)}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightprimary text-primary">
              <Icon icon="solar:wallet-money-line-duotone" height={25} />
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">Total Pending</p>

              <h4 className="mt-2 text-2xl font-semibold">
                {loading ? "…" : money(effectiveSummary.totalPending)}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightwarning text-warning">
              <Icon icon="solar:hourglass-line-duotone" height={25} />
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">Total Approved</p>

              <h4 className="mt-2 text-2xl font-semibold">
                {loading ? "…" : money(effectiveSummary.totalApproved)}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightsuccess text-success">
              <Icon icon="solar:check-circle-line-duotone" height={25} />
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">
                Total Pending Fundraisers
              </p>

              <h4 className="mt-2 text-2xl font-semibold">
                {loading ? "…" : effectiveSummary.totalPendingFundraisers}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightprimary text-primary">
              <Icon
                icon="solar:users-group-rounded-line-duotone"
                height={25}
              />
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_180px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search withdrawals or fundraiser"
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="declined">Declined</option>
          <option value="processing">Processing</option>
          <option value="paid">Paid</option>
        </select>

        <DatePresetSelect
          value={dateRange}
          onChange={(nextValue) => {
            setDateRange(nextValue);
            if (nextValue !== "custom") {
              setPage(1);
            }
          }}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={setStartDate}
          onEndDateChange={(nextEnd) => {
            setEndDate(nextEnd);
            if (nextEnd) {
              setPage(1);
            }
          }}
          className="w-full"
        />
      </div>

      {(search.trim() || status !== "all" || hasDateFilter) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-darklink">Active filters:</span>

          {search.trim() && (
            <Badge variant="lightPrimary">Search: {search.trim()}</Badge>
          )}

          {status !== "all" && (
            <Badge variant="lightPrimary">Status: {status}</Badge>
          )}

          {hasDateFilter && (
            <Badge variant="lightPrimary">
              {dateRange === "custom"
                ? `Date: ${startDate || "…"} – ${endDate || "Select end"}`
                : `Date: ${dateRange.replaceAll("_", " ")}`}
            </Badge>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch("");
              setDebouncedSearch("");
              setStatus("all");
              setDateRange("all");
              setStartDate("");
              setEndDate("");
              setPage(1);
            }}
          >
            Clear filters
          </Button>
        </div>
      )}

      {notice && (
        <div className="mt-4 rounded-md bg-lightsuccess px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      {displayError && (
        <div className="mt-4 rounded-md bg-lighterror px-4 py-3 text-sm text-error">
          {displayError}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="admin-withdrawals-table"
          columns={[
            "Request",
            "Fundraiser",
            "Amount",
            "Method",
            "Status",
            "Date",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-4 overflow-x-auto">
        <Table className="admin-withdrawals-table">
          <TableHeader>
            <TableRow>
              <TableHead>Request</TableHead>
              <TableHead>Fundraiser</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center">
                  Loading withdrawals…
                </TableCell>
              </TableRow>
            ) : visibleRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-darklink"
                >
                  No withdrawal requests found.
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row: any, index: number) => {
                const id = requestId(row);
                const st = requestStatus(row);
                const statusDate = decisionDate(row, st);
                const fundraiser = fundraiserFromRow(row);
                const fundraiserId = fundraiserIdFromRow(row);
                const hasAttachment = id > 0 && hasInvoiceAttachment(row);

                const fundraiserName = resolveFundraiserDisplayName(row);

                const fundraiserEmail =
                  fundraiser?.email ||
                  fundraiser?.user_email ||
                  deepValue(row, [
                    "fundraiser_email",
                    "email",
                    "user_email",
                  ]);

                const formattedAmount = resolveFormattedAmount(row);
                const method = resolveMethodLabel(row);

                const date = deepValue(row, [
                  "created_at",
                  "date_created",
                  "requested_at",
                  "request_date",
                  "date",
                ]);

                const canReview = [
                  "pending",
                  "review",
                  "submitted",
                  "processing",
                ].includes(st);

                const invoiceBadge = hasAttachment ? (
                  <a
                    href={invoiceDownloadUrl(id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    download
                    title={`Download invoice for withdrawal #${id}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-lightprimary px-3 py-1 text-xs font-semibold text-primary transition-all hover:border-primary hover:bg-primary hover:text-white dark:border-primary/35 dark:bg-primary/15 dark:hover:bg-primary dark:hover:text-white"
                  >
                    <Icon
                      icon="solar:download-minimalistic-bold"
                      className="shrink-0 text-sm"
                    />
                    <span>Invoice</span>
                  </a>
                ) : null;

                return (
                  <TableRow
                    key={`${id || "request"}-${
                      fundraiserId || "fundraiser"
                    }-${index}`}
                  >
                    <TableCell>#{id || "—"}</TableCell>

                    <TableCell>
                      <div className="font-medium">{fundraiserName}</div>

                      <div className="text-xs text-darklink">
                        {fundraiserEmail || "—"}
                      </div>
                    </TableCell>

                    <TableCell className="font-medium tabular-nums">
                      {formattedAmount}
                    </TableCell>

                    <TableCell>{method || "—"}</TableCell>

                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Badge variant={statusVariant(st)}>{st}</Badge>

                        {["approved", "declined", "rejected"].includes(st) &&
                          statusDate && (
                            <button
                              type="button"
                              title={`${
                                st === "approved" ? "Approved" : "Declined"
                              }: ${fmtDateTime(statusDate)}`}
                              aria-label={`${
                                st === "approved" ? "Approved" : "Declined"
                              } on ${fmtDateTime(statusDate)}`}
                              className="flex h-5 w-5 items-center justify-center rounded-full border border-ld text-xs font-semibold text-darklink hover:bg-lightgray"
                            >
                              i
                            </button>
                          )}
                      </div>
                    </TableCell>

                    <TableCell>{fmtDate(date)}</TableCell>

                    <TableCell className="text-right">
                      {canReview || invoiceBadge ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {invoiceBadge}
                          {canReview && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="text-success"
                                disabled={busy === id}
                                onClick={() => openApproveDialog(row)}
                              >
                                <Icon icon="solar:check-circle-line-duotone" />
                                Approve
                              </Button>

                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="text-error"
                                disabled={busy === id}
                                onClick={() => openDeclineDialog(row)}
                              >
                                <Icon icon="solar:close-circle-line-duotone" />
                                Decline
                              </Button>
                            </>
                          )}
                        </div>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <ListPagination
        page={page}
        totalPages={totalPages}
        totalRecords={visibleRows.length}
        pageSize={10}
        onPageChange={setPage}
      />

      {/* =====================================================================
          APPROVE WITHDRAWAL DIALOG (WITH DRAG & DROP INVOICE UPLOAD)
      ===================================================================== */}
      <Dialog
        open={Boolean(approveTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) closeApproveDialog();
        }}
      >
        <DialogContent
          className="
            w-[calc(100%-2rem)] max-w-[490px]
            max-h-[90dvh] overflow-y-auto
            rounded-[28px]
            border border-white/50 dark:border-white/15
            bg-white/[0.9] dark:bg-neutral-900/[0.9]
            backdrop-blur-2xl
            shadow-[0_20px_80px_rgba(0,0,0,0.18)]
            p-0 gap-0
          "
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
            <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary/15 blur-[80px]" />
            <div className="absolute -bottom-24 -left-20 h-48 w-48 rounded-full bg-primary/5 blur-[70px]" />
          </div>

          <div className="relative p-6 sm:p-7">
            <div
              className="
                mb-5 flex h-14 w-14 items-center justify-center
                rounded-2xl border border-primary/25
                bg-primary/10 text-primary
                shadow-[0_0_25px_rgba(1,161,75,0.15)]
                backdrop-blur-md
              "
            >
              <Icon
                icon="solar:check-circle-bold-duotone"
                className="text-[32px]"
              />
            </div>

            <div className="mb-1.5 flex items-center gap-2">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
                Withdrawal Request #{approveRequestId || "—"}
              </span>
            </div>

            <DialogHeader className="text-left">
              <DialogTitle className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white">
                Approve withdrawal request?
              </DialogTitle>
            </DialogHeader>

            <p className="mt-2.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              Please confirm that you want to approve the{" "}
              <span className="font-bold tabular-nums text-neutral-900 dark:text-white">
                {approveAmountFormatted}
              </span>{" "}
              payout requested by{" "}
              <span className="font-semibold text-neutral-900 dark:text-white">
                {approveFundraiserName}
              </span>
              .
            </p>

            {/* Fundraiser & Amount Summary Box */}
            <div className="mt-4 rounded-2xl border border-neutral-200/80 bg-white/70 text-sm dark:border-white/10 dark:bg-white/[0.04]">
              <div className="flex items-center justify-between gap-4 border-b border-neutral-200/70 px-4 py-3 dark:border-white/10">
                <span className="text-neutral-500 dark:text-neutral-400">
                  Fundraiser
                </span>
                <span className="truncate font-semibold text-neutral-900 dark:text-white">
                  {approveFundraiserName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="text-neutral-500 dark:text-neutral-400">
                  Payout Amount
                </span>
                <div className="flex items-center gap-2">
                  {approveMethod && (
                    <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600 dark:bg-white/10 dark:text-neutral-300">
                      {approveMethod}
                    </span>
                  )}
                  <strong className="text-base font-bold tabular-nums text-primary">
                    {approveAmountFormatted}
                  </strong>
                </div>
              </div>
            </div>

            {/* Invoice Drag & Drop Upload Field (JPG, PNG & PDF only) */}
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  Payout Invoice / Receipt
                </span>
                <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                  JPG, PNG or PDF · Max 15 MB
                </span>
              </div>

              <input
                ref={invoiceInputRef}
                type="file"
                accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
                disabled={approving}
                onChange={handleInvoiceInputChange}
                className="sr-only"
              />

              {!invoiceFile ? (
                <div
                  role="button"
                  tabIndex={approving ? -1 : 0}
                  onClick={() => {
                    if (!approving) invoiceInputRef.current?.click();
                  }}
                  onKeyDown={(e) => {
                    if (!approving && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      invoiceInputRef.current?.click();
                    }
                  }}
                  onDragEnter={handleInvoiceDragOver}
                  onDragOver={handleInvoiceDragOver}
                  onDragLeave={handleInvoiceDragLeave}
                  onDrop={handleInvoiceDrop}
                  className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-all duration-200 ${
                    isDragOver
                      ? "border-primary bg-primary/10 scale-[1.01]"
                      : "border-neutral-300/80 bg-white/50 hover:border-primary/60 hover:bg-primary/[0.04] dark:border-white/15 dark:bg-white/[0.03] dark:hover:border-primary/60"
                  }`}
                >
                  <span
                    className={`mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                      isDragOver
                        ? "bg-primary text-white"
                        : "bg-primary/10 text-primary group-hover:bg-primary/15"
                    }`}
                  >
                    <Icon
                      icon="solar:cloud-upload-bold-duotone"
                      className="text-2xl"
                    />
                  </span>

                  <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                    {isDragOver
                      ? "Drop invoice file here"
                      : "Drag & drop invoice here, or click to browse"}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                    Supports JPG, PNG, and PDF files only
                  </p>
                </div>
              ) : (
                <div
                  onDragEnter={handleInvoiceDragOver}
                  onDragOver={handleInvoiceDragOver}
                  onDragLeave={handleInvoiceDragLeave}
                  onDrop={handleInvoiceDrop}
                  className={`flex items-center justify-between gap-3 rounded-2xl border p-3 transition-colors ${
                    isDragOver
                      ? "border-primary bg-primary/10"
                      : "border-primary/30 bg-primary/[0.05] dark:border-primary/30 dark:bg-primary/10"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {invoicePreviewUrl ? (
                      <img
                        src={invoicePreviewUrl}
                        alt="Invoice preview"
                        className="h-12 w-12 shrink-0 rounded-xl border border-black/10 object-cover dark:border-white/10"
                      />
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                        <Icon
                          icon="solar:document-text-bold-duotone"
                          className="text-2xl"
                        />
                      </span>
                    )}

                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-neutral-900 dark:text-white">
                        {invoiceFile.name}
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        {isPdfFile(invoiceFile) ? "PDF Document" : "Image File"}{" "}
                        · {formatFileSize(invoiceFile.size)}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={approving}
                      onClick={() => invoiceInputRef.current?.click()}
                      className="h-8 px-2.5 text-xs"
                    >
                      Replace
                    </Button>
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => {
                        setInvoiceFile(null);
                        setApproveModalError("");
                        if (invoiceInputRef.current) {
                          invoiceInputRef.current.value = "";
                        }
                      }}
                      aria-label="Remove attached invoice"
                      title="Remove attached invoice"
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-error/10 hover:text-error disabled:opacity-50 dark:text-neutral-400"
                    >
                      <Icon
                        icon="solar:trash-bin-trash-line-duotone"
                        className="text-lg"
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {approveModalError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-error/25 bg-error/10 px-3.5 py-2.5 text-xs sm:text-sm text-error"
              >
                {approveModalError}
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={approving}
                onClick={closeApproveDialog}
                className="
                  h-11 flex-1 rounded-xl
                  border-neutral-300/60 dark:border-white/15
                  bg-white/40 dark:bg-white/5
                  text-neutral-700 dark:text-neutral-200
                  hover:bg-white/80 dark:hover:bg-white/10
                "
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={approving}
                onClick={() => void submitApprove()}
                className="
                  h-11 flex-[2] rounded-xl border-0
                  bg-primary font-semibold text-white
                  shadow-[0_4px_20px_rgba(1,161,75,0.25)]
                  transition-all duration-200
                  hover:bg-primary/90
                "
              >
                <Icon
                  icon={
                    approving
                      ? "svg-spinners:ring-resize"
                      : "solar:check-circle-bold"
                  }
                  className="mr-1.5 text-lg"
                />
                {approving
                  ? invoiceFile
                    ? "Uploading & approving..."
                    : "Approving..."
                  : "Approve Withdrawal"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* =====================================================================
          DECLINE WITHDRAWAL DIALOG (WITH REASON NOTE TEXTAREA)
      ===================================================================== */}
      <Dialog
        open={Boolean(declineTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) closeDeclineDialog();
        }}
      >
        <DialogContent
          className="
            w-[calc(100%-2rem)] max-w-[480px]
            max-h-[90dvh] overflow-y-auto
            rounded-[28px]
            border border-white/50 dark:border-white/15
            bg-white/[0.9] dark:bg-neutral-900/[0.9]
            backdrop-blur-2xl
            shadow-[0_20px_80px_rgba(0,0,0,0.18)]
            p-0 gap-0
          "
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
            <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-error/15 blur-[80px]" />
            <div className="absolute -bottom-24 -left-20 h-48 w-48 rounded-full bg-error/5 blur-[70px]" />
          </div>

          <div className="relative p-6 sm:p-7">
            <div
              className="
                mb-5 flex h-14 w-14 items-center justify-center
                rounded-2xl border border-error/25
                bg-error/10 text-error
                shadow-[0_0_25px_rgba(255,102,146,0.15)]
                backdrop-blur-md
              "
            >
              <Icon
                icon="solar:close-circle-bold-duotone"
                className="text-[32px]"
              />
            </div>

            <div className="mb-1.5 flex items-center gap-2">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-error" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-error">
                Withdrawal Request #{declineRequestId || "—"}
              </span>
            </div>

            <DialogHeader className="text-left">
              <DialogTitle className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white">
                Decline withdrawal request?
              </DialogTitle>
            </DialogHeader>

            <p className="mt-2.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              Are you sure you want to decline the{" "}
              <span className="font-bold tabular-nums text-neutral-900 dark:text-white">
                {declineAmountFormatted}
              </span>{" "}
              withdrawal request from{" "}
              <span className="font-semibold text-neutral-900 dark:text-white">
                {declineFundraiserName}
              </span>
              ? Please add a note explaining the reason below.
            </p>

            {/* Fundraiser & Amount Summary Box */}
            <div className="mt-4 rounded-2xl border border-neutral-200/80 bg-white/70 text-sm dark:border-white/10 dark:bg-white/[0.04]">
              <div className="flex items-center justify-between gap-4 border-b border-neutral-200/70 px-4 py-3 dark:border-white/10">
                <span className="text-neutral-500 dark:text-neutral-400">
                  Fundraiser
                </span>
                <span className="truncate font-semibold text-neutral-900 dark:text-white">
                  {declineFundraiserName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="text-neutral-500 dark:text-neutral-400">
                  Requested Amount
                </span>
                <div className="flex items-center gap-2">
                  {declineMethod && (
                    <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600 dark:bg-white/10 dark:text-neutral-300">
                      {declineMethod}
                    </span>
                  )}
                  <strong className="text-base font-bold tabular-nums text-error">
                    {declineAmountFormatted}
                  </strong>
                </div>
              </div>
            </div>

            {/* Decline Reason Note Textarea */}
            <div className="mt-5">
              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  Decline Reason / Note <span className="text-error">*</span>
                </span>

                <textarea
                  value={declineNote}
                  onChange={(e) => {
                    setDeclineNote(e.target.value);
                    if (declineModalError) setDeclineModalError("");
                  }}
                  disabled={declining}
                  required
                  rows={3}
                  placeholder="Write a note explaining why this withdrawal request is being declined..."
                  className="
                    mt-2.5 w-full resize-y rounded-2xl
                    border border-neutral-300/70 dark:border-white/15
                    bg-white/60 dark:bg-white/5
                    px-4 py-3 text-sm
                    text-neutral-900 dark:text-white
                    placeholder:text-neutral-400
                    outline-none transition-all duration-200
                    focus:border-error/60 focus:ring-4 focus:ring-error/10
                  "
                />
              </label>
            </div>

            {declineModalError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-error/25 bg-error/10 px-3.5 py-2.5 text-xs sm:text-sm text-error"
              >
                {declineModalError}
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={declining}
                onClick={closeDeclineDialog}
                className="
                  h-11 flex-1 rounded-xl
                  border-neutral-300/60 dark:border-white/15
                  bg-white/40 dark:bg-white/5
                  text-neutral-700 dark:text-neutral-200
                  hover:bg-white/80 dark:hover:bg-white/10
                "
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={declining || !declineNote.trim()}
                onClick={() => void submitDecline()}
                className="
                  h-11 flex-[2] rounded-xl border-0
                  bg-error font-semibold text-white
                  shadow-[0_4px_20px_rgba(255,102,146,0.25)]
                  transition-all duration-200
                  hover:bg-error/90
                "
              >
                <Icon
                  icon={
                    declining
                      ? "svg-spinners:ring-resize"
                      : "solar:close-circle-bold"
                  }
                  className="mr-1.5 text-lg"
                />
                {declining ? "Declining..." : "Decline Withdrawal"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </CardBox>
  );
}