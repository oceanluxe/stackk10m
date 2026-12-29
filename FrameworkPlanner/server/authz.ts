// Authorization helpers (P0 slices 1+2, Dec 27 2026). Pure functions so the
// exploit regressions are unit-testable without a database.
//
// Rules encoded here:
// - Manager is NOT admin. Privilege fields (role / isSuperAdmin / isActive /
//   passwordHash / email) change only by a strict admin (super-admin or
//   role admin/owner), never by the account holder, never by a manager.
// - A 2FA temp token carries scope "2fa" and is never a session token.
// - Program scope is authorization: omission resolves to the caller's own
//   program, never to all rows; garden (all programs) is internal-only.
// - Core-record access: managers/admins see the team pool; a regular member
//   sees own + unassigned (internal) or own only (external tenant); a login
//   with no team sees nothing core.

export function isStrictAdminUser(user: any): boolean {
  const role = String(user?.role || "").trim().toLowerCase();
  return !!user?.isSuperAdmin || role === "admin" || role === "owner" || role === "super_admin";
}
export function isManagerOrAdminUser(user: any): boolean {
  const role = String(user?.role || "").trim().toLowerCase();
  return isStrictAdminUser(user) || role === "manager";
}

export const USER_ADMIN_ONLY_FIELDS = ["role", "isSuperAdmin", "isActive", "passwordHash", "email"] as const;
export const USER_SELF_EDITABLE_FIELDS = [
  "firstName", "lastName", "phone", "companyName", "licenseNumber",
  "avatarUrl", "profilePicture", "showBannerQuotes", "customBannerImages",
  "bannerConfig", "skipTraceDefaultMode",
] as const;

export type UserPatchResult =
  | { ok: true; patch: Record<string, unknown> }
  | { ok: false; status: number; message: string };

/** Allowlist a PATCH /api/users/:id body. Any attempt by a non-strict-admin
 *  to set an admin-only field (even to its current value is stripped, a
 *  changed value is a hard 403) is rejected; unknown fields are dropped. */
export function sanitizeUserPatch(actor: any, target: any, body: any): UserPatchResult {
  const input = body && typeof body === "object" ? body : {};
  const admin = isStrictAdminUser(actor);
  const patch: Record<string, unknown> = {};
  for (const field of USER_ADMIN_ONLY_FIELDS) {
    if (input[field] === undefined) continue;
    if (!admin) {
      const current = target ? target[field] : undefined;
      if (String(input[field]) !== String(current ?? "")) {
        return { ok: false, status: 403, message: `Field "${field}" can only be changed by an admin` };
      }
      continue; // same value: strip, no-op
    }
    patch[field] = input[field];
  }
  for (const field of USER_SELF_EDITABLE_FIELDS) {
    if (input[field] !== undefined) patch[field] = input[field];
  }
  return { ok: true, patch };
}

/** POST /api/users is admin-only; a non-admin may not mint accounts at all,
 *  let alone super-admins. */
export function canCreateUser(actor: any): boolean {
  return isStrictAdminUser(actor);
}

export const AUTH_TOKEN_SCOPE = "auth";
export const TWO_FACTOR_TOKEN_SCOPE = "2fa";
/** Bearer middleware accepts only full session tokens. Legacy tokens minted
 *  before scopes existed have no scope claim and expire within 7 days. */
export function isSessionTokenPayload(payload: any): boolean {
  const scope = payload?.scope;
  return scope === undefined || scope === null || scope === AUTH_TOKEN_SCOPE;
}
export function isTwoFactorTokenPayload(payload: any): boolean {
  return payload?.scope === TWO_FACTOR_TOKEN_SCOPE;
}

export type ProgramScopeDecision =
  | { ok: true; program: string; garden: boolean }
  | { ok: false; status: number; code: string; message: string };

export const DEFAULT_PROGRAM_SLUG = "wholesaling";

/** Resolve ?program= as authorization.
 *  - garden/all: internal tier only.
 *  - explicit slug: if the caller has program memberships and the slug is
 *    not among them (and caller is not a strict admin), 403. If the program
 *    itself has members and the caller is not one, 403 (same admin bypass).
 *  - omitted: the caller's first membership program, else the default
 *    program — never all rows. */
export function decideProgramScope(input: {
  requested?: string | null;
  tier: string;
  userMemberships: string[];
  programHasMembers?: boolean;
  isAdmin: boolean;
}): ProgramScopeDecision {
  const raw = String(input.requested || "").trim();
  if (raw === "all" || raw === "garden") {
    if (input.tier !== "internal") {
      return { ok: false, status: 403, code: "GARDEN_INTERNAL_ONLY", message: "All-programs view is internal only" };
    }
    return { ok: true, program: "all", garden: true };
  }
  if (!raw) {
    return { ok: true, program: input.userMemberships[0] || DEFAULT_PROGRAM_SLUG, garden: false };
  }
  if (!input.isAdmin) {
    if (input.userMemberships.length > 0 && !input.userMemberships.includes(raw)) {
      return { ok: false, status: 403, code: "PROGRAM_FORBIDDEN", message: "You are not a member of this program" };
    }
    if (input.programHasMembers && !input.userMemberships.includes(raw)) {
      return { ok: false, status: 403, code: "PROGRAM_FORBIDDEN", message: "You are not a member of this program" };
    }
  }
  return { ok: true, program: raw, garden: false };
}

export type RecordAccessInput = {
  user: any;
  hasTeam: boolean;
  tier: string;
  /** assignedTo / ownerUserId of the record; null = unassigned pool row. */
  ownerId: number | null | undefined;
};

/** By-id core record (lead/property/buyer/contract) access. */
export function canAccessCoreRecord(input: RecordAccessInput): boolean {
  const { user, hasTeam, tier, ownerId } = input;
  if (!user) return false;
  if (isStrictAdminUser(user)) return true;
  if (!hasTeam) return false;
  if (isManagerOrAdminUser(user)) return true;
  const owner = ownerId === null || ownerId === undefined ? null : Number(ownerId);
  if (owner !== null && Number.isFinite(owner)) return owner === Number(user.id);
  // Unassigned pool rows: internal team members work the pool; an external
  // tenant only ever sees rows assigned to them.
  return tier === "internal";
}

/** Export scope: managers/admins may export the team pool; a regular member
 *  is pinned to rows assigned to themselves (no whole-table export). */
export function exportAssignedToPin(user: any): number | null {
  if (isManagerOrAdminUser(user)) return null;
  return Number(user?.id) || null;
}

/** Tenant tier changes are platform actions: only a super-admin may move a
 *  tenant to internal. A team admin can never self-upgrade. */
export function canChangeTenantTier(actor: any, fromTier: string, toTier: string): boolean {
  if (fromTier === toTier) return true;
  return !!actor?.isSuperAdmin;
}
