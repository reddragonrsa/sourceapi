# RedDragon Premium backend module

This private dashboard is mounted on the Node.js backend at /premium. It does not alter the public Vercel frontend.

## Mount in the existing server.js
Add with the other requires:
```js
const premiumRouter = require('./premium');
```
Add before the generic 404 handler:
```js
app.use('/premium', premiumRouter);
```
Keep PORT at 6988 and preserve all existing YouTube/APK/movie routes.

## Environment
Set PREMIUM_USERNAME, PREMIUM_PASSWORD_HASH, and PREMIUM_SESSION_SECRET (at least 32 random characters) in the backend host environment. Generate the password hash locally with:
```bash
node premium/create-password-hash.js
```
The script prints a salt:hash value for PREMIUM_PASSWORD_HASH. Never commit credentials or paste them into HTML/JS.

Existing service credentials remain server-side. The dashboard returns only configured/not-configured status, never secret values.

## Current scope
Implemented: lamp pull switch, dragon 3-tap + guardians 2-tap sequence, login UI, scrypt password verification, signed HttpOnly SameSite=Strict session cookie, login throttling, session check, logout, and authenticated dashboard status API.
Not yet connected: actual Premium movie/YouTube operations, API-key create/update/revoke controls, and privileged service start/stop actions. Those must be wired to the real backend modules before being represented as operational.
Use HTTPS before entering real credentials. Do not expose the login over plain public HTTP.
