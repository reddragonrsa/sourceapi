'use strict';
const $ = id => document.getElementById(id);
async function api(path, options = {}) {
  const response = await fetch('/premium' + path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = await response.json().catch(() => ({ success: false, error: 'Unexpected server response' }));
  if (!response.ok) throw new Error(data.error || data.message || 'Request failed');
  return data;
}
function setMessage(id, message) { const el = $(id); if (el) el.textContent = message || ''; }
const oauthResult = new URLSearchParams(window.location.search).get('oauth');
if (oauthResult) {
  const messages = { success:'Signed in successfully. Opening your dashboard…', pending:'Your Premium registration is pending owner approval.', revoked:'This customer account has been revoked. Contact the owner.', 'google-not-configured':'Google sign-in is not configured yet.', 'github-not-configured':'GitHub sign-in is not configured yet.', 'oauth-not-configured':'Social sign-in is not configured yet.', 'oauth-failed':'Social sign-in failed. Please try again.', 'oauth-email-unverified':'The provider did not return a verified email address.', 'oauth-state-invalid':'The sign-in request expired or could not be verified. Please try again.' };
  setMessage('oauthMessage', messages[oauthResult] || 'Social sign-in could not be completed.');
  if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname);
}
let codeRequested = false;
function showAuth() { $('auth').classList.remove('hide'); $('dashboard').classList.remove('show'); }
function customerRow(email, action, label) {
  const row = document.createElement('div'); row.className = 'customer-row';
  const name = document.createElement('span'); name.textContent = email;
  const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await api('/api/customers/' + action, { method:'POST', body:JSON.stringify({ email }) }); await showDashboard(); }
    catch (error) { alert(error.message); button.disabled = false; }
  });
  row.append(name,button); return row;
}
async function showDashboard() {
  const session = await api('/api/session');
  if (!session.authenticated) { showAuth(); return; }
  const info = await api('/api/dashboard');
  $('auth').classList.add('hide'); $('dashboard').classList.add('show');
  $('welcome').textContent = session.email + ' · ' + (session.role === 'owner' ? 'Premium+Owner' : 'Premium Customer');
  $('movieStatus').textContent = info.services.movies ? 'CONFIGURED' : 'NEEDS SERVER CONFIG';
  $('youtubeStatus').textContent = info.services.youtube ? 'CONFIGURED' : 'NEEDS SERVER CONFIG';
  $('ownerPanel').style.display = session.role === 'owner' ? 'block' : 'none';
  if (session.role === 'owner') {
    const pending = $('pendingCustomers'), active = $('activeCustomers'); pending.replaceChildren(); active.replaceChildren();
    const pTitle = document.createElement('b'); pTitle.textContent = 'Pending registrations (' + info.pendingCustomers.length + ')'; pending.append(pTitle);
    if (!info.pendingCustomers.length) { const empty = document.createElement('p'); empty.className='sub'; empty.textContent='No pending registrations.'; pending.append(empty); }
    else info.pendingCustomers.forEach(c => pending.append(customerRow(c.email,'approve','Approve Premium')));
    const aTitle = document.createElement('b'); aTitle.textContent = 'Active Premium customers (' + info.activeCustomers.length + ')'; active.append(aTitle);
    if (!info.activeCustomers.length) { const empty = document.createElement('p'); empty.className='sub'; empty.textContent='No approved customers yet.'; active.append(empty); }
    else info.activeCustomers.forEach(c => active.append(customerRow(c.email,'revoke','Revoke access')));
  }
}
$('emailLogin').addEventListener('submit', async event => {
  event.preventDefault(); setMessage('error','');
  const email = $('email').value.trim().toLowerCase(), button = $('emailAction'); button.disabled = true;
  try {
    if (!codeRequested) {
      const result = await api('/api/email/request-code',{method:'POST',body:JSON.stringify({email})});
      codeRequested = true; $('codeStep').classList.remove('hide'); $('emailCode').required = true;
      $('emailHint').textContent = result.message + ' The code expires in 10 minutes.';
      button.textContent = 'VERIFY CODE AND SIGN IN'; $('emailCode').focus();
    } else {
      const result = await api('/api/email/verify-code',{method:'POST',body:JSON.stringify({email,code:$('emailCode').value})});
      if (result.pending) { setMessage('error',result.message); return; }
      await showDashboard();
    }
  } catch (error) { setMessage('error',error.message); }
  finally { button.disabled = false; }
});
$('showAddCustomer').addEventListener('click', () => { $('addCustomerForm').classList.toggle('hide'); $('customerEmail').focus(); });
$('addCustomerForm').addEventListener('submit', async event => {
  event.preventDefault(); setMessage('createCustomerError','');
  const button = $('addCustomerForm').querySelector('button[type="submit"]'); button.disabled = true;
  try {
    const result = await api('/api/customers/create',{method:'POST',body:JSON.stringify({email:$('customerEmail').value})});
    setMessage('createCustomerError',result.message); $('customerEmail').value=''; await showDashboard();
  } catch (error) { setMessage('createCustomerError',error.message); }
  finally { button.disabled = false; }
});
$('logout').addEventListener('click', async () => {
  try {
    await api('/api/logout',{method:'POST'});
    $('emailCode').value=''; $('emailCode').required=false; $('codeStep').classList.add('hide');
    $('emailAction').textContent='CONTINUE WITH EMAIL'; $('emailHint').textContent="We'll email you a one-time sign-in code. No password needed.";
    codeRequested=false; showAuth();
  } catch (error) { alert(error.message); }
});
showDashboard().catch(() => showAuth());
