"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Icon } from "@iconify/react";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { adminApi, fmtDate } from "./adminApi";

type StaleRecordRow = {
  id: number;
  table_name: string;
  table_label: string;
  pk_column: string;
  record_id: string;
  record_label?: string | null;
  record_status?: string | null;
  record_snapshot?: string | null;
  snapshot?: Record<string, unknown> | string | null;
  last_updated_at?: string | null;
  last_synced_at?: string | null;
  detected_at?: string | null;
  last_checked_at?: string | null;
};

type TableCountSummary = {
  table_name: string;
  table_label: string;
  count: number;
};

type VerifyState = {
  state: "missing_in_wp" | "exists_in_wp" | "manual_check" | "checking";
  detail: string;
};

type DeleteTargetItem = {
  table_name: string;
  table_label?: string;
  record_id: string;
  record_label?: string | null;
};

type PendingDeleteState =
  | {
      mode: "items";
      items: DeleteTargetItem[];
    }
  | {
      mode: "table";
      table_name: string;
      table_label: string;
      count: number;
    };

const TABLE_ICONS: Record<string, string> = {
  campaigns: "solar:flag-2-line-duotone",
  donations: "solar:hand-money-line-duotone",
  donors: "solar:users-group-rounded-line-duotone",
  fundraisers: "solar:user-heart-rounded-line-duotone",
  withdrawal_requests: "solar:card-transfer-line-duotone",
  fundraiser_wallets: "solar:wallet-money-line-duotone",
  campaign_updates: "solar:document-add-line-duotone",
  users: "solar:user-id-line-duotone",
  fundraiser_kyc: "solar:shield-user-line-duotone",
  activities: "solar:history-line-duotone",
};

function compositeKey(row: { table_name: string; record_id: string }): string {
  return `${row.table_name}:${row.record_id}`;
}

function parsePairKey(key: string): { table_name: string; record_id: string } {
  const idx = key.indexOf(":");
  return {
    table_name: key.slice(0, idx),
    record_id: key.slice(idx + 1),
  };
}

function VerificationBadge({ info }: { info?: VerifyState }) {
  if (!info) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Unverified
      </span>
    );
  }

  if (info.state === "checking") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300">
        <Icon icon="solar:refresh-line-duotone" className="animate-spin text-sm" />
        Checking WP…
      </span>
    );
  }

  if (info.state === "missing_in_wp") {
    return (
      <span
        title={info.detail}
        className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
      >
        <Icon icon="solar:trash-bin-minimalistic-outline" className="text-sm" />
        Deleted in WP
      </span>
    );
  }

  if (info.state === "exists_in_wp") {
    return (
      <span
        title={info.detail}
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
      >
        <Icon icon="solar:check-circle-outline" className="text-sm" />
        {info.detail}
      </span>
    );
  }

  return (
    <span
      title={info.detail}
      className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
    >
      <Icon icon="solar:info-circle-outline" className="text-sm" />
      {info.detail}
    </span>
  );
}

export default function AdminStaleRecordsManager() {
  const [tableFilter, setTableFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [collapsedTables, setCollapsedTables] = useState<Record<string, boolean>>({});
  const [verifyMap, setVerifyMap] = useState<Record<string, VerifyState>>({});
  const [inspecting, setInspecting] = useState<StaleRecordRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteState | null>(null);
  const [modalError, setModalError] = useState("");
  const [busyAction, setBusyAction] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const {
    data: payload,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR(
    ["admin_d1_stale_records", tableFilter] as const,
    async ([, currentTable]) => {
      const qs = new URLSearchParams();
      if (currentTable !== "all") qs.set("table", currentTable);
      return adminApi(
        `d1-stale-records${qs.toString() ? `?${qs.toString()}` : ""}`
      );
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 15000,
      keepPreviousData: true,
    }
  );

  const allRows: StaleRecordRow[] = Array.isArray(payload?.data)
    ? payload.data
    : [];
  const summaryTables: TableCountSummary[] = Array.isArray(
    payload?.summary?.tables
  )
    ? payload.summary.tables
    : [];
  const totalStale = Number(payload?.summary?.total_stale ?? allRows.length);
  const affectedTables = Number(
    payload?.summary?.affected_tables ?? summaryTables.length
  );
  const lastCheckedAt = payload?.summary?.last_checked_at ?? null;

  const rowLookup = useMemo(() => {
    const map = new Map<string, StaleRecordRow>();
    for (const r of allRows) {
      map.set(compositeKey(r), r);
    }
    return map;
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((row) => {
      const hay = [
        row.table_name,
        row.table_label,
        row.record_id,
        row.record_label,
        row.record_status,
        row.last_updated_at,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allRows, search]);

  const groupedByTable = useMemo(() => {
    const map = new Map<
      string,
      {
        table_name: string;
        table_label: string;
        pk_column: string;
        rows: StaleRecordRow[];
      }
    >();

    for (const row of filteredRows) {
      let group = map.get(row.table_name);
      if (!group) {
        group = {
          table_name: row.table_name,
          table_label: row.table_label || row.table_name,
          pk_column: row.pk_column || "id",
          rows: [],
        };
        map.set(row.table_name, group);
      }
      group.rows.push(row);
    }

    return Array.from(map.values());
  }, [filteredRows]);

  const selectedSet = useMemo(() => new Set(selectedKeys), [selectedKeys]);

  const toggleSingle = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleTableGroup = (rows: StaleRecordRow[]) => {
    const groupKeys = rows.map(compositeKey);
    const allGroupSelected =
      groupKeys.length > 0 && groupKeys.every((k) => selectedSet.has(k));

    setSelectedKeys((prev) => {
      if (allGroupSelected) {
        const remove = new Set(groupKeys);
        return prev.filter((k) => !remove.has(k));
      }
      return Array.from(new Set([...prev, ...groupKeys]));
    });
  };

  function requestDeleteRows(items: DeleteTargetItem[]) {
    if (items.length === 0 || busyAction) return;
    setModalError("");
    setPendingDelete({ mode: "items", items });
  }

  function requestDeleteSelected() {
    if (selectedKeys.length === 0 || busyAction) return;
    const items: DeleteTargetItem[] = selectedKeys.map((key) => {
      const existing = rowLookup.get(key);
      if (existing) {
        return {
          table_name: existing.table_name,
          table_label: existing.table_label,
          record_id: existing.record_id,
          record_label: existing.record_label,
        };
      }
      return parsePairKey(key);
    });
    requestDeleteRows(items);
  }

  function requestDeleteWholeTable(
    tableName: string,
    tableLabel: string,
    count: number
  ) {
    if (busyAction || count <= 0) return;
    setModalError("");
    setPendingDelete({
      mode: "table",
      table_name: tableName,
      table_label: tableLabel,
      count,
    });
  }

  async function confirmPendingDelete() {
    if (!pendingDelete || busyAction) return;

    setBusyAction(true);
    setActionError("");
    setModalError("");
    setNotice("");

    try {
      if (pendingDelete.mode === "items") {
        const payloadItems = pendingDelete.items.map((item) => ({
          table_name: item.table_name,
          record_id: item.record_id,
        }));

        const res: any = await adminApi("d1-stale-records/delete", {
          method: "POST",
          body: JSON.stringify({ items: payloadItems }),
        });

        const removedSet = new Set(payloadItems.map(compositeKey));
        setSelectedKeys((prev) => prev.filter((k) => !removedSet.has(k)));
        if (inspecting && removedSet.has(compositeKey(inspecting))) {
          setInspecting(null);
        }
        setNotice(res?.message || "Deleted stale D1 records.");
      } else {
        const res: any = await adminApi("d1-stale-records/delete", {
          method: "POST",
          body: JSON.stringify({
            table_name: pendingDelete.table_name,
            delete_all_in_table: true,
          }),
        });

        setSelectedKeys((prev) =>
          prev.filter((k) => !k.startsWith(`${pendingDelete.table_name}:`))
        );
        if (
          inspecting &&
          inspecting.table_name === pendingDelete.table_name
        ) {
          setInspecting(null);
        }
        setNotice(
          res?.message ||
            `Cleared stale records in ${pendingDelete.table_label}.`
        );
      }

      setPendingDelete(null);
      await mutate();
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Unable to delete D1 records.";
      setModalError(msg);
      setActionError(msg);
    } finally {
      setBusyAction(false);
    }
  }

  async function verifyItems(items: { table_name: string; record_id: string }[]) {
    if (items.length === 0) return;
    setActionError("");

    const batch = items.slice(0, 25);
    setVerifyMap((prev) => {
      const next = { ...prev };
      for (const item of batch) {
        next[compositeKey(item)] = { state: "checking", detail: "Checking…" };
      }
      return next;
    });

    try {
      const res: any = await adminApi("d1-stale-records/verify", {
        method: "POST",
        body: JSON.stringify({ items: batch }),
      });

      if (res?.results && typeof res.results === "object") {
        setVerifyMap((prev) => ({ ...prev, ...res.results }));
      }
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to verify with WordPress."
      );
    }
  }

  async function dismissItems(items: { table_name: string; record_id: string }[]) {
    if (items.length === 0 || busyAction) return;
    setBusyAction(true);
    setActionError("");
    setNotice("");

    try {
      const res: any = await adminApi("d1-stale-records/dismiss", {
        method: "POST",
        body: JSON.stringify({ items }),
      });
      const removedSet = new Set(items.map(compositeKey));
      setSelectedKeys((prev) => prev.filter((k) => !removedSet.has(k)));
      if (inspecting && removedSet.has(compositeKey(inspecting))) {
        setInspecting(null);
      }
      setNotice(res?.message || "Dismissed report entries.");
      await mutate();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to dismiss entries."
      );
    } finally {
      setBusyAction(false);
    }
  }

  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load D1 stale record report."
        : "");

  const singleDeleteItem =
    pendingDelete?.mode === "items" && pendingDelete.items.length === 1
      ? pendingDelete.items[0]
      : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <CardBox className="w-full !max-w-none">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-semibold">
                D1 Stale Records Audit
              </h2>
              {isValidating && (
                <span className="text-xs text-primary animate-pulse">
                  Syncing…
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-darklink">
              Review D1 edge records missing from the latest WordPress sync,
              grouped by table, before deleting them from D1.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedKeys.length > 0 && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction}
                  onClick={() =>
                    void verifyItems(selectedKeys.map(parsePairKey))
                  }
                >
                  <Icon icon="solar:shield-check-line-duotone" />
                  Verify Selected ({Math.min(25, selectedKeys.length)})
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction}
                  onClick={() =>
                    void dismissItems(selectedKeys.map(parsePairKey))
                  }
                >
                  <Icon icon="solar:eye-closed-line-duotone" />
                  Dismiss ({selectedKeys.length})
                </Button>

                <Button
                  type="button"
                  className="bg-error text-white hover:bg-error/90"
                  disabled={busyAction}
                  onClick={requestDeleteSelected}
                >
                  <Icon icon="solar:trash-bin-trash-line-duotone" />
                  Delete Selected ({selectedKeys.length})
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="outline"
              disabled={isValidating || busyAction}
              onClick={() => void mutate()}
            >
              <Icon
                icon="solar:refresh-line-duotone"
                className={isValidating ? "animate-spin" : ""}
              />
              Refresh
            </Button>
          </div>
        </div>

        {/* KPI Summary Cards */}
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-ld bg-white/60 p-4 dark:bg-white/5">
            <p className="text-xs font-medium uppercase tracking-wider text-darklink">
              Stale Records
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {isLoading ? "…" : totalStale.toLocaleString()}
            </p>
          </div>

          <div className="rounded-xl border border-ld bg-white/60 p-4 dark:bg-white/5">
            <p className="text-xs font-medium uppercase tracking-wider text-darklink">
              Affected D1 Tables
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {isLoading ? "…" : affectedTables.toLocaleString()}
            </p>
          </div>

          <div className="rounded-xl border border-ld bg-white/60 p-4 dark:bg-white/5">
            <p className="text-xs font-medium uppercase tracking-wider text-darklink">
              Selected Records
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-primary">
              {selectedKeys.length.toLocaleString()}
            </p>
          </div>

          <div className="rounded-xl border border-ld bg-white/60 p-4 dark:bg-white/5">
            <p className="text-xs font-medium uppercase tracking-wider text-darklink">
              Last Worker Audit
            </p>
            <p className="mt-2 text-base font-semibold">
              {lastCheckedAt ? fmtDate(lastCheckedAt) : "No audit entries"}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_260px]">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by record ID, summary, status or table name…"
            className="rounded-md border border-ld bg-transparent px-3 py-2.5 text-sm outline-none"
          />

          <select
            value={tableFilter}
            onChange={(e) => {
              setTableFilter(e.target.value);
              setSelectedKeys([]);
            }}
            className="rounded-md border border-ld bg-transparent px-3 py-2.5 text-sm outline-none"
          >
            <option value="all">All D1 Tables ({totalStale})</option>
            {summaryTables.map((t) => (
              <option key={t.table_name} value={t.table_name}>
                {t.table_label} ({t.count})
              </option>
            ))}
          </select>
        </div>

        {notice && (
          <div className="mt-4 rounded-md border border-success/30 bg-lightsuccess px-4 py-3 text-sm text-success">
            {notice}
          </div>
        )}

        {displayError && (
          <div className="mt-4 rounded-md border border-error/30 bg-lighterror px-4 py-3 text-sm text-error">
            {displayError}
          </div>
        )}
      </CardBox>

      {/* Grouped By Table Sections */}
      {isLoading ? (
        <CardBox>
          <p className="py-12 text-center text-darklink">
            Loading D1 stale record report…
          </p>
        </CardBox>
      ) : groupedByTable.length === 0 ? (
        <CardBox>
          <div className="py-12 text-center">
            <Icon
              icon="solar:check-circle-line-duotone"
              className="mx-auto text-4xl text-success"
            />
            <h3 className="mt-3 text-base font-semibold">
              D1 is clean — no stale records found
            </h3>
            <p className="mt-1 text-sm text-darklink">
              Any record deleted in WordPress or MySQL will appear here after
              the next sync pass.
            </p>
          </div>
        </CardBox>
      ) : (
        groupedByTable.map((group) => {
          const isCollapsed = Boolean(collapsedTables[group.table_name]);
          const groupKeys = group.rows.map(compositeKey);
          const selectedInGroup = groupKeys.filter((k) =>
            selectedSet.has(k)
          ).length;
          const allGroupSelected =
            groupKeys.length > 0 && selectedInGroup === groupKeys.length;
          const icon =
            TABLE_ICONS[group.table_name] || "solar:database-line-duotone";

          return (
            <CardBox
              key={group.table_name}
              className="w-full !max-w-none overflow-hidden"
            >
              <div className="flex flex-col gap-3 border-b border-ld pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedTables((prev) => ({
                        ...prev,
                        [group.table_name]: !isCollapsed,
                      }))
                    }
                    className="flex items-center gap-2.5 text-left"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-lightprimary text-primary">
                      <Icon icon={icon} height={20} />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold">
                          {group.table_label}
                        </h3>
                        <code className="rounded bg-lightgray px-2 py-0.5 text-xs text-darklink dark:bg-white/10 dark:text-gray-300">
                          {group.table_name}
                        </code>
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                          {group.rows.length} stale
                        </span>
                      </div>
                      <p className="text-xs text-darklink">
                        Primary key: <code>{group.pk_column}</code>
                        {selectedInGroup > 0
                          ? ` · ${selectedInGroup} selected`
                          : ""}
                      </p>
                    </div>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyAction}
                    onClick={() =>
                      void verifyItems(
                        group.rows.slice(0, 25).map((r) => ({
                          table_name: r.table_name,
                          record_id: r.record_id,
                        }))
                      )
                    }
                  >
                    <Icon icon="solar:shield-check-line-duotone" />
                    Verify Table in WP
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-error"
                    disabled={busyAction}
                    onClick={() =>
                      requestDeleteWholeTable(
                        group.table_name,
                        group.table_label,
                        group.rows.length
                      )
                    }
                  >
                    <Icon icon="solar:trash-bin-trash-line-duotone" />
                    Delete All in Table ({group.rows.length})
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setCollapsedTables((prev) => ({
                        ...prev,
                        [group.table_name]: !isCollapsed,
                      }))
                    }
                  >
                    <Icon
                      icon={
                        isCollapsed
                          ? "solar:alt-arrow-down-linear"
                          : "solar:alt-arrow-up-linear"
                      }
                    />
                  </Button>
                </div>
              </div>

              {!isCollapsed && (
                <div className="mt-4 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            checked={allGroupSelected}
                            onCheckedChange={() => toggleTableGroup(group.rows)}
                            aria-label={`Select all stale rows in ${group.table_name}`}
                          />
                        </TableHead>
                        <TableHead>Record ID</TableHead>
                        <TableHead>Record Summary</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Record Last Update</TableHead>
                        <TableHead>Last Synced</TableHead>
                        <TableHead>WP Check</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>

                    <TableBody>
                      {group.rows.map((row) => {
                        const key = compositeKey(row);
                        const verifyInfo = verifyMap[key];

                        return (
                          <TableRow key={key}>
                            <TableCell>
                              <Checkbox
                                checked={selectedSet.has(key)}
                                onCheckedChange={() => toggleSingle(key)}
                                aria-label={`Select ${row.table_name} #${row.record_id}`}
                              />
                            </TableCell>

                            <TableCell className="font-medium tabular-nums whitespace-nowrap">
                              #{row.record_id}
                            </TableCell>

                            <TableCell className="max-w-md">
                              <button
                                type="button"
                                onClick={() => setInspecting(row)}
                                className="truncate text-left font-medium hover:text-primary hover:underline"
                              >
                                {row.record_label ||
                                  `${row.table_name} #${row.record_id}`}
                              </button>
                            </TableCell>

                            <TableCell>
                              {row.record_status ? (
                                <span className="inline-flex rounded-md border border-ld bg-lightgray/60 px-2 py-0.5 text-xs font-medium capitalize dark:bg-white/10">
                                  {row.record_status}
                                </span>
                              ) : (
                                "—"
                              )}
                            </TableCell>

                            <TableCell className="whitespace-nowrap text-sm">
                              {row.last_updated_at
                                ? fmtDate(row.last_updated_at)
                                : "—"}
                            </TableCell>

                            <TableCell className="whitespace-nowrap text-sm text-darklink">
                              {row.last_synced_at
                                ? fmtDate(row.last_synced_at)
                                : "—"}
                            </TableCell>

                            <TableCell>
                              <VerificationBadge info={verifyInfo} />
                            </TableCell>

                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setInspecting(row)}
                                >
                                  Inspect
                                </Button>

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busyAction}
                                  onClick={() =>
                                    void verifyItems([
                                      {
                                        table_name: row.table_name,
                                        record_id: row.record_id,
                                      },
                                    ])
                                  }
                                >
                                  Verify
                                </Button>

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="text-error"
                                  disabled={busyAction}
                                  onClick={() =>
                                    requestDeleteRows([
                                      {
                                        table_name: row.table_name,
                                        table_label: row.table_label,
                                        record_id: row.record_id,
                                        record_label: row.record_label,
                                      },
                                    ])
                                  }
                                >
                                  Delete
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardBox>
          );
        })
      )}

      {/* Snapshot Inspector Modal */}
      <Dialog
        open={Boolean(inspecting)}
        onOpenChange={(open) => {
          if (!open) setInspecting(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {inspecting
                ? `${inspecting.table_label} (${inspecting.table_name}) — #${inspecting.record_id}`
                : "Record Snapshot"}
            </DialogTitle>
          </DialogHeader>

          {inspecting && (
            <div className="space-y-4">
              <div className="rounded-md border border-ld text-sm">
                <div className="flex items-center justify-between border-b border-ld px-4 py-2.5">
                  <span className="text-darklink">D1 Table / Primary Key</span>
                  <code className="font-medium">
                    {inspecting.table_name}.{inspecting.pk_column} ={" "}
                    {inspecting.record_id}
                  </code>
                </div>
                <div className="flex items-center justify-between border-b border-ld px-4 py-2.5">
                  <span className="text-darklink">Record Last Update</span>
                  <span>
                    {inspecting.last_updated_at
                      ? fmtDate(inspecting.last_updated_at)
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-ld px-4 py-2.5">
                  <span className="text-darklink">Last Synced in D1</span>
                  <span>
                    {inspecting.last_synced_at
                      ? fmtDate(inspecting.last_synced_at)
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-darklink">WordPress Verification</span>
                  <VerificationBadge
                    info={verifyMap[compositeKey(inspecting)]}
                  />
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-darklink">
                  Stored D1 Record Snapshot
                </p>
                <pre className="max-h-80 overflow-auto rounded-md border border-ld bg-lightgray/50 p-3 text-xs dark:bg-black/30">
                  {JSON.stringify(
                    inspecting.snapshot ?? inspecting.record_snapshot ?? {},
                    null,
                    2
                  )}
                </pre>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction}
                  onClick={() =>
                    void verifyItems([
                      {
                        table_name: inspecting.table_name,
                        record_id: inspecting.record_id,
                      },
                    ])
                  }
                >
                  <Icon icon="solar:shield-check-line-duotone" />
                  Verify in WordPress
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction}
                  onClick={() =>
                    void dismissItems([
                      {
                        table_name: inspecting.table_name,
                        record_id: inspecting.record_id,
                      },
                    ])
                  }
                >
                  Dismiss Report Entry
                </Button>

                <Button
                  type="button"
                  className="bg-error text-white hover:bg-error/90"
                  disabled={busyAction}
                  onClick={() =>
                    requestDeleteRows([
                      {
                        table_name: inspecting.table_name,
                        table_label: inspecting.table_label,
                        record_id: inspecting.record_id,
                        record_label: inspecting.record_label,
                      },
                    ])
                  }
                >
                  <Icon icon="solar:trash-bin-trash-line-duotone" />
                  Delete from D1
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Popup Modal */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !busyAction) {
            setPendingDelete(null);
            setModalError("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lighterror text-error">
                <Icon
                  icon="solar:trash-bin-trash-line-duotone"
                  height={22}
                />
              </span>
              <DialogTitle>
                {singleDeleteItem
                  ? `Delete ${singleDeleteItem.table_name} #${singleDeleteItem.record_id} from D1?`
                  : pendingDelete?.mode === "table"
                    ? `Clear ${pendingDelete.table_label} in D1?`
                    : `Delete ${pendingDelete?.items.length ?? 0} Selected Records?`}
              </DialogTitle>
            </div>
          </DialogHeader>

          {pendingDelete && (
            <div className="space-y-4">
              <p className="text-sm text-darklink">
                {singleDeleteItem
                  ? "This permanently removes the stale record from Cloudflare D1 edge storage. Your WordPress database is not affected."
                  : pendingDelete.mode === "table"
                    ? `This permanently deletes all ${pendingDelete.count} flagged stale record(s) from the "${pendingDelete.table_name}" table in Cloudflare D1.`
                    : `This permanently deletes ${pendingDelete.items.length} selected stale record(s) from Cloudflare D1.`}
              </p>

              {singleDeleteItem ? (
                <div className="rounded-md border border-ld text-sm">
                  <div className="flex items-center justify-between border-b border-ld px-3.5 py-2.5">
                    <span className="text-darklink">D1 Table</span>
                    <code className="rounded bg-lightgray px-2 py-0.5 text-xs font-medium dark:bg-white/10">
                      {singleDeleteItem.table_name}
                    </code>
                  </div>
                  <div className="flex items-center justify-between border-b border-ld px-3.5 py-2.5">
                    <span className="text-darklink">Record ID</span>
                    <strong className="tabular-nums">
                      #{singleDeleteItem.record_id}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                    <span className="shrink-0 text-darklink">Summary</span>
                    <span className="truncate text-right font-medium">
                      {singleDeleteItem.record_label ||
                        `${singleDeleteItem.table_name} #${singleDeleteItem.record_id}`}
                    </span>
                  </div>
                </div>
              ) : pendingDelete.mode === "table" ? (
                <div className="rounded-md border border-ld text-sm">
                  <div className="flex items-center justify-between border-b border-ld px-3.5 py-2.5">
                    <span className="text-darklink">D1 Table</span>
                    <code className="rounded bg-lightgray px-2 py-0.5 text-xs font-medium dark:bg-white/10">
                      {pendingDelete.table_name}
                    </code>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-darklink">Stale Records</span>
                    <strong className="tabular-nums text-error">
                      {pendingDelete.count.toLocaleString()}
                    </strong>
                  </div>
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto rounded-md border border-ld divide-y divide-ld text-sm">
                  {pendingDelete.items.slice(0, 6).map((item) => (
                    <div
                      key={compositeKey(item)}
                      className="flex items-center justify-between gap-3 px-3.5 py-2"
                    >
                      <span className="truncate font-medium">
                        {item.record_label ||
                          `${item.table_name} #${item.record_id}`}
                      </span>
                      <code className="shrink-0 rounded bg-lightgray px-2 py-0.5 text-xs dark:bg-white/10">
                        {item.table_name} #{item.record_id}
                      </code>
                    </div>
                  ))}
                  {pendingDelete.items.length > 6 && (
                    <div className="px-3.5 py-2 text-xs text-darklink">
                      +{pendingDelete.items.length - 6} more selected record(s)
                    </div>
                  )}
                </div>
              )}

              {modalError && (
                <div className="rounded-md border border-error/30 bg-lighterror px-3 py-2 text-xs text-error">
                  {modalError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction}
                  onClick={() => {
                    setPendingDelete(null);
                    setModalError("");
                  }}
                >
                  Cancel
                </Button>

                <Button
                  type="button"
                  className="bg-error text-white hover:bg-error/90"
                  disabled={busyAction}
                  onClick={() => void confirmPendingDelete()}
                >
                  {busyAction ? (
                    <>
                      <Icon
                        icon="solar:refresh-line-duotone"
                        className="animate-spin"
                      />
                      Deleting…
                    </>
                  ) : (
                    <>
                      <Icon icon="solar:trash-bin-trash-line-duotone" />
                      {singleDeleteItem
                        ? "Delete from D1"
                        : pendingDelete.mode === "table"
                          ? `Delete All (${pendingDelete.count})`
                          : `Delete Selected (${pendingDelete.items.length})`}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}