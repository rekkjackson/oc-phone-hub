/* OC Phone Hub: Homeworks connection.
   Same sign-in as the estimator: OAuth 2.1 code + PKCE, no client secret, through the oc-relay Cloudflare Worker
   (Homeworks does not accept requests from web pages). Access token 1 h, refresh 14 days, rotating.
   Kept under its own storage key so it never disturbs the estimator's sign-in on the same github.io address. */
(function (root) {
  const LS = 'ochub-hw';
  const st = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } };
  const put = o => localStorage.setItem(LS, JSON.stringify(Object.assign(st(), o)));
  const ISS = () => (localStorage.getItem('ochub-hw-iss') || 'https://api.home.works').replace(/\/$/, '');
  const normRelay = v => { v = (v || '').trim().replace(/\s+/g, ''); if (!v) return ''; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; try { return new URL(v).origin; } catch (e) { return v.replace(/\/+$/, ''); } };
  // reuse the estimator's relay address if this app has none of its own (same github.io origin shares storage)
  const RELAY = () => normRelay(localStorage.getItem('ochub-hw-relay') || localStorage.getItem('oce-hw-relay'));
  const setRelay = v => localStorage.setItem('ochub-hw-relay', normRelay(v));
  const API = () => RELAY() || ISS();
  const GQL = () => API() + '/graphql';
  const REDIR = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));

  class HWError extends Error { constructor(code, message, step) { super(message); this.code = code; this.step = step; } }
  async function call(url, init, step) {
    try { return await fetch(url, init); }
    catch (e) {
      if (!navigator.onLine) throw new HWError('offline', 'No connection. It will send when you are back online.', step);
      throw new HWError('blocked', RELAY() ? `The relay did not answer (${step}). Check the relay address in Settings.` : 'Homeworks does not accept requests from web pages. Add the relay address in Settings.', step);
    }
  }

  async function register() {
    const s = st(); if (s.client_id && s.redirect === REDIR() && s.iss === ISS()) return s.client_id;
    const r = await call(API() + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      client_name: 'OC Phone Hub', redirect_uris: [REDIR()], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) }, 'registration');
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.client_id) throw new HWError('register', 'Homeworks refused the app registration (' + r.status + '): ' + (j.error_description || j.message || j.error || 'no details'), 'registration');
    put({ client_id: j.client_id, redirect: REDIR(), iss: ISS() });
    return j.client_id;
  }
  async function connect() {
    const client_id = await register();
    const verifier = rand(48), state = rand(16);
    const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    put({ verifier, state });
    const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: REDIR(), scope: 'openid company', state, code_challenge: challenge, code_challenge_method: 'S256' });
    location.href = ISS() + '/oauth/authorize?' + q;
  }
  async function handleCallback() {
    const u = new URL(location.href), code = u.searchParams.get('code'), state = u.searchParams.get('state'), err = u.searchParams.get('error');
    if (!code && !err) return null;
    const clean = () => window.history.replaceState(null, '', REDIR() + location.hash);
    const s = st();
    if (err) { clean(); return { ok: false, message: 'Homeworks sign-in was cancelled: ' + (u.searchParams.get('error_description') || err) }; }
    if (!s.state || state !== s.state) { clean(); return { ok: false, message: 'Sign-in did not match this device. Tap Connect again.' }; }
    const r = await call(API() + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIR(), client_id: s.client_id, code_verifier: s.verifier }) }, 'sign-in');
    const j = await r.json().catch(() => ({}));
    clean();
    if (!r.ok || !j.access_token) return { ok: false, message: 'Homeworks did not issue a sign-in: ' + (j.error_description || j.error || r.status) };
    save(j); put({ verifier: null, state: null });
    await loadMe();
    return { ok: true, message: 'Connected to Homeworks' + (st().userName ? ' as ' + st().userName : '') + '.' };
  }
  async function loadMe() {
    try {
      const d = await gql('query Me { company { name } currentUser { id firstName lastName role } }');
      const u = d.currentUser || {};
      put({ company: d.company && d.company.name, userId: u.id, userName: [u.firstName, u.lastName].filter(Boolean).join(' '), role: u.role });
    } catch (e) { }
  }
  function save(j) {
    put({ access: j.access_token, refresh: j.refresh_token || st().refresh, exp: Date.now() + ((j.expires_in || 3600) - 60) * 1000, rexp: j.refresh_token ? Date.now() + 14 * 86400 * 1000 : st().rexp });
  }
  // one renewal at a time: Homeworks refresh tokens rotate, so two renewals racing would sign the device out
  let renewing = null;
  async function token() {
    const s = st();
    if (s.access && s.exp > Date.now()) return s.access;
    if (renewing) return renewing;
    renewing = renew().finally(() => { renewing = null; });
    return renewing;
  }
  async function renew() {
    const s = st();
    if (s.access && s.exp > Date.now()) return s.access;
    if (!s.refresh) throw new HWError('signin', 'Not connected to Homeworks. Connect in Settings.', 'token');
    const r = await call(API() + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.client_id }) }, 'refresh');
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) { put({ access: null, refresh: null }); throw new HWError('signin', 'The Homeworks sign-in has expired. Connect again in Settings.', 'refresh'); }
    save(j); return j.access_token;
  }
  async function gql(query, variables) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const t = await token();
      const r = await call(GQL(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(variables ? { query, variables } : { query }) }, 'request');
      if (r.status === 401 && attempt === 0) { put({ exp: 0 }); continue; }
      const j = await r.json().catch(() => null);
      if (!j) throw new HWError('server', `Homeworks answered ${r.status} without data.`, 'request');
      if (j.errors && j.errors.length) throw new HWError('graphql', j.errors.map(x => x.message).join('; '), 'request');
      if (!r.ok) throw new HWError('server', `Homeworks answered ${r.status}.`, 'request');
      return j.data;
    }
  }
  const status = () => { const s = st(); return { connected: !!(s.refresh || (s.access && s.exp > Date.now())), company: s.company, userId: s.userId, userName: s.userName, role: s.role, relay: RELAY() }; };
  const disconnect = () => put({ access: null, refresh: null, exp: 0, rexp: 0 });

  // ---------- phone hub reads ----------
  const digits = s => String(s || '').replace(/\D/g, '');
  const CF = 'id fullName firstName email phone cell address { street1 city zip } properties { id name address { street1 city } } source { name }';
  async function searchCustomers(q) {
    q = String(q || '').trim(); const d = digits(q), OR = [];
    if (d.length >= 7) { const t = d.slice(-7), dash = t.slice(0, 3) + '-' + t.slice(3); [t, dash, t.slice(0, 3) + '.' + t.slice(3), t.slice(0, 3) + ' ' + t.slice(3)].forEach(v => { OR.push({ phone: { contains: v } }, { cell: { contains: v } }); }); OR.push({ cellFull: { contains: d.slice(-10) } }); }
    else if (q.includes('@')) OR.push({ email: { equals: q } });
    else if (q.length >= 2) OR.push({ fullName: { contains: q } });
    if (!OR.length) return [];
    return (await gql(`query S($w: CustomerFilter) { customers(take: 10, where: $w) { ${CF} } }`, { w: { isDeleted: false, OR } })).customers || [];
  }
  async function custHistory(id, from, today) {
    // upcoming and recent jobs come from two root lists (a relation asked twice with different filters returns empty)
    const EV = 'id title type status startDate startTime';
    const d = await gql(`query H($id: SafeInt!, $from: Date!, $today: Date!) {
      customers(take: 1, where: { id: { equals: $id } }) { ${CF}
        estimates(take: 15, orderBy: [{ date: desc }]) { id number title status total date isSent hasBeenViewed }
        callNotes(take: 50) { id notes createdAt author { firstName } } }
      up: events(take: 10, where: { isDeleted: false, customerId: { equals: $id }, startDate: { gte: $today } }, orderBy: [{ startDate: asc }]) { ${EV} }
      past: events(take: 10, where: { isDeleted: false, customerId: { equals: $id }, startDate: { gte: $from, lt: $today } }, orderBy: [{ startDate: desc }]) { ${EV} } }`, { id, from, today });
    const c = (d.customers || [])[0]; if (!c) return null;
    c.callNotes = (c.callNotes || []).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 3)
      .map(n => Object.assign(n, { notes: String(n.notes || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim() }));
    c.upcoming = d.up || []; c.recent = d.past || [];
    c.events = c.upcoming.concat(c.recent);
    return c;
  }
  async function users() { return (await gql('query U { users { id firstName lastName role } }')).users || []; }
  async function todos(userId, from, until) {
    // only the last 30 days of overdue: older open to-dos are history, same rule as the daily brief
    const w = { isDeleted: false, type: { equals: 'TODO' }, status: { in: ['OPEN', 'WAITLISTED'] }, startDate: { gte: from, lte: until } };
    if (userId) w.users = { id: { equals: userId } };
    return (await gql(`query T($w: EventFilter) { events(take: 300, where: $w, orderBy: [{ startDate: asc }]) { id title description status startDate startTime category { name } customer { id fullName phone cell } users { id firstName } } }`, { w })).events || [];
  }
  async function pendingEstimates() {
    return (await gql('query E { estimates(take: 300, where: { isDeleted: false, isArchived: false, status: { equals: PENDING } }, orderBy: [{ date: asc }]) { id number title total date hasBeenViewed customer { id fullName phone cell callNotes(take: 20) { createdAt } } } }')).estimates || [];
  }

  // ---------- phone hub writes ----------
  async function createCustomer(i) { return (await gql('mutation C($i: CustomerInput!) { createCustomer(input: $i) { id fullName } }', { i })).createCustomer; }
  async function createProperty(i) { return (await gql('mutation P($i: PropertyInput!) { createProperty(input: $i) { id name } }', { i })).createProperty; }
  async function callNote(customerId, notes) { return (await gql('mutation N($c: SafeInt!, $i: CreateCustomerCallNoteInput!) { createCustomerCallNote(customerId: $c, input: $i) { id } }', { c: customerId, i: { notes } })).createCustomerCallNote; }
  async function createEvent(i) { return (await gql('mutation V($i: CreateEventInput!) { createEvent(input: $i) { id title startDate } }', { i })).createEvent; }
  async function closeEvent(id) { return (await gql('mutation X($id: SafeInt!) { closeEvent(eventId: $id) { id status } }', { id })).closeEvent; }
  async function reschedule(id, startDate) { return (await gql('mutation R($id: SafeInt!, $d: LocalDate!) { scheduleEvent(eventId: $id, startDate: $d) { id startDate } }', { id, d: startDate })).scheduleEvent; }

  const warm = () => token().catch(() => { });
  root.HW = { warm, connect, handleCallback, loadMe, status, disconnect, gql, setRelay, RELAY, HWError,
    searchCustomers, history: custHistory, users, todos, pendingEstimates, createCustomer, createProperty, callNote, createEvent, closeEvent, reschedule, digits };
})(window);
