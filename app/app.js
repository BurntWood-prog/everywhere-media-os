/* ============================================================
   AD AGENCY OS — single-page application
   Campaign workflow + prepaid wallets + payment leg.
   ============================================================ */

const state = {
  view: 'pipeline',
  config: {
    mode: 'sample',
    apiKey: '',
    endpoint: ''
  },
  run: null,
  runLog: [],
  selectedStage: 1,
  walletClient: null
};

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));
const money = (n, c = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: c }).format(Number(n) || 0);

/* ---------------- navigation ---------------- */

function setView(v) {
  state.view = v;
  $$('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === v));
  $$('.view').forEach(el => el.classList.toggle('active', el.id === `view-${v}`));
  if (v === 'wallet') renderWallet();
  if (v === 'report') renderReport();
  if (v === 'setup') renderSetup();
}

/* ---------------- pipeline ---------------- */

function renderStageList() {
  const host = $('#stage-list');
  host.innerHTML = '';
  for (const stage of STAGES) {
    const rec = state.run?.stages?.[stage.id];
    const status = rec?.status || 'idle';
    const el = document.createElement('button');
    el.className = `stage ${status} ${state.selectedStage === stage.id ? 'selected' : ''}`;
    el.innerHTML = `
      <span class="stage-icon">${stage.icon}</span>
      <span class="stage-body">
        <span class="stage-num">Stage ${stage.id} · ${stage.role}</span>
        <span class="stage-name">${stage.name}</span>
      </span>
      <span class="stage-status" title="${status}">${statusGlyph(status)}</span>`;
    el.onclick = () => { state.selectedStage = stage.id; renderStageList(); renderStageDetail(); };
    host.appendChild(el);
  }
}

function statusGlyph(s) {
  return {
    idle: '○', running: '◐', complete: '●',
    complete_with_warnings: '▲', failed: '✕'
  }[s] || '○';
}

function renderStageDetail() {
  const stage = STAGES.find(s => s.id === state.selectedStage);
  const rec = state.run?.stages?.[stage.id];
  const host = $('#stage-detail');

  const inputs = stage.inputs.map(i => `<li>${i}</li>`).join('');
  const schema = Object.entries(stage.schema)
    .map(([k, v]) => `<li><code>${k}</code><span>${v}</span></li>`).join('');

  let body = `
    <div class="detail-head">
      <h2>${stage.icon} Stage ${stage.id} — ${stage.name}</h2>
      <p class="muted">${stage.blurb}</p>
    </div>
    <div class="detail-grid">
      <div><h3>Consumes</h3><ul class="tight">${inputs}</ul></div>
      <div><h3>Produces</h3><ul class="tight schema-list">${schema}</ul></div>
    </div>`;

  if (rec) {
    body += `<div class="run-meta">
      <span class="pill ${rec.status}">${rec.status.replace(/_/g, ' ')}</span>
      <span class="muted">attempt ${rec.attempts}${rec.errors?.length ? ' · ' + rec.errors.length + ' defect(s) last pass' : ''}</span>
    </div>`;
    if (rec.errors?.length) {
      body += `<div class="alert warn"><strong>Validation raised:</strong><ul class="tight">${rec.errors.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul></div>`;
    }
    if (rec.output) {
      body += `<h3>Stage output</h3><pre class="json">${escapeHtml(JSON.stringify(rec.output, null, 2))}</pre>`;
    }
  } else {
    body += `<p class="muted empty-note">This stage has not run yet.</p>`;
  }
  host.innerHTML = body;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function startRun() {
  const brief = $('#brief-input').value.trim();
  if (!brief) { flash('#brief-input'); return; }

  $('#run-btn').disabled = true;
  $('#run-btn').textContent = 'Running…';
  state.runLog = [];
  appendLog('Workflow run started.');

  const config = readConfig();
  const workflow = new Workflow(config, {
    onStageStart: (stage) => {
      appendLog(`Stage ${stage.id} — ${stage.name}: running`);
      renderStageList();
      renderStageDetail();
    },
    onStageComplete: (stage, rec) => {
      appendLog(`Stage ${stage.id} — ${stage.name}: ${rec.status}${rec.attempts > 1 ? ` (corrected on attempt ${rec.attempts})` : ''}`);
      renderStageList();
      renderStageDetail();
      renderReport();
    },
    onStageInvalid: (stage, problems, attempt) => {
      appendLog(`Stage ${stage.id} validation failed (attempt ${attempt}): ${problems.join(' | ')}`);
    },
    onStageError: (stage, errors) => {
      appendLog(`Stage ${stage.id} call error: ${errors.join(' | ')}`);
    }
  });

  try {
    state.run = await workflow.run(brief);
    state.run.defects = workflow.defectSummary();
    appendLog('Workflow run complete.');
  } catch (err) {
    appendLog(`Workflow run aborted: ${err.message}`);
  } finally {
    $('#run-btn').disabled = false;
    $('#run-btn').textContent = 'Run workflow';
    renderStageList();
    renderStageDetail();
    renderReport();
    renderRunLog();
  }
}

function appendLog(line) {
  const t = new Date().toLocaleTimeString();
  state.runLog.push(`[${t}] ${line}`);
  renderRunLog();
}

function renderRunLog() {
  const el = $('#run-log');
  if (!el) return;
  el.textContent = state.runLog.join('\n');
  el.scrollTop = el.scrollHeight;
}

function flash(sel) {
  const el = $(sel);
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 900);
}

/* ---------------- report ---------------- */

function renderReport() {
  const host = $('#report-body');
  const s10 = state.run?.stages?.[10]?.output;
  if (!s10) {
    host.innerHTML = `<p class="muted empty-note">The client package appears here once stage 10 has run.</p>`;
    return;
  }
  const list = (arr, fn) => Array.isArray(arr)
    ? `<ul>${arr.map(fn).join('')}</ul>` : '<p class="muted">—</p>';

  host.innerHTML = `
    <h2>Executive summary</h2>
    <p class="lead">${escapeHtml(s10.executive_summary || '')}</p>

    <h2>Deliverables</h2>
    <table class="tbl">
      <thead><tr><th>Item</th><th>Stage</th><th>Status</th></tr></thead>
      <tbody>${(s10.deliverable_index || []).map(d => `
        <tr><td>${escapeHtml(d.item)}</td><td>${escapeHtml(d.stage_source)}</td>
        <td class="${/not produced|queued|flags|pending/i.test(d.status) ? 'flag' : ''}">${escapeHtml(d.status)}</td></tr>`).join('')}
      </tbody>
    </table>

    <h2>Approval required before spend</h2>
    ${list(s10.approval_required, a => `<li>${escapeHtml(a)}</li>`)}

    <h2>Risks and open questions</h2>
    ${list(s10.risks_and_open_questions, a => `<li>${escapeHtml(a)}</li>`)}

    <div class="two-col">
      <div><h2>Client next steps</h2>
        ${list(s10.client_next_steps, s => `<li>${escapeHtml(s.action)} <span class="muted">— ${escapeHtml(s.owner)}, ${escapeHtml(s.due)}</span></li>`)}</div>
      <div><h2>Agency next steps</h2>
        ${list(s10.agency_next_steps, s => `<li>${escapeHtml(s.action)} <span class="muted">— ${escapeHtml(s.owner)}, ${escapeHtml(s.due)}</span></li>`)}</div>
    </div>

    <h2>Run defects</h2>
    ${state.run.defects?.length
      ? list(state.run.defects, d => `<li>Stage ${d.stage} (${escapeHtml(d.stage_name || '')}) — <strong>${escapeHtml(d.kind.replace(/_/g, ' '))}</strong>: ${escapeHtml(d.detail)}</li>`)
      : '<p class="muted">No schema defects. Every stage validated on its first or retried pass.</p>'}

    <h2>Stage-by-stage output</h2>
    <div class="report-stages">
      ${STAGES.map(st => {
        const rec = state.run.stages[st.id];
        if (!rec?.output) return '';
        return `<details class="report-stage">
          <summary>${st.icon} Stage ${st.id} — ${escapeHtml(st.name)} <span class="pill ${rec.status}">${rec.status.replace(/_/g, ' ')}</span></summary>
          <pre class="json">${escapeHtml(JSON.stringify(rec.output, null, 2))}</pre>
        </details>`;
      }).join('')}
    </div>`;
}

/* ---------------- wallet (per client) ---------------- */

function activeClientId() {
  return $('#client-select').value || null;
}

function renderWallet() {
  const clients = Wallet.clients();
  const sel = $('#client-select');
  const current = sel.value;
  sel.innerHTML = clients.length
    ? clients.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')
    : '<option value="">No clients yet</option>';
  if (current && clients.some(c => c.id === current)) sel.value = current;

  $('#wallet-total').textContent = money(Wallet.totalHeld());
  $('#wallet-count').textContent = String(clients.length);

  // Client tiles — each shows only its own money.
  $('#client-tiles').innerHTML = clients.length ? clients.map(c => {
    const bal = Wallet.balance(c.id);
    const invs = Wallet.invoicesFor(c.id);
    const unpaid = invs.filter(i => i.status !== 'paid').length;
    const r = Wallet.runway(c.id);
    const networks = c.agencies?.length ? c.agencies.join(' · ') : 'all networks';
    return `<button class="client-tile ${c.id === activeClientId() ? 'selected' : ''}" onclick="selectClient('${c.id}')">
      <span class="ct-name">${escapeHtml(c.name)}</span>
      <span class="ct-bal ${bal > 0 ? '' : 'zero'}">${money(bal, c.currency)}</span>
      <span class="ct-sub">${networks}</span>
      <span class="ct-sub">${r.months === null ? 'no monthly plan set' : r.months.toFixed(1) + ' mo runway at ' + money(r.plan)}${unpaid ? ' · ' + unpaid + ' unpaid invoice(s)' : ''}</span>
      <span class="ct-flag ${bal > 0 ? 'ok' : ''}">${bal > 0 ? 'Funded' : 'Blocked — no funds'}</span>
    </button>`;
  }).join('') : '<p class="muted empty-note">No client wallets yet. Add one below.</p>';

  const cid = activeClientId();
  if (!cid) {
    $('#client-detail').innerHTML = '';
    renderInvoices(); renderLedger();
    return;
  }
  const c = Wallet.client(cid);
  const bal = Wallet.balance(cid);
  const spend = Wallet.spendByNetwork(cid);
  const r = Wallet.runway(cid);
  const scoped = c.agencies?.length ? c.agencies : ['meta', 'google', 'tiktok'];

  $('#client-detail').innerHTML = `
    <h3 style="margin-top:0">${escapeHtml(c.name)} — funds held separately</h3>
    <div class="stat">
      <div><div class="big">${money(bal, c.currency)}</div><div class="sub">This client's available balance</div></div>
      <div><div class="big ${bal > 0 ? '' : 'zero'}">${bal > 0 ? 'Funded' : 'Blocked'}</div><div class="sub">Spend gate for this wallet only</div></div>
      <div><div class="big">${r.months === null ? '—' : r.months.toFixed(1)}</div><div class="sub">Months of runway${r.plan ? ' at ' + money(r.plan) + '/mo' : ' (no plan set)'}</div></div>
    </div>
    <p class="note">Scope: ${scoped.join(', ')}. A drawdown for this client is refused if it would exceed this balance — no other client's funds can cover it.</p>
    <h3>Spend against this client's plan</h3>
    <div id="network-chart-inner"></div>
    <h3 style="margin-top:1rem">Draw down from ${escapeHtml(c.name)}'s wallet</h3>
    <div class="grid-3">
      <div><label for="spend-network">Network</label>
        <select id="spend-network">${scoped.map(n => `<option value="${n}">${n}</option>`).join('')}</select></div>
      <div><label for="spend-amount">Amount</label>
        <input id="spend-amount" type="number" min="1" step="1" placeholder="500"></div>
      <div><label for="spend-campaign">Campaign</label>
        <input id="spend-campaign" placeholder="NWF | Leads | Angle Test"></div>
    </div>
    <div class="toolbar"><button class="btn" id="spend-draw">Draw from this wallet</button></div>
    <p class="note" id="spend-note"></p>`;

  $('#network-chart-inner').innerHTML = scoped.map(n => {
    const spent = spend[n] || 0;
    const plan = clientPlanFor(c.id, n);
    const pct = plan ? Math.min(100, (spent / plan) * 100) : 0;
    return `<div class="net-row">
      <span class="net-name">${n}</span>
      <div class="bar"><div class="bar-fill ${n}" style="width:${pct}%"></div></div>
      <span class="net-val">${money(spent)} <span class="muted">/ ${plan ? money(plan) : '—'}</span></span>
    </div>`;
  }).join('');

  $('#spend-draw').onclick = drawSpend;
  renderInvoices();
  renderLedger();
}

/* A client's per-network plan comes from that client's own workflow run when
   one exists, else from an explicit monthlyPlan split, else unknown. */
function clientPlanFor(clientId, network) {
  const run = state.clientRuns?.[clientId];
  const split = run?.stages?.[8]?.output?.network_split;
  if (Array.isArray(split)) {
    const hit = split.find(s => s.network === network);
    if (hit) return Number(hit.monthly_budget) || null;
  }
  const c = Wallet.client(clientId);
  if (c?.monthlyPlan && c.agencies?.length) return Number(c.monthlyPlan) / c.agencies.length;
  if (c?.monthlyPlan) return Number(c.monthlyPlan) / 3;
  return null;
}

function selectClient(id) {
  $('#client-select').value = id;
  renderWallet();
}

function renderInvoices() {
  const rows = Wallet.invoices();
  const host = $('#invoice-table');
  if (!rows.length) { host.innerHTML = `<tr><td colspan="7" class="muted">No invoices yet.</td></tr>`; return; }
  host.innerHTML = rows.map(i => `
    <tr>
      <td><code>${escapeHtml(i.id)}</code></td>
      <td>${escapeHtml(i.clientName)}</td>
      <td>${money(i.amount, i.currency)}</td>
      <td>${escapeHtml(i.dueDate || '—')}</td>
      <td><span class="pill ${i.status}">${escapeHtml(i.status)}</span></td>
      <td>${money(Wallet.balance(i.clientId), i.currency)}</td>
      <td>${i.status === 'paid' ? '<span class="muted">credited to wallet</span>'
        : `<button class="btn small" onclick="payInvoice('${escapeHtml(i.id)}')">Record payment from PayPal</button>`}</td>
    </tr>`).join('');
}

function renderLedger() {
  const cid = activeClientId();
  const rows = [...(cid ? Wallet.ledgerFor(cid) : Wallet.ledger())].reverse();
  const host = $('#ledger-table');
  if (!rows.length) { host.innerHTML = `<tr><td colspan="5" class="muted">No movements in this wallet.</td></tr>`; return; }
  host.innerHTML = rows.map(e => `
    <tr>
      <td class="muted">${new Date(e.at).toLocaleString()}</td>
      <td><span class="pill ${e.type === 'topup' || e.type === 'transfer_in' ? 'complete' : 'running'}">${escapeHtml(e.type.replace(/_/g,' '))}</span></td>
      <td>${e.network ? escapeHtml(e.network) : '—'}</td>
      <td class="amt-${e.type}">${e.type === 'spend' || e.type === 'refund' || e.type === 'transfer_out' ? '−' : '+'}${money(e.amount, e.currency || 'USD')}</td>
      <td>${escapeHtml(e.note || e.campaign || e.invoiceId || '')}</td>
    </tr>`).join('');
}

/* ---------------- client + money actions ---------------- */

function addClient() {
  const name = $('#new-client-name').value.trim();
  if (!name) { flash('#new-client-name'); return; }
  const chosen = $$('.net-toggle').filter(el => el.checked).map(el => el.value);
  const c = Wallet.ensureClient({
    name,
    currency: $('#new-client-currency').value,
    agencies: chosen,
    monthlyPlan: Number($('#new-client-plan').value) || null
  });
  $('#new-client-name').value = '';
  $('#new-client-plan').value = '';
  renderWallet();
  appendLog(`Client wallet opened: ${c.name} (scope: ${c.agencies.length ? c.agencies.join(', ') : 'all networks'}).`);
}

function createInvoiceFromForm() {
  const cid = $('#client-select').value;
  let inv;
  try {
    inv = Wallet.createInvoice({
      clientId: cid || null,
      clientName: $('#inv-client').value.trim() || Wallet.client(cid)?.name || 'Unnamed client',
      clientEmail: $('#inv-email').value.trim(),
      amount: $('#inv-amount').value,
      currency: $('#inv-currency').value,
      description: $('#inv-desc').value.trim() || 'Prepaid ad budget',
      dueDate: $('#inv-due').value
    });
  } catch (err) {
    $('#pay-note').textContent = err.message;
    return;
  }
  renderWallet();
  appendLog(`Invoice ${inv.id} raised against ${inv.clientName}. Balance unchanged until payment.`);
}

function payInvoice(id) {
  const inv = Wallet.invoices().find(i => i.id === id);
  if (!inv) return;
  const r = Wallet.markPaid(id);
  $('#pay-note').textContent = r.alreadyPaid
    ? `${id} was already settled — no client wallet was credited twice.`
    : `${id} settled. ${money(inv.amount, inv.currency)} credited to ${inv.clientName}'s wallet only.`;
  renderWallet();
  appendLog(`Invoice ${id} paid; ${inv.clientName}'s wallet credited.`);
}

function drawSpend() {
  const cid = activeClientId();
  try {
    const tx = Wallet.drawSpend({
      clientId: cid,
      network: $('#spend-network').value,
      amount: $('#spend-amount').value,
      campaign: $('#spend-campaign').value.trim()
    });
    const c = Wallet.client(cid);
    $('#spend-note').textContent = `${money(tx.amount)} drawn from ${c.name}'s wallet for ${tx.network}. Remaining: ${money(Wallet.balance(cid), c.currency)}.`;
    renderWallet();
  } catch (err) {
    $('#spend-note').textContent = err.message;
  }
}

function transferFunds() {
  try {
    const r = Wallet.transfer({
      fromClientId: $('#tr-from').value,
      toClientId: $('#tr-to').value,
      amount: $('#tr-amount').value,
      note: $('#tr-note').value.trim()
    });
    $('#tr-note-out').textContent = `${money(r.amount)} transferred from ${r.from} to ${r.to}, recorded as two attributed entries.`;
    renderWallet();
  } catch (err) {
    $('#tr-note-out').textContent = err.message;
  }
}

function refundFunds() {
  const cid = activeClientId();
  try {
    const tx = Wallet.refund({ clientId: cid, amount: $('#refund-amount').value, note: $('#refund-note').value.trim() });
    $('#refund-out').textContent = `${money(tx.amount)} refunded from ${Wallet.client(cid).name}'s wallet.`;
    renderWallet();
  } catch (err) {
    $('#refund-out').textContent = err.message;
  }
}

function resetWallet() {
  Wallet.reset();
  $('#spend-note').textContent = 'All client wallets cleared.';
  $('#pay-note').textContent = '';
  renderWallet();
}

/* ---------------- setup ---------------- */

function renderSetup() {
  const m = ENGINE_MODES[state.config.mode] || ENGINE_MODES.sample;
  $('#mode-note').textContent = m.note || '';
  $('#field-endpoint').style.display = m.needsEndpoint ? '' : 'none';
  $('#field-key').style.display = m.needsKey ? '' : 'none';
}

function readConfig() {
  const mode = $('#cfg-mode').value;
  return {
    mode,
    endpoint: $('#cfg-endpoint').value.trim(),
    apiKey: $('#cfg-key').value.trim()
  };
}

function saveConfig() {
  state.config = readConfig();
  $('#cfg-note').textContent = `Run mode set to ${ENGINE_MODES[state.config.mode].label}.`;
  renderSetup();
}

/* ---------------- wiring ---------------- */

function init() {
  $$('.nav-item').forEach(el => el.onclick = () => setView(el.dataset.view));
  $('#run-btn').onclick = startRun;
  $('#load-sample').onclick = () => {
    $('#brief-input').value = `Northwind Fitness Co. — boutique gym, metro area.
We sell a 12-week coached strength programme, app tracking, real coaches.
Goal is leads: booked sessions. Budget is about 6k a month, USD, and we can
stretch a little if it works. We have a logo, two testimonial videos, and a
landing page that is a bit dated. Meta pixel is already installed, no Google
Ads account yet. Important: brand policy says no before/after body imagery,
and we cannot discount below our published rate card. No idea what our
cost per acquisition has been — we have never tracked it properly.
Asset note: we have no vertical video at all.`;
    appendLog('Loaded the sample brief.');
  };
  $('#clear-log').onclick = () => { state.runLog = []; renderRunLog(); };

  $('#cfg-mode').onchange = () => {
    $('#cfg-endpoint').value = '';
    $('#cfg-key').value = '';
    renderSetup();
  };
  $('#cfg-save').onclick = saveConfig;

  $('#inv-create').onclick = createInvoiceFromForm;
  $('#wallet-reset').onclick = resetWallet;
  $('#client-select').onchange = renderWallet;
  $('#new-client-add').onclick = addClient;
  $('#transfer-btn').onclick = transferFunds;
  $('#refund-btn').onclick = refundFunds;

  // Seed the setup form.
  const sel = $('#cfg-mode');
  sel.innerHTML = Object.entries(ENGINE_MODES)
    .map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  sel.value = 'sample';
  $('#cfg-endpoint').value = '';
  $('#cfg-key').value = '';
  renderSetup();

  // Migrate any pre-per-client data, then seed two separate client wallets.
  const mig = Wallet.migrateLegacy();
  if (mig.migrated) appendLog(`Migrated ${mig.rows} legacy ledger row(s) into "${mig.holder}" — they could not be attributed to a client.`);

  if (!Wallet.clients().length) {
    const a = Wallet.ensureClient({ name: 'Northwind Fitness Co.', currency: 'USD', agencies: ['meta','google','tiktok'], monthlyPlan: 6000 });
    const b = Wallet.ensureClient({ name: 'Halden Coffee Roasters', currency: 'USD', agencies: ['meta','tiktok'], monthlyPlan: 2500 });
    Wallet.createInvoice({ clientId: a.id, clientName: a.name, clientEmail: 'ops@northwind.example', amount: 6000, currency: 'USD', description: 'December prepaid ad budget', dueDate: '2026-12-15' });
    Wallet.createInvoice({ clientId: b.id, clientName: b.name, clientEmail: 'accounts@halden.example', amount: 2500, currency: 'USD', description: 'December prepaid ad budget', dueDate: '2026-12-15' });
  }

  renderStageList();
  renderStageDetail();
  renderReport();
  renderWallet();
  renderRunLog();

  window.addEventListener('error', e => appendLog(`UI error: ${e.message}`));
}

document.addEventListener('DOMContentLoaded', init);
