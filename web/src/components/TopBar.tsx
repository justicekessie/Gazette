import Image from "next/image";
import Link from "next/link";
import type { User } from "@prisma/client";
import { amendmentsScope, canDecideGazettement, canModerate, canPlanBusiness, canRecordHouseSteps, canViewDashboard } from "@/lib/permissions";
import { publicName } from "@/lib/domain";
import { db } from "@/lib/db";
import { draftableBillIds, isMP } from "@/lib/permissions";
import { Icon } from "./Icon";
import { DensitySwitch } from "./Density";
import { Header, NavLinks, UserMenu } from "./TopBarClient";
import { NotificationBell } from "./NotificationBell";

export async function TopBar({ user, demo }: { user: User | null; demo: boolean }) {
  const drafting = await draftableBillIds(user);
  const scope = await amendmentsScope(user);
  const amendDesk = scope === "all" || scope.length > 0;
  const openCRs = amendDesk ? await db.changeRequest.count({ where: { status: "open", ...(scope === "all" ? {} : { bill: { committee: { in: scope } } }) } }) : 0;
  const modQueue = canModerate(user)
    ? (await db.proposal.count({ where: { OR: [{ moderation: "held" }, { moderation: "visible", reports: { some: { resolvedAt: null } } }] } })) + (await db.appeal.count({ where: { status: "open" } }))
    : 0;
  // MPs, and anyone invited to or working on a draft, get a Drafts desk (importing a file starts from there).
  const hasDraftDesk = async (u: User | null) => !!u && ((await isMP(u)) || (await db.sponsorship.count({ where: { userId: u.id, declinedAt: null, withdrawnAt: null, bill: { track: "draft" } } })) + (await db.billMember.count({ where: { userId: u.id, revokedAt: null, bill: { track: "draft" } } })) > 0);
  const draftInvites = user
    ? (await db.sponsorship.count({ where: { userId: user.id, acceptedAt: null, declinedAt: null, withdrawnAt: null, bill: { track: "draft" } } })) + (await db.billMember.count({ where: { userId: user.id, acceptedAt: null, revokedAt: null, bill: { track: "draft" } } }))
    : 0;
  const speakerQueue = canDecideGazettement(user) ? (await db.gazettementRequest.count({ where: { status: "submitted", committeeAdvice: { not: null } } })) + (await db.businessNotice.count({ where: { status: "pending" } })) + (await db.extensionRequest.count({ where: { status: "pending" } })) : 0;
  const unread = user ? await db.notification.count({ where: { userId: user.id, readAt: null } }) : 0;
  const desks = [
    ...(drafting === "all" || drafting.length ? [{ href: "/drafting", label: "Drafting Room", icon: "branch" as const, match: ["/drafting"] }] : []),
    ...(!canRecordHouseSteps(user) && (await hasDraftDesk(user)) ? [{ href: "/drafts", label: "MP's Desk", icon: "doc" as const, match: ["/drafts", "/import"], count: draftInvites }] : []),
    ...(canRecordHouseSteps(user) ? [{ href: "/clerk", label: "Clerk's Office", icon: "doc" as const, match: ["/clerk"] }, { href: "/clerk/sittings", label: "Sittings", icon: "calendar" as const, match: ["/clerk/sittings"] }] : []),
    ...(amendDesk ? [{ href: "/merge", label: "Amendments", icon: "merge" as const, match: ["/merge"], count: openCRs }, { href: "/merge/committee", label: "Committee", icon: "users" as const, match: ["/merge/committee", "/merge/report"] }] : []),
    ...(canDecideGazettement(user) ? [{ href: "/speaker", label: "Speaker", icon: "scale" as const, match: ["/speaker"], count: speakerQueue }] : []),
    ...(canViewDashboard(user) ? [{ href: "/dashboard", label: "Leadership", icon: "chart" as const, match: ["/dashboard"] }] : []),
    ...((await canPlanBusiness(user)) ? [{ href: "/business", label: "House business", icon: "calendar" as const, match: ["/business"] }] : []),
    ...(canModerate(user) ? [{ href: "/moderation", label: "Moderation", icon: "shield" as const, match: ["/moderation"], count: modQueue }] : []),
    ...(user?.role === "admin" ? [{ href: "/admin", label: "Admin", icon: "shield" as const, match: ["/admin", "/audit"] }] : []),
  ];
  const links = [
    { href: "/", label: "Bills", icon: "book" as const, match: ["/", "/bills"] },
    { href: "/compare", label: "Compare", icon: "merge" as const, match: ["/compare"] },
    { href: "/ideas", label: "Bill ideas", icon: "bulb" as const, match: ["/ideas"] },
    { href: "/insights", label: "Parliamentary record", icon: "chart" as const, match: ["/insights", "/record"] },
    { href: "/sittings", label: "Order Paper", icon: "calendar" as const, match: ["/sittings"] },
    { href: "/law", label: "Law", icon: "book" as const, match: ["/law"] },
    { href: "/how", label: "How it works", icon: "info" as const, match: ["/how"] },
  ];
  const initials = (user?.fullName ?? "Ghazette Participant").split(/\s+/).filter((w) => /^[A-Z]/.test(w)).map((w) => w[0]).join("").slice(0, 2) || "GP";
  return (
    <>
      {demo && (
        <div className="demo-banner">
          <Icon name="info" size={14} />
          <span>Demo mode: sample data, and Ghana Card checks are simulated.</span>
          <Link href="/demo">Switch demo account</Link>
        </div>
      )}
      <Header>
        <Link className="logo" href="/" aria-label="Ghazette home"><Image className="logo-mark" src="/gazette.png" alt="" width={28} height={28} unoptimized priority /><span className="wordmark">Ghazette</span></Link>
        <NavLinks links={links} desks={desks} />
        <div className="top-right">
          <DensitySwitch />
          {user && <NotificationBell initialUnread={unread} />}
          {user ? (
            <UserMenu initials={initials} name={user.fullName ?? "Participant"} label={publicName(user)} role={user.role} verified={!!user.verifiedAt} profileHref={`/people/${user.id}`} />
          ) : (
            <><Link className="btn sm" href="/signin">Sign in</Link><Link className="btn primary sm" href="/signup">Sign up</Link></>
          )}
        </div>
      </Header>
    </>
  );
}
