# RedDragon Premium access

The private dashboard is mounted at `/premium` on the existing Express backend. Keep backend port **6988** unchanged.

## Required Pterodactyl environment variables

- `PREMIUM_OWNER_EMAILS`: comma-separated allowlist of the four owner email addresses. Only these accounts receive **Premium+Owner**.
- `PREMIUM_SESSION_SECRET`: cryptographically random secret of at least 32 characters.
- `RESEND_API_KEY`: Resend API key with sending permission.
- `PREMIUM_EMAIL_FROM`: sender identity on a verified Resend domain, e.g. `RedDragon RSA <login@your-verified-domain>`.

Keep all secrets out of GitHub and frontend files.

## Passwordless email sign-in

The login page offers **Continue with Email**, Google, and GitHub. Email sign-in sends a six-digit one-time code using Resend. Codes expire after 10 minutes, are stored only as HMAC digests in process memory, and allow at most five verification attempts. Requests are throttled. No RedDragon password is needed.

An email matching the owner allowlist receives Premium+Owner after successful code verification. A new non-owner email becomes a pending Premium customer after verification. Owners approve pending registrations. Active customers sign in with a fresh email code; revoked accounts are denied.

Email challenges are held in memory, so restarting the backend invalidates outstanding codes. Customer records persist in `premium/data/customers.json`.

## Resend setup

1. Create a Resend account and verify a sending domain.
2. Create a restricted sending API key.
3. Add `RESEND_API_KEY` and `PREMIUM_EMAIL_FROM` to the Pterodactyl environment.
4. Never paste the API key into chat or commit it.

Official guide: https://resend.com/nodejs/

## Google and GitHub sign-in

Register these exact callback URLs:

- Google: `https://backend.reddragonrsa.com/premium/auth/google/callback`
- GitHub: `https://backend.reddragonrsa.com/premium/auth/github/callback`

Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_CALLBACK_URL` in Pterodactyl. Google requires a verified email; GitHub uses the primary verified email.

## Customer management

Owners can approve or revoke customers in the dashboard. Owners can also create an active Premium customer account; that customer signs in using a code sent to their email. Customers never receive owner controls.

Customer data is stored in `premium/data/customers.json`, excluded from Git. Use persistent writable storage on the backend host.

## Deployment and security

Use HTTPS. Owner role is derived only from the server-side email allowlist. OTP digests and session cookies are protected server-side. Keep port **6988**, the existing Express mount, and unrelated API routes unchanged. This branch still requires syntax checks, runtime testing, and Pterodactyl environment configuration before deployment.
