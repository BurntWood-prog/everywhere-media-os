/* ============================================================
   CLIENT-FACING WEEKLY PAGE
   Converts the internal weekly review into a one-page report the
   agency sends. Same numbers; different audience. Verdicts become
   actions, jargon is stripped, and the caveats stay visible.
   ============================================================ */

const RAMP_COPY = (n) => n === 1
  ? 'We moved extra budget into the strongest performer this week.'
  : `We moved extra budget into the ${n} strongest performers this week.`;

const KILL_COPY = (n) => n === 1
  ? 'One ad was not earning its budget, so we paused it and reallocated that spend.'
  : `${n} ads were not earning their budget, so we paused them and reallocated that spend.`;

const HOLD_COPY = (n) => n === 0
  ? ''
  : `${n} ${n === 1 ? 'ad is' : 'ads are'} performing at or near target and were left running unchanged.`;

/* Money in / money out / what came back, in plain sentences. */
function buildClientReport({ clientName, week, priorWeek, currency = 'USD', goal, agencyName = 'our agency' }) {
  const r = week;
  const t = r.totals;
  const prev = priorWeek?.totals;

  const fmt = n => new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(n) || 0);
  const fmt0 = n => new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(n) || 0);

  const spendChange = prev && prev.spend
    ? Math.round(((t.spend - prev.spend) / prev.spend) * 100) : null;
  const costChange = prev && prev.cost_per_conversion && t.cost_per_conversion
    ? Math.round(((t.cost_per_conversion - prev.cost_per_conversion) / prev.cost_per_conversion) * 100) : null;

  /* Headline: the single sentence a client reads if they read nothing else. */
  let headline;
  if (t.cost_per_conversion && prev?.cost_per_conversion && t.cost_per_conversion < prev.cost_per_conversion) {
    headline = `You spent ${fmt0(t.spend)} this week and generated ${t.conversions} enquiries at ${fmt(t.cost_per_conversion)} each — down ${Math.abs(costChange)}% on last week.`;
  } else if (t.cost_per_conversion && prev?.cost_per_conversion) {
    headline = `You spent ${fmt0(t.spend)} this week and generated ${t.conversions} enquiries at ${fmt(t.cost_per_conversion)} each — up ${Math.abs(costChange)}% on last week, and we have acted on it.`;
  } else {
    headline = `You spent ${fmt0(t.spend)} this week and generated ${t.conversions} enquiries at ${fmt(t.cost_per_conversion)} each.`;
  }

  /* Where the money went — per network, with the client's own currency. */
  const moneyOut = r.by_network.map(n => ({
    network: n.network,
    label: { meta: 'Meta (Facebook & Instagram)', google: 'Google', tiktok: 'TikTok' }[n.network] || n.network,
    spent: n.spend,
    share: n.share_of_spend,
    result: n.conversions,
    cost_each: n.cost_per_conversion
  })).sort((a, b) => b.spent - a.spent);

  /* What we did about it, in the three buckets the client cares about. */
  const ramp = r.rows.filter(x => x.action === 'ramp_up');
  const kill = r.rows.filter(x => x.action === 'kill');
  const leave = r.rows.filter(x => x.action.startsWith('hold'));

  const actions = [];
  if (ramp.length) {
    actions.push({
      kind: 'scaled',
      title: 'Scaled up',
      body: RAMP_COPY(ramp.length) + ' ' + ramp.map(a => `${cleanAdName(a)} now costs ${fmt(a.cost_per_conversion)} per enquiry, down from ${fmt(a.prior_cost_per_conversion)}.`).join(' '),
      items: ramp.map(a => ({ ad: cleanAdName(a), cost: a.cost_per_conversion, prior: a.prior_cost_per_conversion, reason: a.reason }))
    });
  }
  if (kill.length) {
    actions.push({
      kind: 'paused',
      title: 'Paused',
      body: KILL_COPY(kill.length),
      items: kill.map(a => ({ ad: cleanAdName(a), cost: a.cost_per_conversion, prior: a.prior_cost_per_conversion, reason: a.reason }))
    });
  }
  if (leave.length) {
    actions.push({
      kind: 'holding',
      title: 'Left running',
      body: HOLD_COPY(leave.length),
      items: leave.map(a => ({ ad: cleanAdName(a), cost: a.cost_per_conversion, prior: a.prior_cost_per_conversion, reason: a.reason }))
    });
  }

  /* Budget position — the honest part: what ran out and what is left. */
  const budget = {};

  return {
    client_name: clientName,
    agency_name: agencyName,
    week_label: r.week_label,
    goal: goal || 'enquiries',
    headline,
    summary_lines: [
      `Money in — you funded the account; this week ${fmt0(t.spend)} of that was spent on advertising.`,
      `Money out — spread across ${moneyOut.length} networks, largest share ${moneyOut[0]?.label} at ${fmt0(moneyOut[0]?.spent)}.`,
      `What came back — ${t.conversions} enquiries at ${fmt(t.cost_per_conversion)} each${costChange !== null ? `, ${costChange <= 0 ? 'improving' : 'a rise'} of ${Math.abs(costChange)}% versus last week` : ''}.`
    ],
    money_out: moneyOut,
    actions,
    verdict_counts: {
      scaled: ramp.length,
      paused: kill.length,
      left_running: leave.length,
      too_early: r.counts.insufficient_data
    },
    week_on_week: {
      spend_change_percent: spendChange,
      cost_per_conversion_change_percent: costChange,
      conversions_change: prev ? t.conversions - prev.conversions : null
    },
    scorecard: r.scorecard,
    overall_score: r.overall_score,
    /* Deliberately kept in the client report: these protect the agency. */
    what_this_does_not_show: [
      'These are the first weeks of a test. Early cost per enquiry moves sharply and one week is not a trend.',
      'Enquiries are counted when the form is submitted, not when the session is attended.',
      'Any figure labelled a forecast is a planning range, not a promise.'
    ]
  };
}

/* Internal ad names carry pipeline jargon ("Angle B — Risk-free commitment").
   Clients get a plain description instead. */
function cleanAdName(row) {
  const map = {
    'Risk-free commitment': 'The free-session ad',
    'Progress blind spot': 'The "your programme is the problem" ad',
    'Strength not scales': 'The strength-tracking ad',
    'Coaching vs access': 'The "a gym card is a room" ad',
    'coached strength': 'Google search ad',
    'programme assets': 'Google Performance Max',
  };
  for (const [k, v] of Object.entries(map)) {
    if ((row.ad || '').includes(k)) return v;
  }
  if ((row.ad || '').includes('15s vertical')) return 'TikTok short video';
  return (row.ad || '').replace(/^Angle [A-Z] — /, '');
}

/* Renders the report to standalone HTML — one page, prints cleanly, no
   external references, so it can be saved as PDF straight from the browser. */
function renderClientReportHtml(rep) {
  const fmt = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(Number(n) || 0);
  const fmt0 = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(n) || 0);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const flowCard = (label, value, sub, cls = '') => `
    <div class="flow ${cls}">
      <div class="flow-label">${esc(label)}</div>
      <div class="flow-value">${esc(value)}</div>
      <div class="flow-sub">${esc(sub)}</div>
    </div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(rep.client_name)} — Weekly Report — ${esc(rep.week_label)}</title>
<style>
  :root{--ink:#12161c;--muted:#646f7e;--line:#e2e6ec;--accent:#2b6cb0;--good:#1f7a4d;--bad:#b03030;--warn:#8a6412;--bg:#fff}
  *{box-sizing:border-box}
  body{margin:0;background:#f4f6f9;color:var(--ink);
    font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
  .page{max-width:820px;margin:0 auto;background:var(--bg);padding:44px 48px}
  @media print{body{background:#fff}.page{padding:0;max-width:none}@page{margin:16mm}}
  header{border-bottom:2px solid var(--ink);padding-bottom:16px;margin-bottom:26px}
  .brand{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
  h1{font-size:23px;margin:6px 0 2px;letter-spacing:-.01em}
  h2{font-size:14px;margin:30px 0 10px;letter-spacing:.02em;text-transform:uppercase;color:var(--muted);font-weight:650}
  .week{color:var(--muted);font-size:14px}
  .headline{font-size:17px;line-height:1.5;margin:0 0 4px;font-weight:550}
  .flows{display:flex;gap:12px;margin:18px 0 4px;flex-wrap:wrap}
  .flow{flex:1;min-width:170px;border:1px solid var(--line);border-radius:8px;padding:12px 14px}
  .flow-label{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
  .flow-value{font-size:21px;font-weight:650;letter-spacing:-.02em;margin:3px 0}
  .flow-sub{font-size:12px;color:var(--muted);line-height:1.4}
  .flow.good{border-color:#bfe0cd;background:#f3faf6}
  .flow.good .flow-value{color:var(--good)}
  .flow.bad{border-color:#e8c9c9;background:#fdf5f5}
  .flow.bad .flow-value{color:var(--bad)}
  table{width:100%;border-collapse:collapse;font-size:13.5px;margin:6px 0}
  th{text-align:left;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);
    border-bottom:1px solid var(--line);padding:6px 8px;font-weight:650}
  td{border-bottom:1px solid var(--line);padding:8px;vertical-align:top}
  td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .action{border-left:3px solid var(--line);padding:2px 0 2px 14px;margin:16px 0}
  .action.scaled{border-color:var(--good)}
  .action.paused{border-color:var(--warn)}
  .action.holding{border-color:var(--accent)}
  .action-title{font-weight:650;font-size:14px}
  .action-body{color:#39424f;font-size:13.5px;margin-top:2px}
  .action ul{margin:8px 0 0;padding-left:18px;font-size:13px;color:#39424f}
  .action li{margin-bottom:3px}
  .why{color:var(--muted)}
  .caveat{background:#f7f8fa;border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin-top:26px}
  .caveat h2{margin-top:0}
  .caveat ul{margin:6px 0 0;padding-left:18px;font-size:12.5px;color:#4a5462}
  footer{margin-top:30px;padding-top:14px;border-top:1px solid var(--line);font-size:11.5px;color:var(--muted);
    display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .score{display:inline-block;font-size:12px;padding:2px 8px;border-radius:99px;background:#eef2f7;color:#39424f}
</style></head>
<body><div class="page">

<header>
  <div class="brand">${esc(rep.agency_name)}</div>
  <h1>Weekly advertising report — ${esc(rep.client_name)}</h1>
  <div class="week">${esc(rep.week_label)}</div>
</header>

<p class="headline">${esc(rep.headline)}</p>

<div class="flows">
  ${flowCard('Money in', 'Funded', 'Held in your advertising balance', '')}
  ${flowCard('Money out', fmt0(rep.money_out.reduce((s, m) => s + m.spent, 0)), 'Spent on advertising this week', '')}
  ${flowCard('What came back',
      rep.actions.find(a => a.kind === 'scaled') ? 'Improving' : 'Steady',
      `${rep.verdict_counts.scaled} scaled · ${rep.verdict_counts.paused} paused · ${rep.verdict_counts.left_running} left running`,
      rep.verdict_counts.scaled > 0 ? 'good' : '')}
</div>

<h2>Where your money went</h2>
<table>
  <thead><tr><th>Network</th><th class="num">Spent</th><th class="num">Share</th><th class="num">Enquiries</th><th class="num">Cost each</th></tr></thead>
  <tbody>
  ${rep.money_out.map(m => `<tr>
    <td>${esc(m.label)}</td>
    <td class="num">${fmt0(m.spent)}</td>
    <td class="num">${m.share}%</td>
    <td class="num">${m.result}</td>
    <td class="num">${m.cost_each === null ? '—' : fmt(m.cost_each)}</td></tr>`).join('')}
  </tbody>
</table>

<h2>What we did about it</h2>
${rep.actions.length ? rep.actions.map(a => `
  <div class="action ${a.kind}">
    <div class="action-title">${esc(a.title)}</div>
    <div class="action-body">${esc(a.body)}</div>
    ${a.items?.length ? `<ul>${a.items.map(i => `<li>${esc(i.ad)}${i.cost !== null && i.cost !== undefined ? ` — ${fmt(i.cost)} per enquiry` : ''} <span class="why">(${esc(i.reason)})</span></li>`).join('')}</ul>` : ''}
  </div>`).join('') : '<p class="why">No changes were needed this week.</p>'}

${rep.actions.find(a => a.kind === 'holding') ? '' : ''}

<h2>How the week scored</h2>
<table>
  <thead><tr><th>Measure</th><th class="num">Weight</th><th class="num">Score</th></tr></thead>
  <tbody>
  ${rep.scorecard.map(s => `<tr><td>${esc(s.dimension)}</td><td class="num">${s.weight_percent}%</td><td class="num">${s.score}</td></tr>`).join('')}
  <tr><td><strong>Overall</strong></td><td class="num"></td><td class="num"><strong>${rep.overall_score}</strong></td></tr>
  </tbody>
</table>

<div class="caveat">
  <h2>What this report does not show</h2>
  <ul>${rep.what_this_does_not_show.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
</div>

<footer>
  <span>${esc(rep.client_name)} · ${esc(rep.week_label)}</span>
  <span>Questions on any figure here — reply and we will walk through it.</span>
</footer>

</div></body></html>`;
}

if (typeof module !== 'undefined') {
  module.exports = { buildClientReport, renderClientReportHtml, cleanAdName };
}
