# Two-factor sign-in

Accounts that carry official powers need a second step at sign-in, after the Ghana Card SMS code:
a 6-digit code from an authenticator app (TOTP, RFC 6238), or a one-time recovery code.

## Who must use it

- Roles in `OFFICIAL_ROLES`: clerk, speaker, leader, moderator, admin.
- Anyone with a verified, unrevoked `mp` or `office` affiliation.

Everyone else can turn it on in **Account → Two-factor sign-in**. Officials cannot turn it off.

The rule is checked on every request (`sessionState` in `src/lib/services/identity.ts`), so it starts
to apply as soon as the Clerk verifies an MP or someone is given an office. A session that needs the
step and has not passed it is **not signed in**: `currentUser()` returns null and protected pages send
the person to `/signin`, which resumes at the right step. A session may wait at that step for 15
minutes; five wrong codes end it.

When this ships, officials who are already signed in will be asked to sign in again and set it up.

## Demo mode

Accounts opened from `/demo` (only when `DEMO_MODE=true`) skip the step, so anyone can try the
official roles. Signing in through the normal Ghana Card form in demo mode behaves like production.

## Setup and recovery

1. Account (or the sign-in page, for officials) shows a QR code and a key to type by hand.
2. The first code from the app turns it on and shows 10 recovery codes once (copy, download, print).
3. New recovery codes need a current app code; the old set stops working.
4. **Move to a new phone** (Account): needs a current app code or a recovery code, or nothing if the
   session signed in with a recovery code in the last 15 minutes. The new key waits in
   `totpPendingSecret`; the old one works until the new one is confirmed. Then the recovery codes are
   replaced and every other session must enter a code again.

Wrong codes count against the session everywhere (sign-in and account changes): five, and it ends.
Attempts are reserved with one conditional UPDATE, so parallel requests can't get extra guesses.
Turning two-factor off clears every session's earlier approval.

Someone who lost both their phone and their codes asks the Clerk's office. After checking who they
are, the Clerk (or an admin) uses **Clerk's Office → MPs and offices → search → Reset two-factor**,
with a reason for the record. Their sessions end and they set it up again at the next sign-in. The
Clerk cannot reset an admin, and nobody can reset their own.

## Storage, audit and data rights

- `User.totpSecret` is encrypted with `crypto.seal` (AES-256-GCM keyed from `APP_SECRET`).
  `User.totpLastStep` makes each code single-use. Recovery codes are stored as keyed hashes.
- Audit log: `account.2fa.enabled`, `account.2fa.disabled`, `account.2fa.recovery_regenerated`,
  `account.2fa.recovery_used`, `account.2fa.replaced`, and `account.2fa.reset` (actor = the official who reset, counts as an
  official action). Wrong codes are not logged.
- Data export includes whether it is on, since when, and when each recovery code was made and used,
  never the key or codes. Account deletion removes the key and codes.

## Not yet

- Passkeys (WebAuthn) as an alternative second factor.
- SMS is deliberately not offered as the second factor: the first step already uses the phone.
