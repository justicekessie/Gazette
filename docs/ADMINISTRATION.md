# Gazette administration plan

## 1. Read-only operations dashboard (implemented)

At /admin, show account totals, temporary sign-in locks, two-factor adoption, publication volume and the moderation backlog. Require the existing admin role and a live second-factor session. Recheck these on the server. Reject demo sessions. Keep individual identities, private votes and credentials out of dashboard responses. Existing moderation and public record pages retain their own permissions.

### First administrator on Vercel

Use the Production environment only. No admin URL variable is needed. Keep the existing database connection and APP_SECRET stable. Use the web root and the repository's `npm run vercel-build` command. Ensure Vercel exposes the system variable `VERCEL_ENV` and disable demo seeding on the live database.

1. Set `ADMIN_EMAIL` to a private email address you control that has never been registered with Gazette. Do not use Sign Up for this address.
2. Set `ADMIN_PASSWORD` as a sensitive variable to a unique, randomly generated temporary password of 16–128 characters. Store it securely until the first sign-in. Set `ADMIN_BOOTSTRAP_ENABLED=true`.
3. Redeploy Production. After the build, look for `Administrator bootstrap created` in the deployment log. Preview builds and deployments without the explicit flag skip provisioning.
4. Open `/admin`. If you see Access denied, switch accounts. Enter the administrator email and temporary password. Choose a different password of 12–128 characters, enrol an authenticator and save the recovery codes privately.
5. Remove the temporary password and email from Vercel, set the flag to false and redeploy. The administrator persists in PostgreSQL. Test sign-in using the new password and authenticator.

An existing admin or an earlier bootstrap audit event prevents repeat creation. Changing the variables cannot reset credentials. If the build reports an email collision, use a different address. Never promote a self-registered account based on email alone. For later role changes, verify ownership independently and revoke existing sessions.

## 2. Controlled support and legacy account migration

Give support staff a separate permission to find accounts by internal ID, inspect masked contact status and request session revocation. Require a reason, fresh MFA and a reviewable audit event for changes. Never display passwords or full NIA numbers. Introduce single-use invitations to enrol legacy accounts after independent ownership verification. Do not merge records based on an entered NIA number, email or phone. Legacy OTP-only users have no password by default. Plan a supervised migration before switching a live installation.

Add verified-contact enrolment and password reset with expiry, replay protection and session invalidation. Rate-limit registration and login at the edge. Review data retention and prevent multiple unverified accounts from being counted as verified participants.

## 3. Privileged actions and monitoring

Separate user support, moderation, publishing and security permissions. Require a second administrator for privilege escalation, administrator MFA resets and destructive changes. Protect the last active administrator. Record actor, reason, outcome and time with sensitive values redacted. Test denied access, concurrent approvals and rollback. Alert on abnormal login failures and stalled notification jobs.

## 4. Passwordless NIA sign-in (future)

Only enable after an approved identity service binds a verified NIA identifier to an independently confirmed account. Verify the stored phone or email before enabling it as a destination. Never send a code to a destination supplied during sign-in. Respond uniformly to unknown IDs. Send a short-lived code to an enrolled channel, store its keyed hash, limit attempts and sends, invalidate previous codes and consume the challenge atomically. On success create the usual session and preserve mandatory second factors. Keep password access until recovery, provider outages, recycled numbers and revocation have been tested.
