"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState, useEffect } from "react";
import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import { adminApi, dataFrom, fmtDate, idOf, nameOf, rowsFrom } from "./adminApi";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import { isDateInRange, type DateRangeKey } from "@/lib/dashboard/dateRanges";

const blank = { first_name: "", last_name: "", email: "", username: "", password: "", phone: "", image: "" };

function declineReasonOf(r: any) {
  const sources = [
    r,
    r?.fundraiser,
    r?.profile,
    r?.data,
    r?.__overview?.fundraiser,
    r?.__overview?.profile,
    r?.__overview,
  ];

  for (const source of sources) {
    if (!source || typeof source !== "object") {
      continue;
    }

    const reason =
      source?.decline_reason ??
      source?.declineReason;

    if (!reason) {
      continue;
    }

    if (typeof reason === "string") {
      return {
        message: reason,
        created_at: "",
        user_id: null,
      };
    }

    if (
      typeof reason === "object" &&
      String(reason?.message ?? "").trim()
    ) {
      return reason;
    }
  }

  return null;
}

function statusOf(r: any) {
  const rawStatus = String(
    r?.status ??
      r?.fundraiser_status ??
      r?.approval_status ??
      r?.fundraiser?.status ??
      r?.profile?.status ??
      r?.data?.status ??
      ""
  )
    .trim()
    .toLowerCase();

  if (
    rawStatus === "inactive" &&
    declineReasonOf(r)
  ) {
    return "declined";
  }

  return rawStatus || "pending";
}

function statusMatches(r: any, wanted: string) {
  const actual = statusOf(r);

  if (wanted === "all") return true;

  const groups: Record<string, string[]> = {
    pending: ["pending", "review", "submitted", "inactive"],
    approved: ["approved", "active"],
    declined: ["declined", "rejected", "denied"],
    trash: ["trash", "trashed"],
  };

  return (groups[wanted] ?? [wanted]).includes(actual);
}

function isTrashedStatus(status: string) { return status === "trash" || status === "trashed"; }

function deepValue(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") return undefined;
  for (const key of keys) if (input[key] !== undefined && input[key] !== null && input[key] !== "") return input[key];
  for (const value of Object.values(input)) if (value && typeof value === "object") { const found = deepValue(value, keys); if (found !== undefined) return found; }
  return undefined;
}

function createdCampaigns(r: any) {
  const value = r?.total_campaign_created ??
    r?.__campaign_count ??
    deepValue(r?.__overview, ["created_campaigns", "campaign_count", "campaigns_count", "total_campaigns", "campaigns"]) ??
    deepValue(r, ["created_campaigns", "campaign_count", "campaigns_count", "total_campaigns", "campaigns"]);

  return Number(Array.isArray(value) ? value.length : value ?? 0);
}

function joinedDate(r: any) {
  const sources = [r, r?.user, r?.fundraiser, r?.data, r?.__overview?.fundraiser, r?.__overview?.user, r?.__overview];
  const keys = ["user_registered", "registered_at", "registration_date", "registered_date", "joined_at", "joined_date", "date_created", "created_at"];
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const key of keys) {
      const value = source[key];
      if (value !== undefined && value !== null && String(value).trim()) return value;
    }
  }
  return undefined;
}

export default function AdminFundraiserManager() {
  const [busy, setBusy] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(0);

const [approveFundraiser, setApproveFundraiser] = useState<any | null>(null);
const [approving, setApproving] = useState(false);

const [rejectFundraiser, setRejectFundraiser] = useState<any | null>(null);
const [rejectReason, setRejectReason] = useState("");
const [rejecting, setRejecting] = useState(false);

  const [declineDetailsFundraiser, setDeclineDetailsFundraiser] = useState<any | null>(null);

  // SWR Key based on status and search query
  const swrKey = useMemo(() => ["admin_fundraisers", status, search], [status, search]);

  const { data: fetchedRows, error: swrError, isLoading, isValidating, mutate } = useSWR(
    swrKey,
    async ([_, currentStatus, currentSearch]) => {
      const makeQ = (fundraiserStatus?: string) => {
        const q = new URLSearchParams({
          page: "1",
          per_page: "100",
        });

        if (fundraiserStatus) {
          q.set("status", String(fundraiserStatus));
        }

        if (currentSearch && String(currentSearch).trim()) {
          q.set("search", String(currentSearch).trim());
        }

        return q;
      };

      const statusGroups: Record<string, string[]> = {
        pending: ["pending", "review", "submitted", "inactive"],
        approved: ["approved", "active"],
        declined: ["inactive", "declined", "rejected", "denied"],
        trash: ["trash", "trashed"],
      };

      if (currentStatus === "all") {
        return rowsFrom(await adminApi(`fundraisers/paginated?${makeQ().toString()}`));
      }

      const statuses = statusGroups[String(currentStatus)] ?? [String(currentStatus)];
      const results = await Promise.all(
        statuses.map(async (backendStatus) => {
          try {
            return rowsFrom(await adminApi(`fundraisers/paginated?${makeQ(backendStatus).toString()}`));
          } catch {
            return [];
          }
        })
      );

      const merged = results.flat();
      const byId = new Map<number, any>();

      for (const row of merged) {
        const id = idOf(row);
        if (id && !byId.has(id)) {
          byId.set(id, row);
        }
      }

      return Array.from(byId.values()).filter((row) => statusMatches(row, String(currentStatus)));
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const rows = fetchedRows || [];
  const loading = isLoading;
  const displayError = actionError || (swrError instanceof Error ? swrError.message : swrError ? "Unable to load fundraisers." : "");


async function action(r: any, actionName: string, reason?: string) {
  const id = idOf(r);
  setBusy(id);
  setActionError("");

  try {
    const d = await adminApi(`fundraiser/${id}/update-status`, {
      method: "POST",
      body: JSON.stringify({
        action: actionName,
        ...(reason ? { reason } : {}),
      }),
    });

    setNotice(d?.message || `Fundraiser ${actionName} action completed.`);

    await mutate();

    return true;
  } catch (e) {
    setActionError(
      e instanceof Error ? e.message : "Fundraiser action failed."
    );

    return false;
  } finally {
    setBusy(null);
  }
}

function approve(r: any) {
  setActionError("");
  setApproveFundraiser(r);
}

async function submitApprove() {
  if (!approveFundraiser || approving) return;

  setApproving(true);
  setActionError("");

  try {
    const success = await action(approveFundraiser, "approve");

    if (success) {
      setApproveFundraiser(null);
    }
  } finally {
    setApproving(false);
  }
}

function decline(r: any) {
  setRejectFundraiser(r);
  setRejectReason("");
  setActionError("");
}

async function submitReject() {
  if (!rejectFundraiser || rejecting) return;

  const reason = rejectReason.trim();

  if (!reason) {
    setActionError("Please enter a reason for rejecting this fundraiser.");
    return;
  }

  setRejecting(true);
  setActionError("");

  try {
    const success = await action(rejectFundraiser, "decline", reason);

    if (success) {
      setRejectFundraiser(null);
      setRejectReason("");
    }
  } finally {
    setRejecting(false);
  }
}

  async function create(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const d = await adminApi("fundraiser/create", { method: "POST", body: JSON.stringify(form) });
      setNotice(d?.message || "Fundraiser created successfully.");
      setOpen(false);
      setForm(blank);
      await mutate();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to create fundraiser.");
    }
  }

  async function beginEdit(r: any) {
    const id = idOf(r);
    setBusy(id);
    setActionError("");
    try {
      let source = r;
      try {
        source = dataFrom(await adminApi(`fundraiser/${id}/overview`));
      } catch {}
      source = source?.fundraiser ?? source;
      setEditingId(id);
      setForm({
        first_name: source?.first_name ?? r?.first_name ?? "",
        last_name: source?.last_name ?? r?.last_name ?? "",
        email: source?.email ?? source?.user_email ?? r?.email ?? r?.user_email ?? "",
        username: source?.username ?? source?.user_login ?? r?.username ?? r?.user_login ?? "",
        password: "",
        phone: source?.phone ?? r?.phone ?? "",
        image: String(source?.image?.id ?? source?.image_id ?? source?.image ?? r?.image_id ?? ""),
      });
      setEditOpen(true);
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const payload: any = { ...form };
      if (!payload.password) delete payload.password;
      if (payload.image) payload.image = Number(payload.image);
      else delete payload.image;
      const d = await adminApi(`fundraiser/${editingId}/update`, { method: "POST", body: JSON.stringify(payload) });
      setNotice(d?.message || "Fundraiser updated successfully.");
      setEditOpen(false);
      setForm(blank);
      await mutate();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to update fundraiser.");
    }
  }

  async function remove(r: any, permanent = false) {
    const id = idOf(r);
    if (!confirm(permanent ? "Permanently delete this fundraiser?" : "Move this fundraiser to trash?")) return;
    setBusy(id);
    try {
      const d = await adminApi(`fundraiser/${id}/delete`, {
        method: "DELETE",
        body: JSON.stringify({ delete_type: permanent ? "permanent" : "trash" }),
      });
      setNotice(d?.message || (permanent ? "Fundraiser permanently deleted." : "Fundraiser moved to trash."));
      await mutate();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(null);
    }
  }

  async function restore(r: any) {
    const id = idOf(r);
    setBusy(id);
    try {
      const d = await adminApi("fundraisers/bulk-action", {
        method: "POST",
        body: JSON.stringify({ ids: [id], action: "restore", is_permanent_delete: false }),
      });
      setNotice(d?.message || "Fundraiser restored.");
      await mutate();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Restore failed.");
    } finally {
      setBusy(null);
    }
  }

  async function emptyTrash() {
    if (!confirm("Permanently delete all trashed fundraisers?")) return;
    try {
      const d = await adminApi("fundraisers/empty-trash", {
        method: "POST",
        body: JSON.stringify({ is_permanent_delete: true }),
      });
      setNotice(d?.message || "Fundraiser trash emptied.");
      await mutate();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to empty trash.");
    }
  }

  const visibleRows = useMemo(() => {
    return rows.filter((r) => {
      if (!statusMatches(r, status)) {
        return false;
      }

      const raw = joinedDate(r);
      const d = raw ? new Date(raw) : null;

      if (startDate && (!d || d < new Date(`${startDate}T00:00:00`))) {
        return false;
      }

      if (endDate && (!d || d > new Date(`${endDate}T23:59:59`))) {
        return false;
      }

      if (raw && !isDateInRange(raw, dateRange)) {
        return false;
      }

      return true;
    });
  }, [rows, dateRange, status, startDate, endDate]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const totalFundraisers = visibleRows.length;
  const pageRows = visibleRows.slice((page - 1) * 10, page * 10);

  useEffect(() => {
    setPage(1);
  }, [status, search, dateRange, startDate, endDate]);

  const formFields = [
    ["first_name", "First name", true],
    ["last_name", "Last name", false],
    ["email", "Email", true],
    ["username", "Username", true],
    ["password", "Password", false],
    ["phone", "Phone", false],
    ["image", "Image / Avatar Media ID", false],
  ] as const;

  const formMarkup = (submitLabel: string, submit: (e: FormEvent) => void) => (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {formFields.map(([k, l, req]) => (
        <label key={k} className="text-sm">
          {l}
          <input
            required={req}
            type={k === "password" ? "password" : k === "email" ? "email" : "text"}
            value={form[k as keyof typeof form]}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
          />
        </label>
      ))}
      <div className="sm:col-span-2 flex justify-end">
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );

  const pageIds = pageRows
    .map((r: any) => idOf(r))
    .filter((id: number) => id > 0);

  const allSelected =
    pageIds.length > 0 &&
    pageIds.every((id: number) => selected.includes(id));

  function toggleSelected(id: number) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id]
    );
  }

  function toggleAllSelected() {
    setSelected((current) => {
      if (allSelected) {
        return current.filter((id) => !pageIds.includes(id));
      }

      return Array.from(new Set([...current, ...pageIds]));
    });
  }

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Fundraisers</h5>
            {isValidating && <span className="text-xs text-primary animate-pulse">Syncing...</span>}
          </div>
          <p className="mt-1 text-sm text-darklink">Fundraiser details, created campaigns, approval status and joined date.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={emptyTrash}>
            <Icon icon="solar:trash-bin-trash-line-duotone" /> Empty trash
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Icon icon="solar:user-plus-rounded-line-duotone" /> Create Fundraiser
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create Fundraiser</DialogTitle>
              </DialogHeader>
              {formMarkup("Create fundraiser", create)}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_180px_200px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search fundraisers"
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3"
        >
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="declined">Declined</option>
          <option value="trash">Trash</option>
        </select>
        <DatePresetSelect
          value={dateRange}
          onChange={setDateRange}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={setStartDate}
          onEndDateChange={setEndDate}
        />
      </div>

      {(status !== "all" || search.trim() || dateRange !== "all" || startDate || endDate) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>

          {status !== "all" && (
            <button
              type="button"
              onClick={() => setStatus("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Status: {status} ×
            </button>
          )}

          {search.trim() && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Search: {search.trim()} ×
            </button>
          )}

          {dateRange !== "all" && (
            <button
              type="button"
              onClick={() => {
                setDateRange("all");
                setStartDate("");
                setEndDate("");
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Date: {dateRange.replaceAll("_", " ")} ×
            </button>
          )}

          {(startDate || endDate) && dateRange === "all" && (
            <button
              type="button"
              onClick={() => {
                setStartDate("");
                setEndDate("");
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Date range: {startDate || "…"} – {endDate || "…"} ×
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setStatus("all");
              setSearch("");
              setDateRange("all");
              setStartDate("");
              setEndDate("");
              setPage(1);
            }}
            className="text-xs font-medium text-primary hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      {notice && <div className="mt-4 rounded-md bg-lightsuccess px-4 py-3 text-sm text-success">{notice}</div>}
      {displayError && <div className="mt-4 rounded-md bg-lighterror px-4 py-3 text-sm text-error">{displayError}</div>}

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="admin-fundraisers-table"
          columns={[
            "Select",
            "Fundraiser Details",
            "Created Campaigns",
            "Status",
            "Joined Date",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-4 overflow-x-auto">
        <Table className="admin-fundraisers-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={toggleAllSelected}
                  aria-label="Select all fundraisers on this page"
                />
              </TableHead>

              <TableHead>Fundraiser Details</TableHead>
              <TableHead>Created Campaigns</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined Date</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  Loading fundraisers…
                </TableCell>
              </TableRow>
            ) : visibleRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-darklink">
                  No fundraisers found. If this account has fundraisers, verify the logged-in admin JWT is valid.
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((r) => {
                const id = idOf(r);
                const st = statusOf(r);

                const pending = [
                  "pending",
                  "review",
                  "submitted",
                  "inactive",
                ].includes(st);

                const declineReason = declineReasonOf(r);

                return (
                  <TableRow key={id}>
                    <TableCell>
                      <Checkbox
                        checked={selected.includes(id)}
                        onCheckedChange={() => toggleSelected(id)}
                        aria-label={`Select fundraiser ${id}`}
                      />
                    </TableCell>

                    <TableCell>
                      <Link href={`/dashboard/fundraisers/${id}`} className="font-medium hover:text-primary">
                        {nameOf(r) || `Fundraiser #${id}`}
                      </Link>
                      <div className="text-xs text-darklink">
                        {r.email || r.user_email || "—"}{r.phone ? ` · ${r.phone}` : ""}
                      </div>
                    </TableCell>

                    <TableCell>{createdCampaigns(r)}</TableCell>

                    <TableCell>
                      {pending ? (
                        <div className="flex items-center gap-2">
                          <Badge variant="lightWarning">{st}</Badge>

                          <Button
                            size="sm"
                            variant="outline"
                            className="text-success"
                            disabled={busy === id}
                            onClick={() => approve(r)}
                            title="Approve"
                          >
                            <Icon icon="solar:check-circle-bold" />
                          </Button>

                          <Button
                            size="sm"
                            variant="outline"
                            className="text-error"
                            disabled={busy === id}
                            onClick={() => decline(r)}
                            title="Decline"
                          >
                            <Icon icon="solar:close-circle-bold" />
                          </Button>
                        </div>
                      ) : st === "declined" ? (
                        <div className="flex items-center gap-2">
                          <Badge variant="lightError">Declined</Badge>

                          {declineReason && (
                            <button
                              type="button"
                              onClick={() => setDeclineDetailsFundraiser(r)}
                              className="inline-flex items-center"
                              title="View decline reason"
                              aria-label="View decline reason"
                            >
                              <Icon icon="solar:info-circle-line-duotone" className="text-lg" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <Badge
                          variant={
                            st === "approved" || st === "active"
                              ? "lightSuccess"
                              : isTrashedStatus(st)
                                ? "lightError"
                                : "lightPrimary"
                          }
                        >
                          {st}
                        </Badge>
                      )}
                    </TableCell>

                    <TableCell>{fmtDate(joinedDate(r))}</TableCell>

                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="sm" disabled={busy === id}>
                            <Icon icon="solar:menu-dots-bold" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onClick={() => beginEdit(r)}>
                            <Icon icon="solar:pen-2-line-duotone" /> Edit / Update
                          </DropdownMenuItem>

                          {pending && (
                            <>
                              <DropdownMenuItem onClick={() => approve(r)}>
                                <Icon icon="solar:check-circle-line-duotone" />
                                Approve
                              </DropdownMenuItem>

                              <DropdownMenuItem onClick={() => decline(r)}>
                                <Icon icon="solar:close-circle-line-duotone" />
                                Decline
                              </DropdownMenuItem>
                            </>
                          )}

                          <DropdownMenuSeparator />
                          {isTrashedStatus(st) ? (
                            <>
                              <DropdownMenuItem onClick={() => restore(r)}>
                                <Icon icon="solar:restart-line-duotone" /> Restore
                              </DropdownMenuItem>
                              <DropdownMenuItem className="text-error" onClick={() => remove(r, true)}>
                                Delete permanently
                              </DropdownMenuItem>
                            </>
                          ) : (
                            <DropdownMenuItem className="text-error" onClick={() => remove(r, false)}>
                              Move to trash
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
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
        totalRecords={totalFundraisers}
        pageSize={10}
        recordLabel="fundraisers"
        onPageChange={setPage}
      />

{/* Approval confirmation dialog */}
<Dialog
  open={Boolean(approveFundraiser)}
  onOpenChange={(isOpen) => {
    if (!isOpen && !approving) {
      setApproveFundraiser(null);
      setActionError("");
    }
  }}
>
  <DialogContent
    className="
      w-[calc(100%-2rem)] max-w-[460px]
      max-h-[90dvh] overflow-y-auto
      rounded-[28px]
      border border-white/50 dark:border-white/15
      bg-white/[0.65] dark:bg-neutral-900/[0.65]
      backdrop-blur-2xl
      shadow-[0_20px_80px_rgba(0,0,0,0.15)]
      p-0 gap-0
    "
  >
    {/* Ambient branding glow */}
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
      <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary/15 blur-[80px]" />
      <div className="absolute -bottom-24 -left-20 h-48 w-48 rounded-full bg-primary/5 blur-[70px]" />
    </div>

    <div className="relative p-6 sm:p-7">
      {/* Approval icon */}
      <div
        className="
          mb-6 flex h-16 w-16 items-center justify-center
          rounded-2xl border border-primary/25
          bg-primary/10 text-primary
          shadow-[0_0_25px_rgba(1,161,75,0.15)]
          backdrop-blur-md
        "
      >
        <Icon
          icon="solar:check-circle-bold-duotone"
          className="text-[36px]"
        />
      </div>

      {/* Section label */}
      <div className="mb-2 flex items-center gap-2">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />

        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
          Fundraiser Management
        </span>
      </div>

      <DialogHeader className="text-left">
        <DialogTitle className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white">
          Approve fundraiser?
        </DialogTitle>
      </DialogHeader>

      <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
        You are about to approve{" "}
        <span className="font-semibold text-neutral-900 dark:text-white">
          {approveFundraiser
            ? nameOf(approveFundraiser) || "this fundraiser"
            : "this fundraiser"}
        </span>
        . Please confirm to continue.
      </p>

      {/* Information panel */}
      <div
        className="
          mt-6 flex items-start gap-3 rounded-2xl
          border border-primary/20
          bg-primary/[0.06] p-4
          backdrop-blur-md
        "
      >
        <Icon
          icon="solar:shield-check-bold-duotone"
          className="mt-0.5 shrink-0 text-xl text-primary"
        />

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          This action will update the fundraiser's
          approval status.
        </p>
      </div>

      {/* Error message */}
      {actionError && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-error/20 bg-error/10 p-3 text-sm text-error"
        >
          {actionError}
        </div>
      )}

      {/* Action buttons */}
      <div className="mt-7 flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={approving}
          onClick={() => {
            setApproveFundraiser(null);
            setActionError("");
          }}
          className="
            h-12 flex-1 rounded-xl
            border-neutral-300/50 dark:border-white/15
            bg-white/30 dark:bg-white/5
            text-neutral-700 dark:text-neutral-200
            backdrop-blur-md
            transition-all duration-300
            hover:bg-white/70 dark:hover:bg-white/10
          "
        >
          Cancel
        </Button>

        <Button
          type="button"
          disabled={approving}
          onClick={() => void submitApprove()}
          className="
            h-12 flex-[2] rounded-xl border-0
            bg-primary font-semibold text-white
            shadow-[0_4px_20px_rgba(1,161,75,0.25)]
            transition-all duration-300
            hover:bg-primary/90
            hover:-translate-y-0.5
            hover:shadow-[0_6px_30px_rgba(1,161,75,0.4)]
            active:scale-[0.98]
          "
        >
          <Icon
            icon={
              approving
                ? "svg-spinners:ring-resize"
                : "solar:check-circle-bold"
            }
            className="mr-2 text-lg"
          />

          {approving ? "Approving..." : "Approve Fundraiser"}
        </Button>
      </div>
    </div>
  </DialogContent>
</Dialog>

     
{/* Decline confirmation dialog */}
<Dialog
  open={Boolean(rejectFundraiser)}
  onOpenChange={(isOpen) => {
    if (!isOpen && !rejecting) {
      setRejectFundraiser(null);
      setRejectReason("");
      setActionError("");
    }
  }}
>
  <DialogContent
    className="
      w-[calc(100%-2rem)] max-w-[460px]
      max-h-[90dvh] overflow-y-auto
      rounded-[28px]
      border border-white/50 dark:border-white/15
      bg-white/[0.65] dark:bg-neutral-900/[0.65]
      backdrop-blur-2xl
      shadow-[0_20px_80px_rgba(0,0,0,0.15)]
      p-0 gap-0
    "
  >
    {/* Ambient branding glow */}
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
      <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-error/15 blur-[80px]" />
      <div className="absolute -bottom-24 -left-20 h-48 w-48 rounded-full bg-error/5 blur-[70px]" />
    </div>

    <div className="relative p-6 sm:p-7">
      {/* Decline icon */}
      <div
        className="
          mb-6 flex h-16 w-16 items-center justify-center
          rounded-2xl border border-error/25
          bg-error/10 text-error
          shadow-[0_0_25px_rgba(255,102,146,0.15)]
          backdrop-blur-md
        "
      >
        <Icon
          icon="solar:close-circle-bold-duotone"
          className="text-[36px]"
        />
      </div>

      {/* Section label */}
      <div className="mb-2 flex items-center gap-2">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-error" />

        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-error">
          Fundraiser Management
        </span>
      </div>

      <DialogHeader className="text-left">
        <DialogTitle className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white">
          Decline fundraiser?
        </DialogTitle>
      </DialogHeader>

      <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
        You are about to decline{" "}
        <span className="font-semibold text-neutral-900 dark:text-white">
          {rejectFundraiser
            ? nameOf(rejectFundraiser) || "this fundraiser"
            : "this fundraiser"}
        </span>
        . Please provide a reason below.
      </p>

      {/* Decline reason */}
      <div className="mt-6">
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
            Reason for declining{" "}
            <span className="text-error">*</span>
          </span>

          <textarea
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            disabled={rejecting}
            required
            rows={3}
            placeholder="Enter your reason here..."
            className="
              mt-3 w-full resize-y rounded-2xl
              border border-neutral-300/50
              dark:border-white/15
              bg-white/30 dark:bg-white/5
              px-4 py-3 text-sm
              text-neutral-900 dark:text-white
              placeholder:text-neutral-400
              outline-none backdrop-blur-md
              transition-all duration-300
              focus:border-error/50
              focus:ring-4 focus:ring-error/10
            "
          />
        </label>
      </div>

      {/* Information panel */}
      <div
        className="
          mt-4 flex items-start gap-3 rounded-2xl
          border border-error/20
          bg-error/[0.06] p-4
          backdrop-blur-md
        "
      >
        <Icon
          icon="solar:danger-triangle-bold-duotone"
          className="mt-0.5 shrink-0 text-xl text-error"
        />

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          Once declined, this fundraiser will not be live
          and will not be able to participate in fundraising
          campaigns.
        </p>
      </div>

      {/* Error message */}
      {actionError && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-error/20 bg-error/10 p-3 text-sm text-error"
        >
          {actionError}
        </div>
      )}

      {/* Action buttons */}
      <div className="mt-7 flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={rejecting}
          onClick={() => {
            setRejectFundraiser(null);
            setRejectReason("");
            setActionError("");
          }}
          className="
            h-12 flex-1 rounded-xl
            border-neutral-300/50 dark:border-white/15
            bg-white/30 dark:bg-white/5
            text-neutral-700 dark:text-neutral-200
            backdrop-blur-md
            transition-all duration-300
            hover:bg-white/70 dark:hover:bg-white/10
          "
        >
          Cancel
        </Button>

        <Button
          type="button"
          disabled={rejecting || !rejectReason.trim()}
          onClick={() => void submitReject()}
          className="
            h-12 flex-[2] rounded-xl border-0
            bg-error font-semibold text-white
            shadow-[0_4px_20px_rgba(255,102,146,0.25)]
            transition-all duration-300
            hover:bg-error/90
            hover:-translate-y-0.5
            hover:shadow-[0_6px_30px_rgba(255,102,146,0.4)]
            active:scale-[0.98]
          "
        >
          <Icon
            icon={
              rejecting
                ? "svg-spinners:ring-resize"
                : "solar:close-circle-bold"
            }
            className="mr-2 text-lg"
          />

          {rejecting ? "Declining..." : "Decline Fundraiser"}
        </Button>
      </div>
    </div>
  </DialogContent>
</Dialog>

      <Dialog
        open={Boolean(declineDetailsFundraiser)}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setDeclineDetailsFundraiser(null);
          }
        }}
      >
        <DialogContent className="max-w-[820px] gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-ld px-6 py-5">
            <DialogTitle className="text-xl font-medium">Declined fundraiser</DialogTitle>
          </DialogHeader>

          <div className="bg-lightgray px-6 py-6 dark:bg-darkgray">
            <p className="text-lg font-medium">Reason</p>

            <div className="mt-3 min-h-[90px] rounded-md border border-ld bg-white px-4 py-3 text-base leading-7 dark:bg-dark">
              {declineDetailsFundraiser
                ? declineReasonOf(declineDetailsFundraiser)?.message || "No reason provided."
                : "No reason provided."}
            </div>

            {declineDetailsFundraiser && declineReasonOf(declineDetailsFundraiser)?.created_at && (
              <p className="mt-3 text-sm text-darklink">
                Declined on {String(declineReasonOf(declineDetailsFundraiser)?.created_at)}
              </p>
            )}
          </div>

          <div className="flex justify-end border-t border-ld bg-white px-6 py-5 dark:bg-dark">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeclineDetailsFundraiser(null)}
            >
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </CardBox>
  );
}