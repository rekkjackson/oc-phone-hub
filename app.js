/* OC Phone Hub: live-call capture for Outside Concepts.
   Calls: find the caller, follow the script, tap chips, Log it -> written straight into Homeworks with the right to-dos.
   Admin: today's Homeworks to-dos and pending estimates. Settings: connection and who's who (Estimator only).
   Nothing is stored anywhere but this device and Homeworks. */
(function () {
  'use strict';
  const TZ = 'America/Vancouver';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = {
    get(k, d) { try { const v = localStorage.getItem('ochub-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('ochub-' + k, JSON.stringify(v)); } catch (e) { } },
  };
  const toast = (msg, bad) => { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', bad ? 6000 : 3000); };

  // ---------- dates (company time zone) ----------
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const nowTime = (addH = 0) => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(Date.now() + addH * 3600e3)); const h = p.find(x => x.type === 'hour').value, m = p.find(x => x.type === 'minute').value; return `${h === '24' ? '00' : h}:${m}:00`; };
  const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const addBiz = (d, n) => { let x = d; while (n > 0) { x = addDays(x, 1); const w = new Date(x + 'T12:00:00Z').getUTCDay(); if (w !== 0 && w !== 6) n--; } return x; };
  const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  const niceDate = d => { if (!d) return ''; const t = today(); if (d === t) return 'Today'; if (d === addDays(t, 1)) return 'Tomorrow'; if (d === addDays(t, -1)) return 'Yesterday'; return new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); };
  const niceTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
  const fullDate = d => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
  const money = v => v == null || v === '' ? '' : '$' + Number(v).toLocaleString('en-CA', { maximumFractionDigits: 0 });
  const fmtPhone = s => { const d = HW.digits(s).replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (s || ''); };
  const tel = s => { const d = HW.digits(s).replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? '+1' + d : ''; };

  // ---------- state ----------
  let FLOWS = null;
  const S = {
    mode: null,          // calls | admin | settings
    tab: 'todos',        // admin tab: todos | estimates
    draft: null,         // current capture
    results: [], searching: false,
    users: ls.get('users', []),
  };
  const cfg = () => {
    const c = Object.assign({ estimator: null, lyndsie: null, me: null, everyone: false }, ls.get('cfg', {}));
    // settings saved before the rename used 'dave'
    if (c.dave && !c.estimator) c.estimator = c.dave; if (c.me === 'dave') c.me = 'estimator'; delete c.dave;
    return c;
  };
  const setCfg = o => ls.set('cfg', Object.assign(cfg(), o));
  const whoAmI = () => { const c = cfg(), id = HW.status().userId; if (c.me) return c.me; if (id && id === c.estimator) return 'estimator'; if (id && id === c.lyndsie) return 'lyndsie'; return 'estimator'; };
  const isEstimator = () => whoAmI() === 'estimator' || HW.status().role === 'OWNER';
  const ownerId = who => cfg()[who] || HW.status().userId;
  const typeOf = id => FLOWS.types.find(t => t.id === id);
  // Call-type colour + icon so each card reads at a glance. flows.json can override with "color" and "icon" on a type.
  const IC = {
    lead: '<path d="M15 19v-1.5A3.5 3.5 0 0 0 11.5 14h-5A3.5 3.5 0 0 0 3 17.5V19"/><circle cx="9" cy="7.5" r="3.5"/><path d="M19 8v6M16 11h6"/>',
    estimate: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/><path d="M12 10.5v7M14 12h-2.75a1.25 1.25 0 0 0 0 2.5h1.5a1.25 1.25 0 0 1 0 2.5H10"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="1.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>',
    home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
    wrench: '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L3.8 17.2a1.6 1.6 0 0 0 2.3 2.3l5.4-5.4a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.3-.6-.6-2.3z"/>',
    urgent: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/>',
    truck: '<path d="M2.5 6.5h11v10h-11z"/><path d="M13.5 10h4l3 3.5v3h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    block: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
    phone: '<path d="M20.5 16.4v2.6a1.7 1.7 0 0 1-1.9 1.7 17 17 0 0 1-7.4-2.6 16.7 16.7 0 0 1-5.1-5.1A17 17 0 0 1 3.3 5.4 1.7 1.7 0 0 1 5 3.5h2.6a1.7 1.7 0 0 1 1.7 1.5c.1.8.3 1.6.6 2.4a1.7 1.7 0 0 1-.4 1.8L8.4 10.3a13.6 13.6 0 0 0 5.1 5.1l1.1-1.1a1.7 1.7 0 0 1 1.8-.4c.8.3 1.6.5 2.4.6a1.7 1.7 0 0 1 1.5 1.7z"/>'
  };
  const LOOK = { new_lead: ['#2e8b2a', 'lead'], estimate: ['#1f6fb2', 'estimate'], scheduling: ['#6a4bb5', 'calendar'], existing: ['#0f8379', 'home'],
    issue: ['#c26a00', 'wrench'], urgent: ['#c0281c', 'urgent'], vendor: ['#7a5a32', 'truck'], other: ['#6b7280', 'block'] };
  const look = t => { const l = (t && LOOK[t.id]) || ['#4b5a4e', 'phone']; return { c: (t && t.color) || l[0], svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[(t && t.icon) || l[1]] || IC.phone}</svg>` }; };

  const blankDraft = (type) => ({ id: 'c' + Date.now().toString(36), type: type || null, customer: null, hist: null, values: {}, outcome: null, urgent: false, started: Date.now() });
  const saveDraft = () => ls.set('draft', S.draft);

  // ---------- outbox: captures waiting to send, resumable step by step ----------
  const outbox = () => ls.get('outbox', []);
  const setOutbox = v => ls.set('outbox', v);
  const logList = () => ls.get('log', []).filter(x => x.day === today() || x.status !== 'done');
  const pushLog = item => { const all = ls.get('log', []).filter(x => x.id !== item.id); all.unshift(item); ls.set('log', all.slice(0, 200)); };

  // ---------- templates ----------
  function optLabel(v) { return Array.isArray(v) ? v.join(', ') : (v === true ? 'Yes' : v === false ? '' : (v || '')); }
  function fill(tpl, d) {
    const v = d.values, t = typeOf(d.type) || {};
    const map = {
      name: (d.customer && d.customer.fullName) || v.name || v.company || 'Unknown caller',
      first: (d.customer && d.customer.firstName) || String(v.name || '').split(' ')[0],
      phone: fmtPhone(v.phone || (d.customer && (d.customer.cell || d.customer.phone))),
      estimate: v.estimate ? `#${v.estimate.number}${v.estimate.title ? ' ' + v.estimate.title : ''}${v.estimate.total ? ' ' + money(v.estimate.total) : ''}` : '',
      type: t.label || '',
    };
    return tpl.replace(/\{(\w+)\}/g, (m, k) => {
      if (k in map) return map[k];
      const x = v[k]; if (x && typeof x === 'object' && !Array.isArray(x)) return x.title || x.label || '';
      return optLabel(x);
    }).replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
  }
  function summary(d) {
    const t = typeOf(d.type), out = t.outcomes.find(o => o.id === d.outcome) || {}, who = cfg().me ? (cfg().me === 'lyndsie' ? 'Lyndsie' : 'Estimator') : (HW.status().userName || 'Estimator');
    const lines = [`[Phone Hub] ${t.label}${out.label ? ': ' + out.label : ''}${d.urgent ? ' (URGENT)' : ''}. Logged by ${who}.`];
    t.steps.forEach(s => s.fields.forEach(f => {
      let x = d.values[f.key]; if (x == null || x === '' || x === false || (Array.isArray(x) && !x.length)) return;
      if (f.type === 'estimate') x = `#${x.number} ${x.title || ''} ${money(x.total)}`.trim();
      else if (f.type === 'job') x = `${x.title || 'visit'} (${fullDate(x.startDate)})`;
      else if (f.type === 'address') x = [x.street1, x.city].filter(Boolean).join(', ');
      else if (f.type === 'date') x = fullDate(x);
      else if (f.type === 'time') x = niceTime(x);
      else if (f.type === 'phone') x = fmtPhone(x);
      else x = optLabel(x);
      if (x) lines.push(`${f.label}: ${x}`);
    }));
    return lines.join('\n');
  }
  function dueOf(spec, d) {
    const t = today(); let date = t, time = null;
    spec = spec || '+0';
    if (spec.startsWith('field:')) { const [k, fb] = spec.slice(6).split('|'); const v = d.values[k]; if (v) return { date: v < t ? t : v }; spec = fb || '+0'; }
    if (spec.startsWith('before:')) { const [, k, n] = spec.split(':'); const v = d.values[k]; if (v) { const x = addDays(v, -Number(n || 1)); return { date: x < t ? t : x }; } return { date: t }; }
    let m;
    if ((m = spec.match(/^\+(\d+)h$/))) { const add = Number(m[1]); time = nowTime(add); if (time < nowTime(0)) date = addDays(t, 1); return { date, time }; }
    if ((m = spec.match(/^\+(\d+)b$/))) return { date: addBiz(t, Number(m[1])) };
    if ((m = spec.match(/^\+(\d+)$/))) return { date: addDays(t, Number(m[1])) };
    return { date: t };
  }

  // turn the draft into an ordered list of Homeworks steps (done once, at Log it, so a retry never repeats a step)
  function plan(d) {
    const t = typeOf(d.type), out = t.outcomes.find(o => o.id === d.outcome); const steps = [];
    const acts = (out && out.actions) || [];
    acts.forEach(a => {
      if (a.do === 'customer' && !d.customer && !t.noCustomer) steps.push({ do: 'customer' });
      else if (a.do === 'property' && !t.noCustomer && d.values.address && d.values.address.street1 && !matchingProperty(d)) steps.push({ do: 'property' });
      else if (a.do === 'note' && !t.noCustomer && (!a.onlyExisting || d.customer)) steps.push({ do: 'note', notes: summary(d) });
      else if (a.do === 'meeting') {
        const date = d.values[a.date]; if (!date) return;
        steps.push({ do: 'event', input: { type: 'MEETING', title: fill(a.title, d), startDate: date, startTime: d.values[a.time] ? d.values[a.time] + (d.values[a.time].length === 5 ? ':00' : '') : undefined, budgetedHours: a.hours || 1, categoryId: FLOWS.categories[a.category], userIds: [ownerId(a.owner)], description: summary(d) } });
      }
      else if (a.do === 'todo') {
        const due = dueOf(a.due, d);
        steps.push({ do: 'event', input: { type: 'TODO', title: '[Hub] ' + fill(a.title, d), startDate: due.date, startTime: due.time || undefined, categoryId: FLOWS.categories[a.category], userIds: [ownerId(a.owner)], description: summary(d) } });
      }
    });
    if (d.urgent && !acts.some(a => a.do === 'todo' && a.owner === 'estimator')) steps.push({ do: 'event', input: { type: 'TODO', title: '[Hub] URGENT: ' + fill('{name}', d), startDate: today(), startTime: nowTime(0), categoryId: FLOWS.categories.callback, userIds: [ownerId('estimator')], description: summary(d) } });
    return steps;
  }
  function matchingProperty(d) {
    const a = d.values.address, c = d.customer; if (!a || !c) return null;
    const k = String(a.street1 || '').toLowerCase().slice(0, 12);
    return (c.properties || []).find(p => String((p.address && p.address.street1) || p.name || '').toLowerCase().startsWith(k)) || null;
  }

  async function runCapture(item) {
    // item: { id, draft, steps, ctx:{customerId, propertyId}, done:[results] }
    const d = item.draft, ctx = item.ctx || (item.ctx = {}), done = item.done || (item.done = []);
    if (d.customer) ctx.customerId = d.customer.id;
    const mp = matchingProperty(d); if (mp) ctx.propertyId = mp.id;
    for (let i = done.length; i < item.steps.length; i++) {
      const s = item.steps[i]; let r;
      if (s.do === 'customer') {
        const v = d.values, src = (FLOWS.sources.find(x => x.label === v.source) || {}).id;
        // the first try may have reached Homeworks before the connection dropped: reuse that customer
        const look = HW.digits(v.phone).length >= 7 ? v.phone : v.email;
        if (look) { const hit = (await HW.searchCustomers(look)).find(c => String(c.fullName || '').trim().toLowerCase() === String(v.name || '').trim().toLowerCase()); if (hit) { ctx.customerId = hit.id; done.push({ do: 'customer', id: hit.id, label: 'Customer found: ' + hit.fullName }); item.done = done; saveOut(item); continue; } }
        const phone = HW.digits(v.phone).length >= 10 ? fmtPhone(v.phone) : undefined;
        r = await HW.createCustomer({ fullName: v.name, email: v.email || undefined, cell: phone, phone, address: v.address && v.address.street1 ? { street1: v.address.street1, city: v.address.city || undefined, state: 'BC', country: 'CA' } : undefined, sourceId: src || undefined });
        ctx.customerId = r.id; done.push({ do: 'customer', id: r.id, label: 'Customer created: ' + r.fullName });
      } else if (s.do === 'property') {
        const a = d.values.address;
        r = await HW.createProperty({ customerId: ctx.customerId, name: a.street1, address: { street1: a.street1, city: a.city || undefined, state: 'BC', country: 'CA' } });
        ctx.propertyId = r.id; done.push({ do: 'property', id: r.id, label: 'Property added: ' + r.name });
      } else if (s.do === 'note') {
        r = await HW.callNote(ctx.customerId, s.notes); done.push({ do: 'note', id: r.id, label: 'Call note saved' });
      } else if (s.do === 'event') {
        const input = Object.assign({}, s.input);
        if (ctx.customerId && !(typeOf(d.type) || {}).noCustomer) input.customerId = ctx.customerId;
        if (ctx.propertyId) input.propertyId = ctx.propertyId;
        Object.keys(input).forEach(k => input[k] === undefined && delete input[k]);
        r = await HW.createEvent(input); done.push({ do: 'event', id: r.id, label: (input.type === 'MEETING' ? 'Booked: ' : 'To-do: ') + r.title.replace(/^\[Hub\] /, '') + ' (' + niceDate(r.startDate) + ')' });
      }
      item.done = done; saveOut(item);
    }
    return item;
  }
  function saveOut(item) { const ob = outbox(); const i = ob.findIndex(x => x.id === item.id); if (i >= 0) { ob[i] = item; setOutbox(ob); } }

  const SENDING = new Set();
  async function sendItem(item) {
    if (SENDING.has(item.id)) return item; SENDING.add(item.id);
    try { return await sendItemNow(item); } finally { SENDING.delete(item.id); }
  }
  async function sendItemNow(item) {
    item.status = 'sending'; item.error = null; saveOut(item); pushLog(logEntry(item));
    try { await runCapture(item); item.status = 'done'; setOutbox(outbox().filter(x => x.id !== item.id)); }
    catch (e) { item.status = e.code === 'offline' || e.code === 'blocked' ? 'queued' : 'error'; item.error = e.message; saveOut(item); }
    pushLog(logEntry(item));
    return item;
  }
  function logEntry(item) {
    const d = item.draft, t = typeOf(d.type) || {};
    return { id: item.id, day: today(), at: item.at, type: t.label, name: fill('{name}', d), outcome: ((t.outcomes || []).find(o => o.id === d.outcome) || {}).label, urgent: d.urgent, status: item.status, error: item.error, done: (item.done || []).map(x => x.label), steps: item.steps.length, customerId: (item.ctx || {}).customerId };
  }
  async function flush() {
    if (!navigator.onLine || !HW.status().connected) return;
    for (const item of outbox()) await sendItem(item);
    if (S.mode === 'calls' && !S.draft.type) render();
  }

  // ---------- top bar ----------
  function renderTop() {
    const st = HW.status(), ob = outbox().length;
    $('#modes').innerHTML = [['calls', 'Calls'], ['admin', 'Admin']].concat(isEstimator() ? [['settings', 'Settings']] : []).map(([k, l]) => `<button class="mode${S.mode === k ? ' on' : ''}" data-mode="${k}">${l}</button>`).join('');
    $('#who').innerHTML = st.connected ? `<span class="dot ok"></span>${esc(st.userName || 'Connected')}${ob ? ` <span class="pill warn">${ob} waiting</span>` : ''}` : `<button class="btn sm light" data-go="settings">Connect Homeworks</button>`;
  }

  // ---------- CALLS ----------
  function renderCalls() {
    const d = S.draft, t = d.type && typeOf(d.type);
    const groups = FLOWS.types;
    const quick = `<div class="quick">${groups.map((x, i) => { const L = look(x); return `<button class="qt${d.type === x.id ? ' on' : ''}${d.suggest === x.id && d.type !== x.id ? ' sug' : ''}${x.id === 'urgent' ? ' urgent' : ''}" data-type="${x.id}" style="--tc:${L.c}" title="Alt+${i + 1}"><span class="qi">${L.svg}</span><span class="qx"><b>${esc(x.label)}</b><span>${esc(x.desc)}</span></span>${d.suggest === x.id && d.type !== x.id ? '<em class="qs">Suggested</em>' : ''}</button>`; }).join('')}</div>`;
    const left = `<section class="pane caller">
      <div class="searchrow">
        <input id="q" type="search" inputmode="search" autocomplete="off" placeholder="Caller's number or name" value="${esc(d.query || '')}">
        ${d.customer ? `<button class="btn sm ghost" data-act="unmatch">New caller</button>` : ''}
      </div>
      <div id="results">${renderResults()}</div>
      ${d.customer ? renderHistory(d) : (d.query && !S.searching ? `<p class="mut sm">No match picked: logging as a new caller.</p>` : '')}
    </section>`;
    const right = `<section class="pane flow"${t ? ` style="--tc:${look(t).c}"` : ''}>${t ? renderFlow(d, t) : `<div class="empty"><h2>Pick the call type</h2><p class="mut">Type the number first and the app suggests one.</p>${d.suggest ? `<button class="btn" data-type="${d.suggest}">Suggested: ${esc(typeOf(d.suggest).label)}</button>` : ''}</div>`}</section>`;
    $('#main').innerHTML = quick + `<div class="split">${left}${right}</div>` + renderLog();
  }
  function renderResults() {
    const d = S.draft;
    if (d.customer) return '';
    if (S.searching) return '<p class="mut sm">Searching Homeworks…</p>';
    if (!S.results.length) return '';
    return `<div class="results">${S.results.map(c => `<button class="res" data-pick="${c.id}"><b>${esc(c.fullName)}</b><span>${esc(fmtPhone(c.cell || c.phone))} · ${esc([c.address && c.address.street1, c.address && c.address.city].filter(Boolean).join(', '))}</span></button>`).join('')}</div>`;
  }
  function renderHistory(d) {
    const c = d.customer, h = d.hist;
    const badge = !h ? '' : (h.upcoming || []).some(e => e.type === 'VISIT' && e.status === 'OPEN') ? '<span class="pill ok">Active client</span>' : (h.estimates || []).some(e => e.status === 'PENDING') ? '<span class="pill warn">Open estimate</span>' : '<span class="pill">Past client</span>';
    const phone = c.cell || c.phone;
    let html = `<div class="card who"><div class="row"><h2>${esc(c.fullName)}</h2>${badge}</div>
      <div class="mut">${phone ? `<a href="tel:${tel(phone)}">${esc(fmtPhone(phone))}</a>` : ''}${c.email ? ` · ${esc(c.email)}` : ''}</div>
      <div class="mut">${esc([c.address && c.address.street1, c.address && c.address.city].filter(Boolean).join(', '))}${c.source ? ` · via ${esc(c.source.name)}` : ''}</div></div>`;
    if (!h) return html + '<p class="mut sm">Loading history…</p>';
    const ests = (h.estimates || []).filter(e => e.status === 'PENDING' || e.status === 'DRAFT').slice(0, 4);
    if (ests.length) html += `<h3>Open estimates</h3>${ests.map(e => `<div class="li"><span>#${e.number} ${esc(e.title || '')}</span><span>${money(e.total)} · ${e.status === 'DRAFT' ? 'draft' : daysBetween(e.date, today()) + ' days'}${e.hasBeenViewed ? ' · viewed' : ''}</span></div>`).join('')}`;
    const evs = (h.upcoming || []).filter(e => e.status === 'OPEN' || e.status === 'WAITLISTED').slice(0, 4);
    if (evs.length) html += `<h3>Coming up</h3>${evs.map(e => `<div class="li"><span>${esc(e.title || '(untitled)')}</span><span>${niceDate(e.startDate)}${e.startTime ? ' ' + niceTime(e.startTime) : ''}</span></div>`).join('')}`;
    if ((h.callNotes || []).length) html += `<h3>Last notes</h3>${h.callNotes.map(n => `<div class="note"><span class="mut sm">${n.createdAt ? niceDate(n.createdAt.slice(0, 10)) : ''}${n.author ? ' · ' + esc(n.author.firstName) : ''}</span><div>${esc(n.notes).slice(0, 240).replace(/\n/g, '<br>')}</div></div>`).join('')}`;
    if (!ests.length && !evs.length && !(h.callNotes || []).length) html += '<p class="mut sm">No open estimates, upcoming visits or notes.</p>';
    return html;
  }
  function opts(f) { return f.options === '@sources' ? FLOWS.sources.map(s => s.label) : f.options === '@services' ? FLOWS.services : (f.options || []); }
  function renderField(f, d) {
    const v = d.values[f.key];
    const script = f.script ? `<div class="script">“${esc(f.script.replace('{first}', fill('{first}', d) || 'there'))}”</div>` : '';
    const lab = `<label class="lab" for="f-${f.key}">${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</label>`;
    let input = '';
    switch (f.type) {
      case 'textarea': input = `<textarea id="f-${f.key}" data-f="${f.key}" rows="3">${esc(v || '')}</textarea>`; break;
      case 'chip': case 'chips': input = `<div class="chips" data-chips="${f.key}" data-multi="${f.type === 'chips' ? 1 : 0}">${opts(f).map(o => { const on = f.type === 'chips' ? (v || []).includes(o) : v === o; return `<button type="button" class="chip${on ? ' on' : ''}" data-val="${esc(o)}">${esc(o)}</button>`; }).join('')}</div>`; break;
      case 'toggle': input = `<button type="button" class="toggle${v ? ' on' : ''}" data-toggle="${f.key}">${v ? 'Yes' : 'No'}</button>`; break;
      case 'date': input = `<div class="daterow"><input id="f-${f.key}" type="date" data-f="${f.key}" value="${esc(v || '')}" min="${today()}">${[['Tomorrow', 1], ['+2', 2], ['+1 wk', 7]].map(([l, n]) => `<button type="button" class="chip sm" data-setdate="${f.key}" data-n="${n}">${l}</button>`).join('')}</div>`; break;
      case 'time': input = `<div class="chips">${['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'].map(t => `<button type="button" class="chip sm${v === t ? ' on' : ''}" data-settime="${f.key}" data-t="${t}">${niceTime(t)}</button>`).join('')}</div><input id="f-${f.key}" type="time" data-f="${f.key}" value="${esc(v || '')}" step="900" style="max-width:200px;margin-top:6px">${v && (v < '07:00' || v > '19:00') ? `<div class="err sm">That's ${niceTime(v)}. Check AM/PM.</div>` : ''}`; break;
      case 'address': input = `<div class="addr"><input id="f-${f.key}" data-addr="street1" placeholder="Street" value="${esc((v && v.street1) || '')}"><input data-addr="city" placeholder="City" list="cities" value="${esc((v && v.city) || '')}"></div>`; break;
      case 'estimate': {
        const ests = ((d.hist && d.hist.estimates) || []).filter(e => e.status === 'PENDING' || e.status === 'DRAFT');
        input = !d.customer ? '<p class="mut sm">Find the caller first to pick their estimate.</p>' : !ests.length ? '<p class="mut sm">No open estimates for this client.</p>' :
          `<div class="pick">${ests.map(e => `<button type="button" class="pk${v && v.id === e.id ? ' on' : ''}" data-est="${e.id}"><b>#${e.number} ${esc(e.title || '')}</b><span>${money(e.total)} · sent ${daysBetween(e.date, today())} days ago${e.hasBeenViewed ? ' · viewed' : ''}</span></button>`).join('')}</div>`;
        break;
      }
      case 'job': {
        const evs = (((d.hist && d.hist.upcoming) || []).slice(0, 4).concat(((d.hist && d.hist.recent) || []).slice(0, 4))).filter(e => e.type === 'VISIT' || e.type === 'MEETING');
        input = !d.customer ? '<p class="mut sm">Find the caller first to pick the job.</p>' : !evs.length ? '<p class="mut sm">No recent or upcoming jobs on file.</p>' :
          `<div class="pick">${evs.map(e => `<button type="button" class="pk${v && v.id === e.id ? ' on' : ''}" data-job="${e.id}"><b>${esc(e.title || '(untitled visit)')}</b><span>${niceDate(e.startDate)} · ${esc(e.status.toLowerCase())}</span></button>`).join('')}</div>`;
        break;
      }
      default: input = `<input id="f-${f.key}" data-f="${f.key}" type="${f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text'}" value="${esc(f.type === 'phone' ? fmtPhone(v || '') : (v || ''))}" ${f.type === 'phone' ? 'inputmode="tel"' : ''} autocomplete="off">`;
    }
    return `<div class="field" data-key="${f.key}">${script}${lab}${input}</div>`;
  }
  function renderFlow(d, t) {
    // fields the matched customer already answers are skipped
    const skip = new Set(d.customer ? ['name', 'phone', 'email', 'source'].concat(d.customer.address && d.customer.address.street1 ? ['address'] : []) : []);
    const steps = t.steps.map((s, i) => {
      const fields = s.fields.filter(f => !skip.has(f.key));
      if (!fields.length) return '';
      return `<div class="step"><div class="sh"><span class="n">${i + 1}</span>${esc(s.title)}</div>${fields.map(f => renderField(f, d)).join('')}</div>`;
    }).join('');
    const outs = `<div class="step out"><div class="sh"><span class="n">✓</span>Outcome</div>
      <div class="chips big">${t.outcomes.map(o => `<button type="button" class="chip${d.outcome === o.id ? ' on' : ''}" data-outcome="${o.id}">${esc(o.label)}</button>`).join('')}</div>
      ${t.id !== 'urgent' ? `<label class="urg"><input type="checkbox" data-urgent ${d.urgent ? 'checked' : ''}> Urgent: Estimator gets a to-do right now</label>` : ''}
      <div id="preview">${renderPreview(d)}</div>
      <div class="actions"><button class="btn big" data-act="log">Log it</button><button class="btn ghost" data-act="discard">Discard</button></div></div>`;
    const L = look(t);
    return `<div class="fh band" style="--tc:${L.c}"><span class="qi">${L.svg}</span><h2>${esc(t.label)}</h2><span class="who2">${d.customer ? esc(d.customer.fullName) : 'New caller'}</span></div>${steps}${outs}`;
  }
  function renderPreview(d) {
    if (!d.outcome) return '<p class="mut sm">Pick an outcome to see what goes into Homeworks.</p>';
    const steps = plan(d);
    if (!steps.length) return '<p class="mut sm">Nothing goes to Homeworks. Saved in today\'s log only.</p>';
    return `<ul class="plan">${steps.map(s => `<li>${s.do === 'customer' ? 'Create customer <b>' + esc(d.values.name || '?') + '</b>' : s.do === 'property' ? 'Add property ' + esc(d.values.address.street1) : s.do === 'note' ? 'Save call note' : (s.input.type === 'MEETING' ? 'Book <b>' : 'To-do <b>') + esc(s.input.title.replace(/^\[Hub\] /, '')) + '</b> · ' + niceDate(s.input.startDate) + (s.input.startTime ? ' ' + niceTime(s.input.startTime) : '') + ' · ' + esc(personName(s.input.userIds[0]))}</li>`).join('')}</ul>`;
  }
  function personName(id) { const c = cfg(); if (id && id === c.estimator) return 'Estimator'; if (id && id === c.lyndsie) return 'Lyndsie'; const u = S.users.find(x => x.id === id); return u ? u.firstName : 'you'; }
  function renderLog() {
    const items = logList(); if (!items.length) return '';
    return `<section class="log"><h3>Today's log</h3>${items.map(x => { const L = look(FLOWS.types.find(t => t.label === x.type)); return `<div class="lg ${x.status}" style="--tc:${L.c}"><div><span class="lgi">${L.svg}</span><b>${esc(x.name)}</b> · ${esc(x.type || '')}${x.outcome ? ': ' + esc(x.outcome) : ''}${x.urgent ? ' <span class="pill bad">urgent</span>' : ''}<div class="mut sm">${esc(x.done.join(' · ') || '')}${x.error ? `<span class="err"> ${esc(x.error)}</span>` : ''}</div></div><div class="st">${x.status === 'done' ? '✓ In Homeworks' : x.status === 'queued' ? 'Waiting to send' : x.status === 'error' ? `<button class="btn sm" data-retry="${x.id}">Retry</button>` : 'Sending…'}</div></div>`; }).join('')}</section>`;
  }

  // ---------- search ----------
  let searchTimer = null, searchSeq = 0;
  function onSearch(q) {
    S.draft.query = q; saveDraft();
    clearTimeout(searchTimer);
    const d = HW.digits(q);
    if (d.length >= 7 && !S.draft.values.phone) S.draft.values.phone = q;
    if (q.trim().length < 2) { S.results = []; $('#results').innerHTML = ''; return; }
    searchTimer = setTimeout(async () => {
      if (!HW.status().connected) { $('#results').innerHTML = '<p class="mut sm">Connect Homeworks in Settings to look callers up.</p>'; return; }
      const my = ++searchSeq; S.searching = true; $('#results').innerHTML = renderResults();
      try { const r = await HW.searchCustomers(q); if (my !== searchSeq) return; S.results = r; }
      catch (e) { S.results = []; toast(e.message, true); }
      S.searching = false; if (my === searchSeq) { $('#results').innerHTML = renderResults(); if (!S.results.length && !S.draft.customer && HW.digits(q).length >= 10 && !S.draft.type) { suggest(); render(); } }
    }, 350);
  }
  async function pick(id) {
    const c = S.results.find(x => x.id === id); if (!c) return;
    S.draft.customer = c; S.draft.hist = null; S.results = []; saveDraft(); render();
    try { S.draft.hist = await HW.history(id, addDays(today(), -365), today()); if (S.draft.hist) Object.assign(S.draft.customer, S.draft.hist); }
    catch (e) { toast('History: ' + e.message, true); }
    suggest(); saveDraft(); render();
  }
  function suggest() {
    const d = S.draft, h = d.hist;
    let s = 'new_lead';
    if (d.customer) {
      s = 'existing';
      if (h && (h.estimates || []).some(e => e.status === 'PENDING')) s = 'estimate';
      else if (h && (h.upcoming || []).some(e => e.status === 'OPEN' && e.type !== 'TODO')) s = 'scheduling';
    }
    d.suggest = s;
    if (!d.type || !d.typeManual) { d.type = s; d.outcome = null; }
    // preselect the newest pending estimate on an estimate call
    if (d.type === 'estimate' && !d.values.estimate && h) { const e = (h.estimates || []).find(e => e.status === 'PENDING'); if (e) d.values.estimate = e; }
  }

  // ---------- log it ----------
  function validate(d) {
    const t = typeOf(d.type); if (!t) return 'Pick a call type.';
    const skip = new Set(d.customer ? ['name', 'phone', 'email', 'source', 'address'] : []);
    for (const s of t.steps) for (const f of s.fields) {
      if (!f.required || skip.has(f.key)) continue;
      const v = d.values[f.key]; if (v == null || v === '' || (Array.isArray(v) && !v.length)) return `${f.label} is needed.`;
    }
    if (!t.noCustomer && !d.customer && !d.values.name && d.outcome && plan(d).some(s => s.do === 'customer')) return 'Add the caller\'s name.';
    if (!d.outcome) return 'Pick an outcome.';
    const out = t.outcomes.find(o => o.id === d.outcome);
    for (const k of out.requires || []) if (!d.values[k]) { const f = t.steps.flatMap(s => s.fields).find(f => f.key === k); return `${f ? f.label : k} is needed for "${out.label}".`; }
    return null;
  }
  const TOWNS = ['Nanoose Bay', 'Parksville', 'Qualicum Beach', 'Lantzville', 'Nanaimo', 'Errington', 'Coombs', 'Fairwinds', 'Bowser', 'Qualicum Bay', 'French Creek'];
  function tidyAddress(d) {
    const a = d.values.address; if (!a || !a.street1) return;
    let st = a.street1.trim().replace(/\s+/g, ' ').replace(/,\s*$/, '');
    if (!a.city) { const t = TOWNS.find(t => st.toLowerCase().endsWith(' ' + t.toLowerCase())); if (t) { st = st.slice(0, -t.length).trim().replace(/,$/, ''); a.city = t; } }
    st = st.replace(/^(\d)\s+(\d)\s+(\d)(?=\s)/, '$1$2$3').replace(/^(\d)\s+(\d)(?=\s)/, '$1$2');
    a.street1 = st.replace(/\b([a-z])/g, m => m.toUpperCase());
  }
  async function logIt() {
    const d = S.draft, err = validate(d); if (err) return toast(err, true);
    tidyAddress(d);
    for (const [k, v] of Object.entries(d.values)) if (/_time$/.test(k) && v && (v < '07:00' || v > '19:00') && !confirm(`The visit is set for ${niceTime(v)}. Is that right?`)) return;
    // last duplicate check for a new caller: phone or email already in Homeworks?
    if (!d.customer && !typeOf(d.type).noCustomer && HW.status().connected && navigator.onLine && plan(d).some(s => s.do === 'customer')) {
      try {
        const q = HW.digits(d.values.phone).length >= 7 ? d.values.phone : d.values.email;
        if (q) { const m = await HW.searchCustomers(q); if (m.length && confirm(`${m[0].fullName} is already in Homeworks with this ${HW.digits(d.values.phone).length >= 7 ? 'phone number' : 'email'}. Log the call to them instead of creating a new customer?`)) { S.results = m; await pick(m[0].id); return toast('Matched to ' + m[0].fullName + '. Check the details and tap Log it again.'); } }
      } catch (e) { }
    }
    const item = { id: d.id, at: Date.now(), draft: JSON.parse(JSON.stringify(d)), steps: plan(d), done: [], status: 'queued' };
    if (item.draft.hist) delete item.draft.hist.callNotes;
    setOutbox(outbox().concat(item)); pushLog(logEntry(item));
    S.draft = blankDraft(); S.results = []; saveDraft(); render(); $('#q') && $('#q').focus();
    if (!item.steps.length) { item.status = 'done'; setOutbox(outbox().filter(x => x.id !== item.id)); pushLog(logEntry(item)); render(); return toast('Logged.'); }
    if (!HW.status().connected || !navigator.onLine) return toast('Saved. It will send when Homeworks is connected and online.');
    const r = await sendItem(item); render();
    toast(r.status === 'done' ? 'In Homeworks: ' + r.done.map(x => x.label).join(' · ') : r.status === 'queued' ? 'Saved. Will send when back online.' : 'Not sent: ' + r.error, r.status === 'error');
  }

  // ---------- ADMIN ----------
  let adminData = { todos: null, ests: null, err: null };
  async function loadAdmin() {
    adminData.err = null;
    if (!HW.status().connected) { adminData.err = 'Connect Homeworks in Settings.'; return render(); }
    try {
      const c = cfg(), me = c.everyone ? null : (HW.status().userId || null);
      const [t, e] = await Promise.all([HW.todos(me, addDays(today(), -30), addDays(today(), 7)), HW.pendingEstimates()]);
      adminData.todos = t; adminData.ests = e;
    } catch (e) { adminData.err = e.message; }
    if (S.mode === 'admin') render();
  }
  function renderAdmin() {
    const c = cfg(), t = today();
    const tabs = `<div class="tabs"><button class="tab${S.tab === 'todos' ? ' on' : ''}" data-tab="todos">To-dos</button><button class="tab${S.tab === 'estimates' ? ' on' : ''}" data-tab="estimates">Estimates</button>
      <label class="sm mut evr"><input type="checkbox" data-everyone ${c.everyone ? 'checked' : ''}> Everyone's</label><button class="btn sm ghost" data-act="reload">Refresh</button></div>`;
    if (adminData.err) return void ($('#main').innerHTML = tabs + `<p class="err">${esc(adminData.err)}</p>`);
    if (!adminData.todos) return void ($('#main').innerHTML = tabs + '<p class="mut">Loading from Homeworks…</p>');
    if (S.tab === 'estimates') return void ($('#main').innerHTML = tabs + renderEstimates());
    const groups = [['Overdue (last 30 days)', x => x.startDate < t], ['Today', x => x.startDate === t], ['Next 7 days', x => x.startDate > t]];
    const body = groups.map(([g, fn]) => {
      const rows = adminData.todos.filter(fn); if (!rows.length) return '';
      return `<h3>${g} <span class="mut">${rows.length}</span></h3>${rows.map(x => {
        const ph = (x.customer && (x.customer.cell || x.customer.phone)) || ((x.title + ' ' + (x.description || '')).match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/) || [''])[0]; // callers not yet in Homeworks: the number is in the to-do itself
        return `<div class="todo${g.startsWith('Overdue') ? ' late' : ''}"><div class="tt"><b>${esc(x.title.replace(/^\[Hub\] /, ''))}</b><div class="mut sm">${niceDate(x.startDate)}${x.startTime ? ' ' + niceTime(x.startTime) : ''}${x.category ? ' · ' + esc(x.category.name) : ''}${c.everyone && x.users && x.users.length ? ' · ' + esc(x.users.map(u => u.firstName).join(', ')) : ''}${x.customer ? ' · ' + esc(x.customer.fullName) : ''}</div>${x.description ? `<details><summary class="sm">Details</summary><div class="sm pre">${esc(x.description)}</div></details>` : ''}</div>
          <div class="ta">${ph && tel(ph) ? `<a class="btn sm ghost" href="tel:${tel(ph)}">Call</a>` : ''}${x.customer ? `<button class="btn sm ghost" data-logfor="${x.customer.id}" data-name="${esc(x.customer.fullName)}">Log call</button>` : ''}<button class="btn sm ghost" data-snooze="${x.id}" data-n="1">+1 day</button><button class="btn sm" data-done="${x.id}">Done</button></div></div>`;
      }).join('')}`;
    }).join('');
    $('#main').innerHTML = tabs + (body || '<div class="empty"><h2>All clear</h2><p class="mut">No open to-dos in the next 7 days.</p></div>');
  }
  function renderEstimates() {
    const t = today(), touch = age => age >= 21 ? 'Estimator: keep or close' : age >= 14 ? 'Day 14: final call + text' : age >= 7 ? 'Day 7: call' : age >= 2 ? 'Day 2: text' : 'Sent';
    const lastOf = e => ((e.customer && e.customer.callNotes) || []).map(n => String(n.createdAt || '').slice(0, 10)).filter(d => d >= e.date).sort().pop() || null;
    const due = (age, last, sent) => { const step = age >= 21 ? 21 : age >= 14 ? 14 : age >= 7 ? 7 : age >= 2 ? 2 : 0; return step && (!last || daysBetween(sent, last) < step); };
    const rows = (adminData.ests || []).map(e => { const age = daysBetween(e.date, t), last = lastOf(e); return Object.assign({ age, last, due: due(age, last, e.date) }, e); }).sort((a, b) => (b.due - a.due) || (b.age - a.age));
    if (!rows.length) return '<div class="empty"><h2>No pending estimates</h2></div>';
    return `<p class="mut sm">Sent estimates waiting on a decision. <b>Due</b> ones are past their next touch (day 2 text, day 7 call, day 14 final call, day 21 decision) with no call logged since. Log the follow-up call and it drops off.</p>` + rows.map(e => {
      const ph = e.customer && (e.customer.cell || e.customer.phone);
      return `<div class="todo${e.due ? ' late' : ''}"><div class="tt"><b>${esc(e.customer ? e.customer.fullName : '?')}</b> · #${e.number} ${esc(e.title || '')} · ${money(e.total)}<div class="mut sm">${e.age} days · ${e.due ? '<b>Due: ' + touch(e.age) + '</b>' : 'Next: ' + (e.age < 2 ? 'day 2 text' : e.age < 7 ? 'day 7 call' : e.age < 14 ? 'day 14 final call' : e.age < 21 ? 'day 21 decision' : 'decision') }${e.last ? ' · last contact ' + niceDate(e.last) : ' · no contact yet'}${e.hasBeenViewed ? ' · viewed' : ' · not opened yet'}</div></div>
        <div class="ta">${ph ? `<a class="btn sm ghost" href="tel:${tel(ph)}">Call</a>` : ''}<button class="btn sm" data-estcall="${e.customer ? e.customer.id : ''}" data-estid="${e.id}" data-name="${esc(e.customer ? e.customer.fullName : '')}">Follow-up call</button></div></div>`;
    }).join('');
  }
  async function startCallFor(customerId, name, type, estId) {
    S.mode = 'calls'; ls.set('mode', 'calls');
    S.draft = blankDraft(type || null); S.draft.query = name;
    S.results = [{ id: customerId, fullName: name }];
    await pick(customerId);
    if (type) S.draft.type = type;
    if (estId && S.draft.hist) { const e = (S.draft.hist.estimates || []).find(x => x.id === estId); if (e) S.draft.values.estimate = e; }
    saveDraft(); render();
  }

  // ---------- SETTINGS ----------
  function renderSettings() {
    const st = HW.status(), c = cfg();
    const sel = (k) => `<select data-cfg="${k}"><option value="">Pick a Homeworks user</option>${S.users.map(u => `<option value="${u.id}"${c[k] === u.id ? ' selected' : ''}>${esc(u.firstName + ' ' + u.lastName)} (${esc(u.role.toLowerCase())})</option>`).join('')}</select>`;
    $('#main').innerHTML = `<div class="settings">
      <div class="card"><h2>Homeworks</h2>
        <p>${st.connected ? `Connected${st.company ? ' to <b>' + esc(st.company) + '</b>' : ''} as <b>${esc(st.userName || '?')}</b>.` : 'Not connected.'}</p>
        <label class="lab">Relay address <span class="mut sm">(the oc-relay Cloudflare Worker, same as the estimator)</span></label>
        <input data-relay value="${esc(st.relay || '')}" placeholder="https://oc-relay.yourname.workers.dev" autocapitalize="off" spellcheck="false">
        <div class="actions">${st.connected ? '<button class="btn ghost" data-act="disconnect">Disconnect</button>' : ''}<button class="btn" data-act="connect">${st.connected ? 'Reconnect' : 'Connect Homeworks'}</button></div></div>
      <div class="card"><h2>Who's who</h2>
        <p class="mut sm">To-dos are assigned to these Homeworks users. Lyndsie needs her own Homeworks user so her to-dos and notes are hers.</p>
        <label class="lab">Estimator</label>${sel('estimator')}
        <label class="lab">Lyndsie</label>${sel('lyndsie')}
        <label class="lab">This device is used by</label>
        <div class="chips">${[['estimator', 'Estimator'], ['lyndsie', 'Lyndsie']].map(([k, l]) => `<button type="button" class="chip${whoAmI() === k ? ' on' : ''}" data-me="${k}">${l}</button>`).join('')}</div>
        <p class="mut sm">Opens in ${whoAmI() === 'lyndsie' ? 'Admin' : 'Calls'} mode for this person.</p>
        <button class="btn ghost sm" data-act="users">Reload users</button></div>
      <div class="card"><h2>Call scripts and flows</h2>
        <p class="mut sm">Edit <b>flows.json</b> in the GitHub repo to change call types, chips, script lines and which to-dos each outcome creates. Live within a minute of saving.</p>
        <p class="sm">Loaded: ${FLOWS.types.length} call types, version ${FLOWS.version}.</p></div>
      <div class="card"><h2>On this device</h2>
        <p class="sm">${outbox().length} capture(s) waiting to send.</p>
        <div class="actions"><button class="btn ghost sm" data-act="flush">Send now</button><button class="btn ghost sm" data-act="clearlog">Clear today's log</button></div></div>
    </div>`;
  }
  async function loadUsers() { try { S.users = await HW.users(); ls.set('users', S.users); } catch (e) { toast(e.message, true); } }

  // ---------- render ----------
  function render() {
    renderTop();
    if (S.mode === 'admin') renderAdmin();
    else if (S.mode === 'settings') renderSettings();
    else renderCalls();
  }
  function go(mode) {
    if (mode === 'settings' && !isEstimator() && HW.status().connected) mode = 'admin';
    S.mode = mode; ls.set('mode', mode);
    if (mode === 'admin') { adminData.todos = null; loadAdmin(); }
    if (mode === 'settings' && HW.status().connected && !S.users.length) loadUsers().then(render);
    render(); window.scrollTo(0, 0);
  }

  // ---------- events ----------
  document.addEventListener('click', async e => {
    const b = e.target.closest('button, [data-go]'); if (!b) return;
    const ds = b.dataset, d = S.draft;
    if (ds.mode) return go(ds.mode);
    if (ds.go) return go(ds.go);
    if (ds.type) { d.type = ds.type; d.typeManual = true; d.outcome = null; if (ds.type === 'estimate') suggest(); saveDraft(); return render(); }
    if (ds.pick) return pick(Number(ds.pick));
    if (ds.val !== undefined) {
      const box = b.closest('[data-chips]'); const k = box.dataset.chips, multi = box.dataset.multi === '1';
      if (multi) { const a = d.values[k] || []; d.values[k] = a.includes(ds.val) ? a.filter(x => x !== ds.val) : a.concat(ds.val); }
      else d.values[k] = d.values[k] === ds.val ? null : ds.val;
      saveDraft(); $$('.chip', box).forEach(x => x.classList.toggle('on', multi ? (d.values[k] || []).includes(x.dataset.val) : d.values[k] === x.dataset.val)); return refreshPreview();
    }
    if (ds.toggle) { d.values[ds.toggle] = !d.values[ds.toggle]; saveDraft(); b.classList.toggle('on', d.values[ds.toggle]); b.textContent = d.values[ds.toggle] ? 'Yes' : 'No'; return refreshPreview(); }
    if (ds.settime) { d.values[ds.settime] = ds.t; saveDraft(); return render(); }
    if (ds.setdate) { d.values[ds.setdate] = addDays(today(), Number(ds.n)); saveDraft(); const inp = $(`[data-f="${ds.setdate}"]`); if (inp) inp.value = d.values[ds.setdate]; return refreshPreview(); }
    if (ds.est) { d.values.estimate = (d.hist.estimates || []).find(x => x.id === Number(ds.est)); saveDraft(); return render(); }
    if (ds.job) { const j = (d.hist.events || []).find(x => x.id === Number(ds.job)); d.values.job = j && { id: j.id, title: j.title, startDate: j.startDate }; saveDraft(); return render(); }
    if (ds.outcome) { d.outcome = ds.outcome; saveDraft(); $$('[data-outcome]').forEach(x => x.classList.toggle('on', x.dataset.outcome === d.outcome)); return refreshPreview(); }
    if (ds.retry) { const item = outbox().find(x => x.id === ds.retry); if (item) { await sendItem(item); render(); } return; }
    if (ds.done) { b.disabled = true; try { await HW.closeEvent(Number(ds.done)); adminData.todos = adminData.todos.filter(x => x.id !== Number(ds.done)); toast('Done.'); } catch (err) { toast(err.message, true); } return render(); }
    if (ds.snooze) { b.disabled = true; try { await HW.reschedule(Number(ds.snooze), addBiz(today(), Number(ds.n))); toast('Moved.'); await loadAdmin(); } catch (err) { toast(err.message, true); render(); } return; }
    if (ds.logfor) return startCallFor(Number(ds.logfor), ds.name, null);
    if (ds.estcall) return ds.estcall ? startCallFor(Number(ds.estcall), ds.name, 'estimate', Number(ds.estid)) : null;
    if (ds.tab) { S.tab = ds.tab; return render(); }
    if (ds.me) { setCfg({ me: ds.me }); return render(); }
    switch (ds.act) {
      case 'log': return logIt();
      case 'discard': if (Object.keys(d.values).length && !confirm('Discard this call?')) return; S.draft = blankDraft(); S.results = []; saveDraft(); return render();
      case 'unmatch': d.customer = null; d.hist = null; d.type = null; d.typeManual = false; d.values = {}; saveDraft(); return render();
      case 'reload': adminData.todos = null; render(); return loadAdmin();
      case 'connect': { const r = $('[data-relay]'); if (r) HW.setRelay(r.value); try { await HW.connect(); } catch (err) { toast(err.message, true); } return; }
      case 'disconnect': HW.disconnect(); return render();
      case 'users': await loadUsers(); return render();
      case 'flush': await flush(); return render();
      case 'clearlog': ls.set('log', ls.get('log', []).filter(x => x.day !== today() || x.status !== 'done')); return render();
    }
  });
  document.addEventListener('input', e => {
    const el = e.target, d = S.draft; if (!d) return;
    if (el.id === 'q') return onSearch(el.value);
    if (el.dataset.f) { d.values[el.dataset.f] = el.value; saveDraft(); if (el.type === 'date' || el.type === 'time') refreshPreview(); return; }
    if (el.dataset.addr) { d.values.address = Object.assign({}, d.values.address, { [el.dataset.addr]: el.value }); saveDraft(); return; }
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.f) { refreshPreview(); return; }
    if (el.dataset.relay !== undefined) { HW.setRelay(el.value); return; }
    if (el.dataset.cfg) { setCfg({ [el.dataset.cfg]: el.value ? Number(el.value) : null }); return render(); }
    if (el.dataset.everyone !== undefined) { setCfg({ everyone: el.checked }); adminData.todos = null; render(); return loadAdmin(); }
    if (el.dataset.urgent !== undefined) { S.draft.urgent = el.checked; saveDraft(); return refreshPreview(); }
  });
  document.addEventListener('keydown', e => {
    if (S.mode !== 'calls') return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); logIt(); }
    if (e.altKey && /^[1-9]$/.test(e.key)) { const t = FLOWS.types[+e.key - 1]; if (t) { e.preventDefault(); const d = S.draft; d.type = t.id; d.typeManual = true; d.outcome = null; if (t.id === 'estimate') suggest(); saveDraft(); render(); } }
    if (e.key === 'Escape' && !Object.keys(S.draft.values).length) { S.draft = blankDraft(); saveDraft(); render(); $('#q').focus(); }
  });
  function refreshPreview() { const p = $('#preview'); if (p) p.innerHTML = renderPreview(S.draft); }
  window.addEventListener('online', flush);

  // ---------- start ----------
  async function start() {
    try { FLOWS = await fetch('flows.json', { cache: 'no-cache' }).then(r => r.json()); ls.set('flows', FLOWS); }
    catch (e) { FLOWS = ls.get('flows', null); if (FLOWS && navigator.onLine) setTimeout(() => toast('flows.json has a typo, so the last good version is in use. Check the last edit on GitHub.', true), 800); if (!FLOWS) { $('#main').innerHTML = '<p class="err">Could not load flows.json. Check your connection and reload.</p>'; return; } }
    const cb = await HW.handleCallback().catch(e => ({ ok: false, message: e.message }));
    if (cb) { toast(cb.message, !cb.ok); if (cb.ok) await loadUsers(); }
    else if (HW.status().connected && !HW.status().userId) await HW.loadMe();
    S.draft = ls.get('draft', null) || blankDraft();
    const saved = ls.get('mode', null);
    S.mode = cb && cb.ok ? 'settings' : (saved || (whoAmI() === 'lyndsie' ? 'admin' : 'calls'));
    if (!HW.status().connected && S.mode !== 'calls') S.mode = 'settings';
    go(S.mode);
    if (HW.status().connected) HW.warm();
    flush();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  }
  start();
})();
