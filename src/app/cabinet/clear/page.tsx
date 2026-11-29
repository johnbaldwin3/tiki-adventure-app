import type { Metadata } from "next";
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { FocusMessage } from "@/components/focus-message";
import { PageShell } from "@/components/page-shell";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { fetchCabinet } from "@/lib/cabinet-data";
import { clearBar } from "../inventory-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Clear our bar", robots: { index: false } };

/** The "are you sure?" step before emptying the whole bar (works without JavaScript). */
export default async function ClearBarPage({ searchParams }: PageProps<"/cabinet/clear">) {
  const sp = await searchParams;
  const user = await getSignedInUser();
  if (!user) redirect("/login?next=%2Fcabinet%2Fclear");
  if (!user.taster && !user.lookupFailed) redirect("/cabinet");
  const shell = { back: { href: "/cabinet", label: "Our bar" }, eyebrow: "Our home bar", title: "Clear our bar", icon: "🧹" };

  const cabinet = user.taster
    ? await fetchCabinet().catch((err) => {
        unstable_rethrow(err);
        console.error("clear: failed to load", err);
        return null;
      })
    : null;
  if (!cabinet) {
    return (
      <PageShell {...shell}>
        <p role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t load our bar right now. Please try refreshing the page.
        </p>
      </PageShell>
    );
  }
  const n = cabinet.size;

  return (
    <PageShell {...shell}>
      {sp.clear === "error" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t clear our bar. Please try again.
        </FocusMessage>
      )}
      {n === 0 ? (
        <p className="rounded-2xl bg-card p-4 text-sm text-ink-soft shadow-sm">
          Our bar is already empty.{" "}
          <Link href="/cabinet/edit" className="font-semibold text-teal underline underline-offset-2">
            Add what we have
          </Link>
          .
        </p>
      ) : (
        <form action={clearBar} className="flex flex-col gap-3 rounded-2xl border border-coral/30 bg-card p-4 shadow-sm">
          <input type="hidden" name="confirm" value="yes" />
          <p className="text-sm font-semibold text-ink">
            Start fresh? This takes all {n} {n === 1 ? "bottle" : "bottles"} off our shelf, with their sizes and levels.
          </p>
          <p className="text-sm text-ink-soft">
            It&apos;s the bar everyone in our household shares, so it clears for them too. Our ratings, the shopping list and
            what we&apos;ve made are kept. This can&apos;t be undone.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/cabinet"
              className="flex-1 rounded-full border border-teal/30 bg-card px-4 py-3 text-center text-base font-semibold text-teal-deep"
            >
              Keep our bar
            </Link>
            <button type="submit" className="flex-1 rounded-full bg-coral-deep px-4 py-3 text-base font-bold text-white shadow-sm">
              Yes, clear our bar
            </button>
          </div>
        </form>
      )}
    </PageShell>
  );
}
