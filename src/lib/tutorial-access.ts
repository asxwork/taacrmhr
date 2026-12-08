// Which tutorials a person sees: section by section (CRM guides only for CRM users, HR guides only for HR, …),
// then each guide's own permission. Used by the Tutorials page and the "?" help button on every page.
import type { SessionUser } from "./auth";
import { can, scopeFor } from "./permissions";
import { featureForPath } from "./features";
import { MODULES } from "./rbac";
import { TUTORIALS, type Tutorial } from "./tutorials";

/** Back-office sections: seeing only your own record (your payslip, your leave) is My Space, not these guides. */
const STAFF_GROUPS = new Set(["HR", "Finance", "Marketing", "Admin"]);

/** `off` = switched-off features (Settings → Apps & features): their guides are hidden too. */
export function visibleTutorials(user: SessionUser, off?: Set<string>): Tutorial[] {
  const live = (t: Tutorial) => !off?.size || !t.href || !featureForPath(t.href, off);
  if (user.isSuperAdmin) return TUTORIALS.filter(live);
  const anyOf = (mods: string[]) => mods.some((m) => can(user, m));
  // More than their own records: team, branch or everyone's.
  const beyondOwn = (m: string, a: Parameters<typeof can>[2] = "view") => !["none", "own"].includes(scopeFor(user, m, a));
  const section: Record<string, boolean> = {
    "Getting started": true, "My Space": true,
    CRM: anyOf(["crm.leads", "crm.deals", "crm.contacts", "crm.activities", "inventory.units", "inventory.projects", "reports.crm"]),
    Calls: anyOf(["calls"]),
    HR: MODULES.some((m) => m.group === "HR" && m.key !== "hr.orgchart" && beyondOwn(m.key)) || beyondOwn("reports.hr"),
    Finance: MODULES.some((m) => m.group === "Finance" && can(user, m.key)),
    Marketing: MODULES.some((m) => m.key.startsWith("marketing") && can(user, m.key)),
    Admin: anyOf(["settings.users", "settings.roles", "settings.company", "settings.audit"]),
  };
  return TUTORIALS.filter((t) => {
    if (t.superAdmin || section[t.group] !== true || !live(t)) return false;
    if (!t.module) return true;
    return STAFF_GROUPS.has(t.group) ? beyondOwn(t.module, t.action ?? "view") : can(user, t.module, t.action ?? "view");
  });
}
