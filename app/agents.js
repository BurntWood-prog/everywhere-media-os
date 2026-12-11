/* ============================================================
   CAMPAIGN WORKFLOW — STAGE DEFINITIONS
   Ten sequential stages. Each takes the previous stage's output
   and returns a structured record matching its schema.
   ============================================================ */

const STAGES = [
  {
    id: 1,
    name: 'Client Brief Intake',
    role: 'Intake',
    icon: '📋',
    blurb: 'Normalises raw upload into a structured client profile.',
    inputs: ['Raw upload'],
    schema: {
      client_name: 'string',
      industry: 'string',
      product_or_service: 'string',
      primary_goal: 'one of awareness|leads|sales|app_installs|traffic',
      target_geography: 'string',
      budget_total: 'number',
      budget_currency: 'string (ISO 4217)',
      offer_summary: 'string',
      existing_assets: 'array of strings',
      constraints: 'array of strings',
      information_gaps: 'array of strings'
    },
    instruction: `This stage handles client intake for a performance advertising agency.
Input is a raw client brief from the agency owner. It may be messy: prose, a transcript,
bulleted notes, a URL dump, or half-complete.

Normalise it into the client profile schema. Rules:
- Infer nothing that the brief does not support. Where a field is genuinely absent,
  leave it as an empty string and add a plain-language entry to information_gaps.
- budget_total is a number only. If a budget range is given, use the midpoint.
- existing_assets means creative or accounts the client already has (logo, video, ad account,
  pixel, landing page). List only what is evidenced.
- constraints covers legal, brand, timing and platform restrictions stated or implied.`
  },
  {
    id: 2,
    name: 'Market Research',
    role: 'Research',
    icon: '🔍',
    blurb: 'Audience, competitors and positioning landscape.',
    inputs: ['Stage 1 profile'],
    schema: {
      audience_segments: 'array of { name, summary, demographics, psychographics, platforms }',
      competitors: 'array of { name, positioning, apparent_angles, weaknesses }',
      market_gaps: 'array of strings',
      category_norms: 'array of strings',
      seasonal_notes: 'array of strings',
      confidence: 'one of low|medium|high'
    },
    instruction: `This stage is market research. Input is the structured client profile.

Produce the research landscape an ads strategist needs. Rules:
- Name at least three audience segments, each with a distinct buying trigger.
- Competitors: identify plausible category competitors by name where the profile supports it.
  If the industry is too niche to name real competitors, describe the competitor archetypes instead
  and say so in the entry.
- market_gaps are openings the client could occupy — not generic advice.
- Set confidence honestly. A thin brief means low confidence, and you must say so rather than
  inventing detail to look thorough.`
  },
  {
    id: 3,
    name: 'Offer & Angle',
    role: 'Strategy',
    icon: '🎯',
    blurb: 'Picks the core promise and the hooks worth testing.',
    inputs: ['Stage 2 research'],
    schema: {
      core_offer: 'string',
      value_proposition: 'string',
      angles: 'array of { id, angle_name, hypothesis, target_segment, emotional_driver, hook }',
      riskiest_assumption: 'string',
      test_priority: 'array of angle ids in test order'
    },
    instruction: `This stage is offer strategy. Input is the research landscape.

Decide the offer and the angles to test. Rules:
- Produce between three and five angles. Each must be a genuinely different hypothesis about
  why the audience would act, not a reworded version of the last one.
- Each angle's hook is the actual opening line of an ad, written out in full.
- test_priority orders every angle by information value: what you would learn soonest and cheapest.
- riskiest_assumption names the single belief that, if wrong, invalidates the most downstream work.`
  },
  {
    id: 4,
    name: 'Copywriter',
    role: 'Copywriting',
    icon: '✍️',
    blurb: 'Headlines, primary text and CTAs per angle.',
    inputs: ['Stage 3 angles'],
    schema: {
      variants: 'array of { angle_id, headline, primary_text, description, cta, platform_fit }',
      compliance_flags: 'array of { text, concern }',
      notes: 'string'
    },
    instruction: `This stage is copywriting. Input is the selected angles.

Write ad copy for each angle. Rules:
- At least two variants per angle.
- platform_fit names the networks this variant suits (meta, google, tiktok) and why.
- Every claim must be supportable from the brief. Do not invent statistics, awards,
  guarantees, prices or testimonials that were not supplied.
- Flag anything in your own copy that a platform's advertising policy might reject
  or that needs substantiation — put it in compliance_flags with the exact text and the concern.
  This self-check is required, not optional.`
  },
  {
    id: 5,
    name: 'Visual Director',
    role: 'Creative Direction',
    icon: '🎨',
    blurb: 'Creative concepts and production-ready image specifications.',
    inputs: ['Stage 4 copy'],
    schema: {
      concepts: 'array of { angle_id, concept_name, visual_description, composition, setting, lighting, text_overlay, image_spec, aspect_ratios }',
      asset_list: 'array of { type, count, purpose }',
      production_notes: 'string'
    },
    instruction: `This stage is creative direction. Input is the copy.

Design one creative concept per angle, plus any supporting assets. Rules:
- image_spec is production-ready: subject, composition, setting, lighting and key detail,
  written as a self-contained visual description with no reference to this conversation.
- Do not put a safety disclaimer, no-nudity clause or similar into an image specification. Describe what
  is in the picture and stop.
- text_overlay is the exact words that appear in the image, quoted. Say so explicitly when a
  concept has none, so the image is not rendered with invented lettering.
- aspect_ratios lists only the ratios the named platforms actually take.
- asset_list is the full production shopping list with counts.`
  },
  {
    id: 6,
    name: 'Asset Generator',
    role: 'Production Coordination',
    icon: '🖼️',
    blurb: 'Prepares asset jobs and generates stills where possible.',
    inputs: ['Stage 5 concepts'],
    schema: {
      jobs: 'array of { job_id, concept_name, asset_type, spec, aspect_ratio, status }',
      manual_items: 'array of strings',
      handoff_note: 'string'
    },
    instruction: `This stage coordinates creative production.

Turn each concept into a production job. Rules:
- One job per asset, with a clean specification and the correct aspect ratio for its placement.
- This stage can produce still images but NOT video, animation or motion of any kind.
  Anything that moves goes in manual_items with a clear note that it needs a video tool
  or a human editor. Be explicit and do not silently drop it.
- status is "queued" for everything you hand on; the pipeline sets it to generated or manual.`
  },
  {
    id: 7,
    name: 'Landing & Cost Demo',
    role: 'Conversion Design',
    icon: '🧩',
    blurb: 'Landing page structure, copy and the cost-demo calculator.',
    inputs: ['Stage 6 assets', 'Stage 3 offer'],
    schema: {
      page_structure: 'array of { section, purpose, copy, cta }',
      headline: 'string',
      form_fields: 'array of { field, type, required, rationale }',
      cost_demo: 'array of { label, input_type, options_or_default, note }',
      trust_elements: 'array of strings',
      tracking_requirements: 'array of strings'
    },
    instruction: `This stage designs the destination page and cost demo.

Rules:
- page_structure runs top to bottom as the visitor experiences it, with real copy, not placeholders.
- The cost_demo is an interactive calculator the visitor completes to see their own price estimate.
  Each entry is one input: a slider, a select, a number field or a radio group. Include the
  formula note explaining how inputs become the displayed figure.
- form_fields should be the minimum needed to qualify a lead. Every extra field costs conversions —
  justify each one in rationale.
- tracking_requirements names the conversion events and platform pixels needed to measure this page.`
  },
  {
    id: 8,
    name: 'Media Planner',
    role: 'Media Planning',
    icon: '📊',
    blurb: 'Network split, campaign structure and flighting.',
    inputs: ['Stage 7 page', 'Stage 1 budget'],
    schema: {
      network_split: 'array of { network, share_percent, monthly_budget, rationale }',
      campaign_structure: 'array of { network, campaign_name, objective, ad_sets, targeting_summary, placements }',
      flighting: 'array of { phase, dates_or_duration, budget_share, purpose }',
      daily_caps: 'array of { network, daily_cap, rationale }',
      measurement_plan: 'array of strings',
      pacing_risks: 'array of strings'
    },
    instruction: `This stage plans media across Meta, Google and TikTok.

Rules:
- network_split shares must sum to exactly 100 and monthly_budget across networks must equal the
  client's budget_total from the brief. Check this arithmetic before returning.
- campaign_structure uses each network's real conventions: Meta uses campaign > ad set > ad with
  objectives like OUTCOME_SALES or OUTCOME_LEADS; Google uses campaign types like Search,
  Performance Max, Demand Gen; TikTok uses campaign > ad group > ad with objectives like
  TRAFFIC, CONVERSIONS, VIDEO_VIEWS.
- flighting starts conservatively: a learning phase, then a scaling phase, then an optimisation phase.
- pacing_risks names what could blow the budget or stall delivery.`
  },
  {
    id: 9,
    name: 'Performance Analyst',
    role: 'Performance Analysis',
    icon: '📈',
    blurb: 'Forecasts, scoring rubric and the A/B test plan.',
    inputs: ['Stage 8 plan', 'Stage 4 copy'],
    schema: {
      forecasts: 'array of { network, metric, low, mid, high, basis }',
      scoring_rubric: 'array of { dimension, weight_percent, what_good_looks_like }',
      ab_plan: 'array of { test_name, variable, variants, primary_metric, minimum_run, decision_rule }',
      kill_criteria: 'array of strings',
      confidence: 'one of low|medium|high',
      caveats: 'array of strings'
    },
    instruction: `This stage handles performance analysis. Input is the media plan and the copy.

Rules:
- Every forecast is a RANGE with a stated basis. Never a single number presented as fact.
  Benchmarks you are unsure of must be labelled as industry-typical or as your estimate,
  and caveats must say which figures are least reliable.
- scoring_rubric weights must sum to 100 and each dimension must be observable in the ad platforms'
  own reporting, not a vibe.
- ab_plan tests one variable at a time. minimum_run states the spend or duration before a call
  can be made, and decision_rule states the threshold in plain numbers.
- kill_criteria is what turns a campaign off.`
  },
  {
    id: 10,
    name: 'Account Manager',
    role: 'Account Management',
    icon: '📦',
    blurb: 'Packages everything into the client-facing deliverable.',
    inputs: ['All prior stages'],
    schema: {
      executive_summary: 'string',
      deliverable_index: 'array of { item, stage_source, status }',
      client_next_steps: 'array of { action, owner, due }',
      agency_next_steps: 'array of { action, owner, due }',
      risks_and_open_questions: 'array of strings',
      approval_required: 'array of strings'
    },
    instruction: `This stage packages the campaign for the client.

Rules:
- executive_summary is what the client reads first: the plan in plain language, the money,
  and what success looks like. No agency jargon.
- deliverable_index lists every artifact produced across the ten stages and which stage it came from.
- approval_required lists everything that must NOT ship until the client or the agency owner
  signs off — creative claims, spend commitments, anything flagged by earlier stages.
- risks_and_open_questions must repeat, in plain language, every information gap raised in
  stage 1 and every compliance flag raised in stage 4. These must not be lost by the final stage.`
  }
];

/* ---------- JSON schemas for provider structured output ---------- */

function buildRecordSchema(stage) {
  const props = {};
  const required = [];
  for (const [key, desc] of Object.entries(stage.schema)) {
    required.push(key);
    if (desc.startsWith('one of')) {
      props[key] = { type: 'string', enum: desc.replace(/^one of\s*/, '').split('|'), description: desc };
    } else if (desc.startsWith('array of {')) {
      props[key] = { type: 'array', items: { type: 'object' }, description: desc };
    } else if (desc.startsWith('array of')) {
      props[key] = { type: 'array', items: { type: 'string' }, description: desc };
    } else if (desc.startsWith('number')) {
      props[key] = { type: 'number', description: desc };
    } else {
      props[key] = { type: 'string', description: desc };
    }
  }
  return {
    type: 'object',
    properties: props,
    required,
    additionalProperties: false
  };
}

/* ---------- Output validation ---------- */

function validateOutput(stage, data) {
  const problems = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return ['Output was not a structured record.'];
  }
  for (const [key, desc] of Object.entries(stage.schema)) {
    if (!(key in data)) { problems.push(`Missing field: ${key}`); continue; }
    const v = data[key];
    if (desc.startsWith('array') && !Array.isArray(v)) {
      problems.push(`Field ${key} should be an array, got ${typeof v}.`);
    } else if (desc.startsWith('one of')) {
      const allowed = desc.replace(/^one of\s*/, '').split('|');
      if (!allowed.includes(v)) problems.push(`Field ${key} = "${v}" is not one of ${allowed.join(', ')}.`);
    } else if (desc.startsWith('number') && typeof v !== 'number') {
      problems.push(`Field ${key} should be a number, got ${typeof v}.`);
    } else if (desc.startsWith('string') && typeof v !== 'string') {
      problems.push(`Field ${key} should be a string, got ${typeof v}.`);
    }
  }
  // Stage-specific arithmetic checks — these are the ones that silently poison later stages.
  if (stage.id === 8 && Array.isArray(data.network_split)) {
    const shares = data.network_split.reduce((s, n) => s + (Number(n.share_percent) || 0), 0);
    if (data.network_split.length && Math.abs(shares - 100) > 0.5) {
      problems.push(`network_split shares sum to ${shares}, must sum to 100.`);
    }
    const spend = data.network_split.reduce((s, n) => s + (Number(n.monthly_budget) || 0), 0);
    if (data.budget_total_from_brief && Math.abs(spend - data.budget_total_from_brief) > 1) {
      problems.push(`network_split budgets total ${spend}, brief budget is ${data.budget_total_from_brief}.`);
    }
  }
  if (stage.id === 9 && Array.isArray(data.scoring_rubric)) {
    const w = data.scoring_rubric.reduce((s, r) => s + (Number(r.weight_percent) || 0), 0);
    if (data.scoring_rubric.length && Math.abs(w - 100) > 0.5) {
      problems.push(`scoring_rubric weights sum to ${w}, must sum to 100.`);
    }
  }
  return problems;
}

if (typeof module !== 'undefined') module.exports = { STAGES, buildRecordSchema, validateOutput };
