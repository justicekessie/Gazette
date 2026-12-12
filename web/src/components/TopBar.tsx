import Link from "next/link";
import type { User } from "@prisma/client";
import { canMerge, canViewDashboard } from "@/lib/permissions";
import { publicName } from "@/lib/domain";
import { db } from "@/lib/db";
import { draftableBillIds } from "@/lib/permissions";
import { Icon } from "./Icon";
import { DensitySwitch } from "./Density";
import { NavLinks, UserMenu } from "./TopBarClient";

export async function TopBar({ user, demo }: { user: User | null; demo: boolean }) {
  const drafting = await draftableBillIds(user);
  const openCRs = canMerge(user) ? await db.changeRequest.count({ where: { status: "open" } }) : 0;
  const links = [
    { href: "/", label: "Bills", icon: "book" as const, match: ["/", "/bills"] },
    ...(drafting === "all" || drafting.length ? [{ href: "/drafting", label: "Drafting Room", icon: "branch" as const, match: ["/drafting"] }] : []),
    ...(canMerge(user) ? [{ href: "/merge", label: "Merge Panel", icon: "merge" as const, match: ["/merge"], count: openCRs }] : []),
    ...(canViewDashboard(user) ? [{ href: "/dashboard", label: "Leadership", icon: "chart" as const, match: ["/dashboard"] }] : []),
    { href: "/how", label: "How it works", icon: "info" as const, match: ["/how"] },
  ];
  const initials = (user?.fullName ?? "Verified Citizen").split(/\s+/).filter((w) => /^[A-Z]/.test(w)).map((w) => w[0]).join("").slice(0, 2) || "VC";
  return (
    <>
      {demo && (
        <div className="demo-banner">
          <Icon name="info" size={14} />
          <span>Demo mode: sample data, and Ghana Card checks are simulated.</span>
          <Link href="/demo">Switch demo account</Link>
        </div>
      )}
      <header className="top">
        <Link className="logo" href="/"><span className="logo-mark">G</span><span>Gazette<small>Citizen legislative platform</small></span></Link>
        <NavLinks links={links} />
        <div className="top-right">
          <DensitySwitch />
          {user ? (
            <UserMenu initials={initials} name={user.fullName ?? "Verified citizen"} label={publicName(user)} role={user.role} />
          ) : (
            <Link className="btn primary sm" href="/signin"><Icon name="shield" size={14} /> Sign in<span className="signin-long">&nbsp;with Ghana Card</span></Link>
          )}
        </div>
      </header>
    </>
  );
}
