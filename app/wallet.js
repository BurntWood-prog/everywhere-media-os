/* ============================================================
   PER-CLIENT PREPAID WALLETS
   Each client's funds are held in their own wallet. A drawdown
   names a client and is refused if it would cross into another
   client's balance — funds are never pooled.
   ============================================================ */

const WALLET_KEY = 'agency.wallets.v2';
const INVOICE_KEY = 'agency.invoices.v2';
const LEDGER_KEY = 'agency.ledger.v2';
const LEGACY_KEY = 'agency.wallet.v1';   // pre-per-client data, migrated on first load

const Wallet = {
  load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  save(key, val) { localStorage.setItem(key, JSON.stringify(val)); },

  /* ---------- clients ---------- */

  clients() { return this.load(WALLET_KEY, []); },

  /* Find by name, or create. Ids are stable so invoices and ledger rows keep resolving. */
  ensureClient({ id, name, currency = 'USD', agencies = null, monthlyPlan = null }) {
    const rows = this.clients();
    let c = id ? rows.find(x => x.id === id) : rows.find(x => x.name.toLowerCase() === String(name).toLowerCase());
    if (c) return c;
    c = {
      id: id || `cli_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name || 'Unnamed client',
      currency,
      createdAt: new Date().toISOString(),
      agencies: agencies || [],       // which networks this client's scope covers
      monthlyPlan: monthlyPlan        // planned monthly spend for this client
    };
    rows.push(c);
    this.save(WALLET_KEY, rows);
    return c;
  },

  client(id) { return this.clients().find(c => c.id === id) || null; },

  renameClient(id, name) {
    const rows = this.clients();
    const c = rows.find(x => x.id === id);
    if (!c) throw new Error(`No client ${id}`);
    c.name = name;
    this.save(WALLET_KEY, rows);
    return c;
  },

  /* Removing a client with a non-zero balance would strand money. Refuse. */
  removeClient(id) {
    const bal = this.balance(id);
    if (Math.abs(bal) > 0.005) {
      throw new Error(`Cannot remove ${this.client(id)?.name}: it still holds ${bal.toFixed(2)}. Refund or transfer the balance first.`);
    }
    const rows = this.clients().filter(c => c.id !== id);
    this.save(WALLET_KEY, rows);
  },

  /* ---------- ledger ---------- */

  ledger() { return this.load(LEDGER_KEY, []); },

  /* Every ledger row carries a clientId. Rows without one belong to the
     legacy pool and are surfaced, never silently attributed to a client. */
  ledgerFor(clientId) {
    return this.ledger().filter(e => e.clientId === clientId);
  },

  append(entry) {
    if (!entry.clientId && entry.type !== 'migration') {
      throw new Error('Refusing to write an unattributed ledger entry. Every movement must name its client.');
    }
    const rows = this.ledger();
    rows.push({
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      at: new Date().toISOString(),
      ...entry
    });
    this.save(LEDGER_KEY, rows);
    return rows[rows.length - 1];
  },

  /* Balance for one client, rebuilt from their own rows only. */
  balance(clientId) {
    return this.ledgerFor(clientId).reduce((sum, e) => {
      if (e.type === 'topup' || e.type === 'transfer_in' || e.type === 'adjustment_credit') return sum + Number(e.amount);
      if (e.type === 'spend' || e.type === 'fee' || e.type === 'refund' || e.type === 'transfer_out') return sum - Number(e.amount);
      return sum;
    }, 0);
  },

  /* Sum of every client's separately-held balance. Never a pooled figure. */
  totalHeld() {
    return this.clients().reduce((t, c) => t + this.balance(c.id), 0);
  },

  spendByNetwork(clientId) {
    const out = {};
    for (const e of this.ledgerFor(clientId)) {
      if (e.type !== 'spend') continue;
      out[e.network] = (out[e.network] || 0) + Number(e.amount);
    }
    return out;
  },

  /* ---------- invoices ---------- */

  invoices() { return this.load(INVOICE_KEY, []); },

  invoicesFor(clientId) { return this.invoices().filter(i => i.clientId === clientId); },

  createInvoice({ clientId, clientName, clientEmail, amount, currency, description, dueDate }) {
    const client = this.ensureClient({ id: clientId, name: clientName, currency });
    const rows = this.invoices();
    const inv = {
      id: `INV-${String(rows.length + 1).padStart(4, '0')}`,
      clientId: client.id,
      clientName: client.name,
      clientEmail,
      amount: Number(amount),
      currency: currency || client.currency,
      description, dueDate,
      status: 'draft',
      createdAt: new Date().toISOString(),
      paidAt: null,
      paypalInvoiceId: null
    };
    rows.push(inv);
    this.save(INVOICE_KEY, rows);
    return inv;
  },

  /* Idempotent, and credits only the invoice's own client's wallet. */
  markPaid(invoiceId, { paypalInvoiceId = null, at = new Date().toISOString() } = {}) {
    const rows = this.invoices();
    const inv = rows.find(i => i.id === invoiceId);
    if (!inv) throw new Error(`No invoice ${invoiceId}`);
    if (inv.status === 'paid') return { invoice: inv, alreadyPaid: true };

    inv.status = 'paid';
    inv.paidAt = at;
    inv.paypalInvoiceId = paypalInvoiceId;
    this.save(INVOICE_KEY, rows);

    this.append({
      type: 'topup',
      clientId: inv.clientId,
      amount: inv.amount,
      currency: inv.currency,
      invoiceId: inv.id,
      note: `Prepaid top-up — ${inv.description}`
    });

    return { invoice: inv, alreadyPaid: false };
  },

  /* ---------- spend ---------- */

  /* Drawdown against ONE client. The client's own balance is the only ceiling:
     another client's funded balance can never cover this spend. */
  drawSpend({ clientId, network, amount, campaign, note = '' }) {
    const client = this.client(clientId);
    if (!client) throw new Error('Unknown client — spend must be attributed to a client wallet.');

    const amt = Number(amount);
    if (!(amt > 0)) throw new Error('Spend amount must be positive.');

    if (client.agencies?.length && !client.agencies.includes(network)) {
      throw new Error(`${client.name} is not scoped to ${network}. Their funds cannot be spent there.`);
    }

    const bal = this.balance(clientId);
    if (amt > bal) {
      throw new Error(`${client.name} has insufficient prepaid balance. Available ${bal.toFixed(2)}, requested ${amt.toFixed(2)}. Other clients' funds are not accessible.`);
    }
    return this.append({ type: 'spend', clientId, network, amount: amt, campaign, note });
  },

  /* Moving money between clients is allowed, but only as an explicit,
     double-entry transfer that names both sides. Never implicit. */
  transfer({ fromClientId, toClientId, amount, note = '' }) {
    const amt = Number(amount);
    if (!(amt > 0)) throw new Error('Transfer amount must be positive.');
    if (fromClientId === toClientId) throw new Error('Source and destination are the same client.');
    const from = this.client(fromClientId), to = this.client(toClientId);
    if (!from || !to) throw new Error('Both clients must exist.');
    const bal = this.balance(fromClientId);
    if (amt > bal) throw new Error(`${from.name} has insufficient balance: ${bal.toFixed(2)} available.`);

    this.append({ type: 'transfer_out', clientId: fromClientId, amount: amt, note: `Transfer to ${to.name}. ${note}` });
    this.append({ type: 'transfer_in', clientId: toClientId, amount: amt, note: `Transfer from ${from.name}. ${note}` });
    return { from: from.name, to: to.name, amount: amt };
  },

  /* Corrections, attributed. */
  adjust({ clientId, amount, note }) {
    const amt = Number(amount);
    if (!(amt > 0)) throw new Error('Adjustment amount must be positive.');
    return this.append({ type: 'adjustment_credit', clientId, amount: amt, note });
  },

  refund({ clientId, amount, note }) {
    const amt = Number(amount);
    const bal = this.balance(clientId);
    if (amt > bal) throw new Error(`Refund exceeds ${this.client(clientId)?.name}'s balance of ${bal.toFixed(2)}.`);
    return this.append({ type: 'refund', clientId, amount: amt, note });
  },

  runway(clientId) {
    const client = this.client(clientId);
    const bal = this.balance(clientId);
    const plan = Number(client?.monthlyPlan || 0);
    if (!(plan > 0)) return { months: null, balance: bal, plan };
    return { months: bal / plan, balance: bal, plan };
  },

  /* ---------- migration from the single-pool v1 wallet ---------- */

  migrateLegacy() {
    if (this.load(LEDGER_KEY, null)) return { migrated: false, reason: 'already on v2' };
    const legacy = this.load(LEGACY_KEY, null);
    if (!legacy || !legacy.length) return { migrated: false, reason: 'no legacy data' };

    // Legacy rows cannot be split by client. They are preserved under an
    // explicit holding account and flagged, never assigned to a real client.
    const holder = this.ensureClient({ name: 'Unattributed (legacy pool)', currency: 'USD' });
    let moved = 0;
    for (const e of legacy) {
      this.append({
        type: e.type === 'topup' ? 'topup' : e.type === 'spend' ? 'spend' : 'adjustment_credit',
        clientId: holder.id,
        amount: Number(e.amount),
        currency: e.currency || 'USD',
        network: e.network,
        note: `Migrated from the pre-per-client ledger. ${e.note || ''}`.trim()
      });
      moved++;
    }
    return { migrated: true, rows: moved, holder: holder.name, balance: this.balance(holder.id) };
  },

  reset() {
    this.save(LEDGER_KEY, []);
    this.save(INVOICE_KEY, []);
    this.save(WALLET_KEY, []);
  }
};
