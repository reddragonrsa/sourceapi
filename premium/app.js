'use strict';
const $ = id => document.getElementById(id);
async function api(path, options = {}) {
  const response = await fetch('/premium' + path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({ success: false, error: 'Unexpected server response' }));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function setMessage(id, message) { const el = $(id); if (el) el.textContent = message || ''; }
const oauthResult = new URLSearchParams(window.location.search).get('oauth');
if (oauthResult) {
  const oauthMessages = {
    success: 'Signed in successfully. Opening your dashboard…',
    pending: 'Your Premium registration is pending owner approval.',
    revoked: 'This customer account has been revoked. Contact the owner.',
    'google-not-configured': 'Google sign-in is not configured on the backend yet.',
    'github-not-configured': 'GitHub sign-in is not configured on the backend yet.',
    'oauth-not-configured': 'Social sign-in is not configured on the backend yet.',
    'oauth-failed': 'Social sign-in failed. Please try again.',
    'oauth-email-unverified': 'The provider did not return a verified email address.',
    'oauth-state-invalid': 'The sign-in request expired or could not be verified. Please try again.'
  };
  setMessage('oauthMessage', oauthMessages[oauthResult] || 'Social sign-in could not be completed.');
  if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname);
}
function showAuth() {
  $('auth').classList.remove('hide');
  $('dashboard').classList.remove('show');
}
function customerRow(email, action, label) {
  const row = document.createElement('div');
  row.className = 'customer-row';
  const name = document.createElement('span');
  name.textContent = email;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await api('/api/customers/' + action, { method: 'POST', body: JSON.stringify({ email }) });
      await showDashboard();
    } catch (error) {
      alert(error.message);
      button.disabled = false;
    }
  });
  row.append(name, button);
  return row;
}
async function showDashboard() {
  const session = await api('/api/session');
  if (!session.authenticated) { showAuth(); return; }
  const info = await api('/api/dashboard');
  $('auth').classList.add('hide');
  $('dashboard').classList.add('show');
  $('welcome').textContent = session.email + ' · ' + (session.role === 'owner' ? 'Premium+Owner' : 'Premium Customer');
  $('movieStatus').textContent = info.services.movies ? 'CONFIGURED' : 'NEEDS SERVER CONFIG';
  $('youtubeStatus').textContent = info.services.youtube ? 'CONFIGURED' : 'NEEDS SERVER CONFIG';
  const ownerPanel = $('ownerPanel');
  ownerPanel.style.display = session.role === 'owner' ? 'block' : 'none';
  if (session.role === 'owner') {
    const pending = $('pendingCustomers');
    const active = $('activeCustomers');
    pending.replaceChildren();
    active.replaceChildren();
    const pTitle = document.createElement('b');
    pTitle.textContent = 'Pending registrations (' + info.pendingCustomers.length + ')';
    pending.append(pTitle);
    if (!info.pendingCustomers.length) {
      const empty = document.createElement('p'); empty.className = 'sub'; empty.textContent = 'No pending registrations.'; pending.append(empty);
    } else {
      info.pendingCustomers.forEach(c => pending.append(customerRow(c.email, 'approve', 'Approve Premium')));
    }
    const aTitle = document.createElement('b');
    aTitle.textContent = 'Active Premium customers (' + info.activeCustomers.length + ')';
    active.append(aTitle);
    if (!info.activeCustomers.length) {
      const empty = document.createElement('p'); empty.className = 'sub'; empty.textContent = 'No approved customers yet.'; active.append(empty);
    } else {
      info.activeCustomers.forEach(c => active.append(customerRow(c.email, 'revoke', 'Revoke access')));
    }
  }
}
$('login').addEventListener('submit', async event => {
  event.preventDefault();
  setMessage('error', '');
  const button = $('login').querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'CHECKING…';
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify({ email: $('email').value, password: $('password').value }) });
    await showDashboard();
  } catch (error) { setMessage('error', error.message); }
  finally { button.disabled = false; button.textContent = 'UNLOCK DASHBOARD'; }
});
$('showAddCustomer').addEventListener('click', () => {
  $('addCustomerForm').classList.toggle('hide');
  $('customerEmail').focus();
});
$('addCustomerForm').addEventListener('submit', async event => {
  event.preventDefault();
  setMessage('createCustomerError', '');
  $('newCustomerCode').classList.add('hide');
  const button = $('addCustomerForm').querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'CREATING…';
  try {
    const result = await api('/api/customers/create', {
      method: 'POST',
      body: JSON.stringify({ email: $('customerEmail').value })
    });
    $('issuedCode').textContent = result.loginCode;
    $('newCustomerCode').classList.remove('hide');
    $('customerEmail').value = '';
    await showDashboard();
    $('newCustomerCode').classList.remove('hide');
  } catch (error) {
    setMessage('createCustomerError', error.message);
  } finally {
    button.disabled = false;
    button.textContent = 'CREATE CUSTOMER ACCOUNT';
  }
});
$('copyCustomerCode').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('issuedCode').textContent);
    setMessage('copyStatus', ' Copied!');
  } catch {
    setMessage('copyStatus', ' Select the code above and copy it manually.');
  }
});
$('register').addEventListener('submit', async event => {
  event.preventDefault();
  setMessage('registerError', '');
  const button = $('register').querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'SENDING…';
  try {
    const result = await api('/api/register', { method: 'POST', body: JSON.stringify({ email: $('newEmail').value, password: $('newPassword').value }) });
    setMessage('registerError', result.message);
    $('newPassword').value = '';
  } catch (error) { setMessage('registerError', error.message); }
  finally { button.disabled = false; button.textContent = 'REQUEST PREMIUM ACCESS'; }
});
$('logout').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST' }); $('password').value = ''; showAuth(); }
  catch (error) { alert(error.message); }
});
showDashboard().catch(() => showAuth());
