/**
 * The privacy notice shown at /privacy. Bump the version whenever the notice changes in substance:
 * people are asked to agree to the new version the next time they sign in.
 */
export const PRIVACY_NOTICE_VERSION = "2026-12-13.3";

/** How long we keep the raw sign-in challenge (it holds the name returned by the identity check). */
export const CHALLENGE_RETENTION_MS = 24 * 3600_000;

/** Roles whose acts are official records. Their accounts are closed by an administrator, not self-deleted. */
export const OFFICIAL_ROLES = ["clerk", "speaker", "leader", "moderator", "admin"];
