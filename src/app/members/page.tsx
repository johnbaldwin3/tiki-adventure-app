import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { familySummary, type Household, type Member } from "@/lib/members";
import { getFamily } from "@/lib/members-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "The family", robots: { index: false } };

const joinedFormat = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

const BAR_LABEL: Record<Household["relation"], string | null> = {
  mine: "Your bar",
  friend: "Friends",
  member: null,
};

function Tag({ children, tone }: { children: string; tone: "teal" | "coral" | "sand" }) {
  const tones = {
    teal: "bg-teal/10 text-teal-deep",
    coral: "bg-coral/10 text-coral-deep",
    sand: "bg-sand-deep text-ink-soft",
  };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

function MemberLine({ m, bar, visible }: { m: Member; bar?: Household["relation"]; visible: boolean }) {
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-deep text-xs font-bold text-white"
      >
        {m.initials}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {visible ? (
            // Ratings are visible for your household and friends (RLS), so their page is too.
            <Link
              href={`/tasters/${m.initials.toLowerCase()}`}
              prefetch={false}
              className="truncate font-bold text-teal-deep underline-offset-2 hover:underline"
            >
              {m.displayName}
            </Link>
          ) : (
            <strong className="truncate text-ink">{m.displayName}</strong>
          )}
          {m.relation === "me" && <Tag tone="teal">You</Tag>}
          {m.isAdmin && <Tag tone="coral">Admin</Tag>}
          {bar === "friend" && <Tag tone="sand">Friend</Tag>}
        </div>
        <p className="text-xs text-ink-soft">Joined {joinedFormat.format(new Date(m.joinedAt))}</p>
      </div>
    </li>
  );
}

export default async function MembersPage() {
  const user = await getSignedInUser();
  if (!user) redirect("/login?next=%2Fmembers");
  if (!user.taster) redirect("/");
  const family = await getFamily();

  return (
    <PageShell
      eyebrow="Everyone at Equal Parts"
      title="The family"
      icon="🌺"
      intro={family && family.length > 0 ? familySummary(family) : undefined}
    >
      <p className="px-1 text-sm text-ink-soft">
        Everyone who&apos;s joined, by bar. You see ratings only from your own bar and your friends; everyone else&apos;s stay private.
      </p>

      {family === null ? (
        <p role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t load the members right now. Please try again.
        </p>
      ) : (
        <ul aria-label="Members by bar" className="flex flex-col gap-3">
          {family.map((h) => {
            const label = BAR_LABEL[h.relation];
            const shared = h.members.length > 1;
            return (
              <li
                key={h.id}
                aria-label={shared ? h.name : h.members[0]?.displayName}
                className={`rounded-2xl bg-card p-4 shadow-sm ${h.relation === "mine" ? "border border-teal/40" : ""}`}
              >
                {shared && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-bold text-teal-deep">{h.name}</h2>
                    {label && <Tag tone={h.relation === "mine" ? "teal" : "sand"}>{label}</Tag>}
                  </div>
                )}
                <ul className="flex flex-col gap-3">
                  {h.members.map((m) => (
                    <MemberLine key={m.id} m={m} bar={shared ? undefined : h.relation} visible={h.relation !== "member"} />
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      <p className="px-1 text-sm text-ink-soft">
        Want someone new in the family?{" "}
        <Link href="/settings#invites" className="font-semibold text-teal underline underline-offset-2">
          Invite a friend
        </Link>
        .
      </p>
    </PageShell>
  );
}
