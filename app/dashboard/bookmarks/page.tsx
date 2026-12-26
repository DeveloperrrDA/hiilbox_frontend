"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
export default function Page() {
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    try {
      for (const key of [
        "hiilbox_bookmarks",
        "bookmarked_campaigns",
        "bookmarks",
      ]) {
        const x = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(x) && x.length) {
          setItems(x.map((v: any) => (typeof v === "object" ? v : { id: v })));
          break;
        }
      }
    } catch {}
  }, []);
  return (
    <div className="space-y-5">
      <h2 className="text-xl font-semibold">Bookmarks</h2>
      <p className="text-sm text-darklink">
        Campaigns you have saved for later.
      </p>
      {items.length ? (
        <div className="space-y-3">
          {items.map((c: any, i) => (
            <CardBox key={c?.id ?? i} className="!shadow-none">
              <div className="flex items-center gap-4">
                {c?.image || c?.featured_image ? (
                  <img
                    src={String(c.image || c.featured_image)}
                    className="h-20 w-20 rounded-md object-cover"
                    alt=""
                  />
                ) : (
                  <div className="h-20 w-20 rounded-md bg-lightgray" />
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">
                    {c?.title || c?.name || `Campaign #${c?.id}`}
                  </h3>
                  <p className="mt-1 text-sm text-darklink">Saved campaign</p>
                </div>
                <Button asChild variant="outline">
                  <Link href={`/campaign/${c?.id}`}>View campaign</Link>
                </Button>
              </div>
            </CardBox>
          ))}
        </div>
      ) : (
        <CardBox>
          <div className="py-14 text-center">
            <h3 className="font-semibold">No bookmarks yet</h3>
            <p className="mt-2 text-sm text-darklink">
              Saved campaigns will appear here.
            </p>
            <Button asChild className="mt-5">
              <Link href="/campaigns">Browse campaigns</Link>
            </Button>
          </div>
        </CardBox>
      )}
    </div>
  );
}
