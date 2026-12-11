/* ============================================================
   WEEKLY PERFORMANCE REVIEW + CAMPAIGN RECOMMENDER
   Two additions:
     A. recommendCampaign() — the creative stage names the
        preferred campaign to run, not just a pile of ads.
     B. Stage 11 — reads weekly actuals and returns a
        ramp / hold / kill verdict per ad, per week.
   ============================================================ */

/* ------------------------------------------------------------
   A. CAMPAIGN RECOMMENDER
   Scores every generated ad variant against the client's goal
   and returns one preferred campaign plus the runners-up.
   ------------------------------------------------------------ */

const GOAL_WEIGHTS = {
  leads:         { offer_clarity: 0.30, hook_strength: 0.25, audience_fit: 0.25, platform_fit: 0.20 },
  sales:         { offer_clarity: 0.30, hook_strength: 0.20, audience_fit: 0.20, platform_fit: 0.30 },
  awareness:     { offer_clarity: 0.15, hook_strength: 0.35, audience_fit: 0.25, platform_fit: 0.25 },
  app_installs:  { offer_clarity: 0.20, hook_strength: 0.30, audience_fit: 0.20, platform_fit: 0.30 },
  traffic:       { offer_clarity: 0.20, hook_strength: 0.30, audience_fit: 0.20, platform_fit: 0.30 }
};

/* Recommendation survives stage 10 only if it is mathematically sound,
   so the checker runs on every generated recommendation. */
function checkRecommendation(rec, variantCount) {
  const problems = [];
  if (!rec || typeof rec !== 'object') return ['recommendation missing'];
  if (!rec.preferred) problems.push('recommendation has no preferred campaign');

  const scores = rec.scored_variants || [];
  if (variantCount && scores.length !== variantCount) {
    problems.push(`scored ${scores.length} variants but ${variantCount} were produced`);
  }
  for (const s of scores) {
    if (typeof s.score !== 'number' || s.score < 0 || s.score > 100) {
      problems.push(`variant ${s.variant_id} score ${s.score} is outside 0-100`);
    }
    const wsum = Object.values(s.breakdown || {}).reduce((a, b) => a + Number(b), 0);
    if (s.breakdown && Math.abs(wsum - 100) > 1) {
      problems.push(`variant ${s.variant_id} sub-scores total ${wsum}, expected 100`);
    }
  }
  if (scores.length) {
    const top = scores.reduce((a, b) => (b.score > a.score ? b : a));
    if (rec.preferred && top.variant_id !== rec.preferred.variant_id) {
      problems.push(`preferred is ${rec.preferred.variant_id} but the highest score is ${top.variant_id} (${top.score})`);
    }
  }
  if (rec.confidence === undefined) problems.push('recommendation has no confidence level');
  return problems;
}

/* Deterministic scorer — same as the shippable rules, applied locally.
   The ordering is computed here rather than left to the operator,
   so the "preferred" pick is never a matter of taste. */
function scoreVariants(variants, goal, research) {
  const w = GOAL_WEIGHTS[goal] || GOAL_WEIGHTS.leads;
  return variants.map(v => {
    // Heuristics that a reviewer can audit, not hidden weights.
    const offer_clarity = clamp(
      (/\d/.test(v.headline || '') ? 25 : 12) +          // a concrete number
      ((v.cta || '').length > 8 ? 25 : 15) +             // a real call to action
      ((v.primary_text || '').split(/\s+/).length > 25 ? 25 : 18) + // enough body
      ((v.description || '').length > 5 ? 25 : 12)
    );
    const hook_strength = clamp(
      ((v.headline || '').length <= 60 ? 35 : 18) +      // platform truncation
      (/\?|\./.test(v.headline || '') ? 20 : 12) +
      (/you|your/i.test(v.headline || '') ? 25 : 10) +   // second person
      (/free|no |without|never/i.test(v.headline + ' ' + v.primary_text || '') ? 20 : 12)
    );
    const audience_fit = clamp(
      (research?.audience_segments?.some(s => (v.target_segment || '') === s.name) ? 50 : 30) +
      ((v.platform_fit || []).length >= 2 ? 50 : 30)
    );
    const platform_fit = clamp(((v.platform_fit || []).length / 3) * 100);

    const breakdown = {
      offer_clarity, hook_strength, audience_fit, platform_fit
    };
    const score = Math.round(
      breakdown.offer_clarity * w.offer_clarity +
      breakdown.hook_strength * w.hook_strength +
      breakdown.audience_fit * w.audience_fit +
      breakdown.platform_fit * w.platform_fit
    );
    return { variant_id: `${v.angle_id}-${(v.headline || '').slice(0, 18)}`, ...breakdown, score, source: v };
  }).sort((a, b) => b.score - a.score);
}

function clamp(n, lo = 0, hi = 100) { return Math.max(lo, Math.min(hi, Math.round(n))); }

/* ------------------------------------------------------------
   B. STAGE 11 — WEEKLY PERFORMANCE REVIEW
   Reads the actuals for a week plus the previous week, applies
   stage 9's rubric, and returns a verdict per ad per week.
   ------------------------------------------------------------ */

/* The decision engine. Runs on real numbers, so the verdict is
   reproducible and defensible rather than a matter of opinion. */
function decideAction(metric) {
  const { spend, conversions, cps, cpsTarget, prevCps } = metric;

  if (spend < 50 || conversions < 3) {
    return { action: 'insufficient_data', reason: `Only ${conversions} conversion(s) on ${round2(spend)} spend — below the threshold for a call.` };
  }
  if (cps === null || cps === undefined) {
    return { action: 'insufficient_data', reason: 'No conversions recorded, so cost per conversion cannot be computed.' };
  }
  // Absolute threshold: far above target is killed regardless of trend.
  if (cps > cpsTarget * 1.5) {
    return { action: 'kill', reason: `Cost per conversion ${round2(cps)} is ${round2((cps / cpsTarget - 1) * 100)}% above the ${round2(cpsTarget)} target.` };
  }
  if (prevCps && cps < prevCps * 0.85) {
    return { action: 'ramp_up', reason: `Cost per conversion improved ${round2((1 - cps / prevCps) * 100)}% week over week (${round2(prevCps)} → ${round2(cps)}).` };
  }
  if (prevCps && cps > prevCps * 1.15) {
    return { action: 'kill', reason: `Cost per conversion worsened ${round2((cps / prevCps - 1) * 100)}% week over week (${round2(prevCps)} → ${round2(cps)}).` };
  }
  if (cps <= cpsTarget) {
    return { action: 'hold_scale_ready', reason: `At or below target (${round2(cps)} vs ${round2(cpsTarget)}). Leave running — do not change what is working.` };
  }
  return { action: 'hold_watch', reason: `Between target and the kill threshold. Hold steady and re-read next week.` };
}

function round2(n) { return Math.round(Number(n) * 100) / 100; }

const ACTION_LABEL = {
  ramp_up: 'Ramp up',
  hold_scale_ready: 'Leave alone — scale-ready',
  hold_watch: 'Leave alone — watching',
  kill: 'Kill',
  insufficient_data: 'Not enough data yet'
};

/* Builds a week's review from raw actuals rows. Rows are the shape a
   network's daily reporting gives us, collapsed to the week. */
function reviewWeek({ weekLabel, actuals, priorActuals = [], targets = {}, rubric = [] }) {
  const cpsTarget = Number(targets.cost_per_conversion) || 40;

  const byAd = {};
  for (const r of actuals) {
    const k = `${r.network}::${r.campaign}::${r.ad}`;
    byAd[k] = byAd[k] || { network: r.network, campaign: r.campaign, ad: r.ad, angle: r.angle, spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 };
    const t = byAd[k];
    t.spend += Number(r.spend || 0);
    t.impressions += Number(r.impressions || 0);
    t.clicks += Number(r.clicks || 0);
    t.conversions += Number(r.conversions || 0);
    t.revenue += Number(r.revenue || 0);
  }

  const priorByAd = {};
  for (const r of priorActuals) {
    const k = `${r.network}::${r.campaign}::${r.ad}`;
    priorByAd[k] = priorByAd[k] || { spend: 0, conversions: 0 };
    priorByAd[k].spend += Number(r.spend || 0);
    priorByAd[k].conversions += Number(r.conversions || 0);
  }

  const rows = Object.entries(byAd).map(([k, t]) => {
    const p = priorByAd[k];
    const cps = t.conversions ? t.spend / t.conversions : null;
    const prevCps = p && p.conversions ? p.spend / p.conversions : null;
    const ctr = t.impressions ? (t.clicks / t.impressions) * 100 : 0;
    const roas = t.spend ? t.revenue / t.spend : 0;

    const verdict = decideAction({
      spend: t.spend, conversions: t.conversions,
      cps, prevCps, cpsTarget
    });

    return {
      network: t.network,
      campaign: t.campaign,
      ad: t.ad,
      angle: t.angle || '',
      spend: round2(t.spend),
      impressions: t.impressions,
      clicks: t.clicks,
      conversions: t.conversions,
      revenue: round2(t.revenue),
      ctr: round2(ctr),
      cost_per_conversion: cps === null ? null : round2(cps),
      prior_cost_per_conversion: prevCps === null ? null : round2(prevCps),
      roas: round2(roas),
      action: verdict.action,
      action_label: ACTION_LABEL[verdict.action],
      reason: verdict.reason
    };
  }).sort((a, b) => b.spend - a.spend);

  const totalSpend = round2(rows.reduce((s, r) => s + r.spend, 0));
  const totalConv = rows.reduce((s, r) => s + r.conversions, 0);
  const totalRevenue = round2(rows.reduce((s, r) => s + r.revenue, 0));

  const byNetwork = {};
  for (const r of rows) {
    byNetwork[r.network] = byNetwork[r.network] || { network: r.network, spend: 0, conversions: 0, revenue: 0 };
    byNetwork[r.network].spend = round2(byNetwork[r.network].spend + r.spend);
    byNetwork[r.network].conversions += r.conversions;
    byNetwork[r.network].revenue = round2(byNetwork[r.network].revenue + r.revenue);
  }
  for (const n of Object.values(byNetwork)) {
    n.share_of_spend = totalSpend ? round2((n.spend / totalSpend) * 100) : 0;
    n.cost_per_conversion = n.conversions ? round2(n.spend / n.conversions) : null;
    n.roas = n.spend ? round2(n.revenue / n.spend) : 0;
  }

  const verdicts = { ramp_up: 0, hold_scale_ready: 0, hold_watch: 0, kill: 0, insufficient_data: 0 };
  for (const r of rows) verdicts[r.action]++;

  // Rubric scoring — weights come from stage 9 so the same scorecard
  // is used to grade the plan and the results.
  const scorecard = (rubric.length ? rubric : [
    { dimension: 'Cost per conversion', weight_percent: 40 },
    { dimension: 'Conversion volume', weight_percent: 25 },
    { dimension: 'Click-through quality', weight_percent: 15 },
    { dimension: 'Return on ad spend', weight_percent: 20 }
  ]).map(dim => {
    let raw = 0;
    const d = dim.dimension.toLowerCase();
    if (d.includes('cost')) raw = totalConv ? clamp(100 - ((totalSpend / totalConv) / (cpsTarget * 1.6) * 100)) : 0;
    else if (d.includes('volume')) raw = clamp((totalConv / 60) * 100);
    else if (d.includes('click')) raw = clamp((rows.reduce((s, r) => s + r.ctr, 0) / (rows.length || 1)) * 40);
    else if (d.includes('return') || d.includes('roas')) raw = clamp(roasScore(totalRevenue, totalSpend));
    else raw = 50;
    return { dimension: dim.dimension, weight_percent: dim.weight_percent, score: raw };
  });
  const overall = Math.round(scorecard.reduce((s, c) => s + c.score * (c.weight_percent / 100), 0));

  return {
    week_label: weekLabel,
    totals: {
      spend: totalSpend,
      conversions: totalConv,
      revenue: totalRevenue,
      cost_per_conversion: totalConv ? round2(totalSpend / totalConv) : null,
      roas: totalSpend ? round2(totalRevenue / totalSpend) : 0
    },
    by_network: Object.values(byNetwork),
    rows,
    counts: {
      ramp_up: verdicts.ramp_up,
      leave_alone: verdicts.hold_scale_ready + verdicts.hold_watch,
      kill: verdicts.kill,
      insufficient_data: verdicts.insufficient_data
    },
    scorecard,
    overall_score: overall
  };
}

function roasScore(revenue, spend) {
  if (!spend) return 0;
  const roas = revenue / spend;
  return clamp((roas / 4) * 100);   // 4x ROAS scores full marks
}

/* ------------------------------------------------------------
   C. SAMPLE WEEKS — so the report shape is visible before any
   network is connected. Clearly labelled as sample data.
   ------------------------------------------------------------ */

function sampleWeeks() {
  const mk = (network, campaign, ad, angle, spend, impressions, clicks, conversions, revenue) =>
    ({ network, campaign, ad, angle, spend, impressions, clicks, conversions, revenue });

  const week1 = [
    mk('meta',   'NWF | Leads | Angle Test', 'Angle B — Risk-free commitment', 'B', 780, 96400, 1930, 41, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle A — Progress blind spot',  'A', 760, 91200, 1640, 29, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle C — Strength not scales',  'C', 740, 88600, 1490, 24, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle D — Coaching vs access',   'D', 720, 84100, 1380, 17, 0),
    mk('google', 'NWF | Search | Coached Strength', 'Search — coached strength', 'B', 610, 12800, 940, 19, 0),
    mk('google', 'NWF | PMax | Programme', 'PMax — programme assets', 'C', 590, 41200, 1100, 12, 0),
    mk('tiktok', 'NWF | Conversions | Angle D', 'Angle D — 15s vertical', 'D', 400, 138000, 2210, 11, 0),
    mk('tiktok', 'NWF | Conversions | Angle D', 'Angle B — 15s vertical', 'B', 400, 132400, 1980, 9, 0)
  ];

  const week2 = [
    mk('meta',   'NWF | Leads | Angle Test', 'Angle B — Risk-free commitment', 'B', 980, 121000, 2680, 62, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle A — Progress blind spot',  'A', 620, 74200, 1210, 19, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle C — Strength not scales',  'C', 610, 71900, 1180, 18, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle D — Coaching vs access',   'D', 390, 43800, 640, 6, 0),
    mk('google', 'NWF | Search | Coached Strength', 'Search — coached strength', 'B', 700, 14100, 1120, 24, 0),
    mk('google', 'NWF | PMax | Programme', 'PMax — programme assets', 'C', 580, 39800, 990, 14, 0),
    mk('tiktok', 'NWF | Conversions | Angle D', 'Angle D — 15s vertical', 'D', 420, 149000, 2380, 12, 0),
    mk('tiktok', 'NWF | Conversions | Angle D', 'Angle B — 15s vertical', 'B', 420, 143200, 2110, 7, 0)
  ];

  const week3 = [
    mk('meta',   'NWF | Leads | Angle Test', 'Angle B — Risk-free commitment', 'B', 1450, 178000, 4120, 96, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle A — Progress blind spot',  'A', 700, 82100, 1310, 22, 0),
    mk('meta',   'NWF | Leads | Angle Test', 'Angle C — Strength not scales',  'C', 300, 34100, 540, 7, 0),
    mk('google', 'NWF | Search | Coached Strength', 'Search — coached strength', 'B', 780, 15600, 1290, 29, 0),
    mk('google', 'NWF | PMax | Programme', 'PMax — programme assets', 'C', 570, 38100, 940, 15, 0),
    mk('tiktok', 'NWF | Conversions | Angle D', 'Angle D — 15s vertical', 'D', 430, 152000, 2450, 13, 0)
  ];

  return [
    { label: 'Week 1 — 24 Nov to 30 Nov', actuals: week1, prior: [] },
    { label: 'Week 2 — 1 Dec to 7 Dec', actuals: week2, prior: week1 },
    { label: 'Week 3 — 8 Dec to 14 Dec', actuals: week3, prior: week2 }
  ];
}

if (typeof module !== 'undefined') {
  module.exports = { GOAL_WEIGHTS, scoreVariants, checkRecommendation,
                     reviewWeek, decideAction, sampleWeeks, ACTION_LABEL };
}
