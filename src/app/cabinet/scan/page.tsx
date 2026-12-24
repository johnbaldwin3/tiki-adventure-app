import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { ingredientsByFamily } from "@/lib/ingredients";
import { fetchBar } from "@/lib/cabinet-data";
import { describeLeft, sparesOf } from "@/lib/inventory";
import type { KnownBottle } from "@/lib/barcode";
import { fetchScannedBottles } from "@/lib/server/barcode-lookup";
import { ScanBar, type CurrentBar, type ScanMode } from "./scan-bar";

export const dynamic = "force-dynamic";
// Reading a photo with the model can take a while.
export const maxDuration = 60;
export const metadata: Metadata = { title: "Scan into our bar", robots: { index: false } };

export default async function ScanPage({ searchParams }: PageProps<"/cabinet/scan">) {
  const sp = await searchParams;
  const startMode: ScanMode = sp.type === "1" ? "typed" : sp.barcode === "1" ? "barcode" : "photo";
  const user = await getSignedInUser();
  if (!user) {
    redirect(
      startMode === "typed"
        ? "/login?next=%2Fcabinet%2Fscan%3Ftype%3D1"
        : startMode === "barcode"
          ? "/login?next=%2Fcabinet%2Fscan%3Fbarcode%3D1"
          : "/login?next=%2Fcabinet%2Fscan"
    );
  }
  if (!user.taster) redirect("/cabinet");
  // What's in our bar now (a bottle of something we have can go in as a spare).
  const bar = await fetchBar().catch((err) => {
    unstable_rethrow(err);
    console.error("scan: failed to load bar", err);
    return null;
  });
  const current: CurrentBar = Object.fromEntries(
    [...(bar?.cabinet ?? new Map()).entries()].map(([id, bottle]) => [
      id,
      {
        bottle,
        left: describeLeft(bar!.inventory.get(id) ?? { sizeMl: null, remainingMl: null }),
        spares: sparesOf(bar!.inventory.get(id)),
        also: bar!.also.get(id) ?? [],
      },
    ])
  );
  const catalog = ingredientsByFamily()
    .map((g) => ({ family: g.family, items: g.items.filter((i) => !i.staple).map((i) => ({ id: i.id, name: i.name, brands: i.brands })) }))
    .filter((g) => g.items.length > 0);
  // Suggestions while typing: bottles saved by barcode (with sizes) first, then the catalog's example brands.
  const scanned = await fetchScannedBottles().catch((err) => {
    unstable_rethrow(err);
    console.error("scan: failed to load scanned bottles", err);
    return [];
  });
  const known: KnownBottle[] = [
    ...scanned.map((b) => ({ ...b, from: "scanned" as const })),
    ...catalog.flatMap((g) => g.items.flatMap((i) => i.brands.map((brand) => ({ product: brand, catalogId: i.id, sizeMl: null, from: "catalog" as const })))),
  ];
  const heading = {
    photo: { title: "Scan into our bar", icon: "📷", intro: "Snap a bottle to add it with its size and how full it is, or a receipt to add what you bought. Quicker: scan its barcode, or type it in." },
    typed: { title: "Add a bottle", icon: "🍾", intro: "Start typing the bottle's name and pick a match, or let the AI helper fill in the rest. Add its size and how full it is." },
    barcode: { title: "Scan a barcode", icon: "⚡", intro: "Point the camera at the barcode on the bottle. Bottles we've scanned before fill in at once." },
  }[startMode];
  return (
    <PageShell
      back={{ href: "/cabinet", label: "Our bar" }}
      eyebrow="Our home bar"
      title={heading.title}
      icon={heading.icon}
      intro={heading.intro}
    >
      <ScanBar catalog={catalog} current={current} known={known} startMode={startMode} />
    </PageShell>
  );
}
