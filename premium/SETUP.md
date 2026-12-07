# RedDragon Premium access

The private dashboard is mounted at `/premium` on the existing Express backend. Keep the backend port at **6988**.

## Server environment

Set these variables in the backend host environment. Do not commit them to GitHub or place them in HTML/JavaScript.

- `PREMIUM_OWNER_EMAILS`: comma-separated list of the four owner email addresses. These accounts receive **Premium+Owner**.
- `PREMIUM_PASSWORD_HASH`: shared owner password hash, generated locally with `node premium/create-password-hash.js`. All owner emails use this owner password.
- `PREMIUM_SESSION_SECRET`: random secret of at least 32 characters.
- Existing service credentials such as `TMDB_API_READ_ACCESS_TOKEN` remain server-side.

Example format only (replace with the approved owner addresses):
```env
PREMIUM_OWNER_EMAILS=owner1@example.com,owner2@example.com
```

## Customer accounts

Customers register at `/premium` with an email and their own password (minimum 10 characters). Registration is pending until an owner approves it from the owner dashboard. Approved customers receive **Premium only**. Owners can revoke customer access from the same screen.

Owners can also use **Add Customer** in the owner dashboard to create an active customer account directly. The server generates a unique login code, stores only its scrypt hash, and returns the plaintext code once for the owner to copy and send to that customer. The code is the customer's password for email login; if lost, revoke the account and create a replacement after removing the old record.

The customer account store is created at `premium/data/customers.json` and is excluded from Git. Back up this file securely. The backend host must have persistent writable storage; ephemeral serverless filesystems are not suitable for this file-based account store.

**Email verification:** registration currently does not send a verification email. Before approving a registration, the owner must independently confirm that the person controls that email address.

## Security

- Owner role is derived from the server-side `PREMIUM_OWNER_EMAILS` allowlist.
- Owner approval/revocation endpoints require a signed owner session.
- Customers cannot call owner-management endpoints.
- Passwords are stored as scrypt hashes. Session cookies are HttpOnly and SameSite=Strict.
- Use HTTPS in production. Never expose passwords, hashes, session secrets, or provider keys in frontend files.

## Existing server mount

With the other imports in `server.js`:
```js
const premiumRouter = require('./premium');
```

Before the generic 404 handler:
```js
app.use('/premium', premiumRouter);
```

Keep port **6988** and the existing API routes unchanged.

## Current scope

Implemented: existing lamp/dragon/guardians animation, email login, customer registration, owner approval and revocation, role-specific dashboard display, signed sessions, and service configuration status.

Not yet implemented: email verification, actual movie/YouTube premium operations, API-key editing, or live start/stop service controls. These must be connected to real backend services before being advertised as operational.
