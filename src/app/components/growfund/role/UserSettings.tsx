"use client";
import { FormEvent, useEffect, useState } from "react";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";
import { currentUserId, dashboardApi } from "@/lib/dashboard/api";

function normalizePaymentMethod(method: unknown): string {
  const value = String(method ?? "").trim().toLowerCase();
  if (value === "others" || value === "other") return "others";
  if (value === "bank_transfer" || value === "bank-transfer") {
    return "bank_transfer";
  }
  return value || "others";
}

export default function UserSettings() {
  const [tab, setTab] = useState("account"),
    [form, setForm] = useState<any>({
      first_name: "",
      last_name: "",
      email: "",
      username: "",
      phone: "",
    }),
    [payout, setPayout] = useState<any>({
      payment_method: "others",
      information: "",
    }),
    [notice, setNotice] = useState("");

  const role = dashboardRole(savedDashboardUser());

  useEffect(() => {
    const u = savedDashboardUser() || {};
    setForm({
      first_name: u.first_name || "",
      last_name: u.last_name || "",
      email: u.email || u.user_email || "",
      username: u.username || u.user_login || "",
      phone: u.phone || "",
    });

    const normalizedRole = String(dashboardRole(u) || role || "").toLowerCase();
    if (normalizedRole !== "fundraiser") return;

    const id = currentUserId() || u.id || u.ID || u.user_id || "";
    const query = id ? `?fundraiser_id=${encodeURIComponent(String(id))}` : "";

    dashboardApi(`fundraiser/payout-method${query}`)
      .then((res: any) => {
        const payload =
          res?.data &&
          typeof res.data === "object" &&
          ("information" in res.data || "payment_method" in res.data)
            ? res.data
            : res?.data?.data && typeof res.data.data === "object"
              ? res.data.data
              : res && typeof res === "object"
                ? res
                : {};

        setPayout((prev: any) => ({
          ...prev,
          payment_method: normalizePaymentMethod(
            payload?.payment_method ?? payload?.method ?? prev.payment_method
          ),
          information:
            typeof payload?.information === "string"
              ? payload.information
              : payload?.information ?? "",
        }));
      })
      .catch((err) => {
        console.error("[UserSettings] Failed to load payout method:", err);
      });
  }, [role, tab]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setNotice("");
    const id = currentUserId();
    try {
      if (tab === "account") {
        await dashboardApi(
          `${role === "fundraiser" ? "fundraiser" : "donor"}/${id}/update`,
          { method: "POST", body: JSON.stringify(form) }
        );
      } else if (tab === "payouts") {
        await dashboardApi(`fundraiser/${id}/update-payout-method`, {
          method: "POST",
          body: JSON.stringify(payout),
        });
      }
      setNotice("Settings saved.");
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Failed to save settings."
      );
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Settings</h2>
        <Button
          onClick={() =>
            document
              .getElementById("settings-form")
              ?.dispatchEvent(
                new Event("submit", { cancelable: true, bubbles: true })
              )
          }
        >
          Save
        </Button>
      </div>
      <div className="grid gap-6 md:grid-cols-[265px_1fr]">
        <CardBox>
          <div className="mb-5">
            <b>
              {[form.first_name, form.last_name].filter(Boolean).join(" ") ||
                form.username}
            </b>
            <p className="text-sm text-darklink capitalize">{role}</p>
          </div>
          {[
            ["account", "Account"],
            ["payouts", "Payouts"],
            ["notifications", "Notifications"],
          ]
            .filter((x) => role === "fundraiser" || x[0] !== "payouts")
            .map((x) => (
              <button
                key={x[0]}
                onClick={() => setTab(x[0])}
                className={`mb-2 block w-full rounded-md px-4 py-3 text-left ${tab === x[0] ? "bg-lightsuccess text-success" : ""}`}
              >
                {x[1]}
              </button>
            ))}
        </CardBox>
        <form id="settings-form" onSubmit={save}>
          {notice && (
            <div className="mb-4 rounded-md bg-lightsuccess px-4 py-3 text-success">
              {notice}
            </div>
          )}
          {tab === "account" && (
            <CardBox>
              <h3 className="mb-5 text-xl font-semibold">Account</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  ["first_name", "First Name"],
                  ["last_name", "Last Name"],
                  ["email", "Email"],
                  ["username", "Username"],
                  ["phone", "Phone Number"],
                ].map(([k, l]) => (
                  <label
                    key={k}
                    className={
                      k === "email" || k === "username" || k === "phone"
                        ? "sm:col-span-2"
                        : ""
                    }
                  >
                    {l}
                    <input
                      value={form[k] || ""}
                      onChange={(e) =>
                        setForm({ ...form, [k]: e.target.value })
                      }
                      className="mt-2 w-full rounded-md border border-ld bg-transparent px-3 py-2.5"
                    />
                  </label>
                ))}
              </div>
              <Button type="button" variant="outline" className="mt-5 w-full">
                Reset Password
              </Button>
            </CardBox>
          )}
          {tab === "payouts" && (
            <CardBox>
              <h3 className="mb-5 text-xl font-semibold">Payout Method</h3>
              <div className="mb-5 flex gap-6">
                <label>
                  <input
                    type="radio"
                    checked={payout.payment_method === "bank_transfer"}
                    onChange={() =>
                      setPayout({ ...payout, payment_method: "bank_transfer" })
                    }
                  />{" "}
                  Bank Transfer
                </label>
                <label>
                  <input
                    type="radio"
                    checked={payout.payment_method === "others"}
                    onChange={() =>
                      setPayout({ ...payout, payment_method: "others" })
                    }
                  />{" "}
                  Others
                </label>
              </div>
              <label>
                Information
                <textarea
                  rows={7}
                  value={payout.information || ""}
                  onChange={(e) =>
                    setPayout({ ...payout, information: e.target.value })
                  }
                  className="mt-2 w-full rounded-md border border-ld bg-transparent p-3"
                />
              </label>
            </CardBox>
          )}
          {tab === "notifications" && (
            <CardBox>
              <h3 className="text-xl font-semibold">Email Notifications</h3>
              <p className="mb-6 text-darklink">
                Choose which email notifications you want to receive.
              </p>
              {[
                "Campaign Declined",
                "Campaign Approved",
                "Campaign Ended Successfully",
                "New Donation",
              ].map((x) => (
                <label
                  key={x}
                  className="flex items-center justify-between border-b border-ld py-5"
                >
                  <span>{x}</span>
                  <input type="checkbox" defaultChecked className="h-5 w-5" />
                </label>
              ))}
            </CardBox>
          )}
        </form>
      </div>
    </div>
  );
}