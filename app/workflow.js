/* ============================================================
   WORKFLOW ENGINE
   Runs the stages in sequence, each one handing a structured
   record to the next. Two modes: Sample (built-in records, so
   the whole workflow is visible with no setup) and Connected
   (posts each stage to your own service endpoint).
   ============================================================ */

const ENGINE_MODES = {
  sample: {
    label: 'Sample mode',
    needsEndpoint: false,
    needsKey: false,
    note: 'Returns built-in stage records so the whole workflow is visible with no setup.'
  },
  connected: {
    label: 'Connected endpoint',
    needsEndpoint: true,
    needsKey: true,
    note: 'Posts each stage to your own service endpoint, which returns the stage record.'
  }
};

/* Legacy alias so older code paths keep working. */
const PROVIDERS = ENGINE_MODES;

/* ---------- Request assembly ---------- */

function buildRequest(stage, context, feedback) {
  const system = `${stage.instruction}

This is stage ${stage.id} of 10 in a sequential campaign workflow for a performance advertising agency.
You will receive the outputs of every prior stage inside a <pipeline_context> block.

Hard rules:
- Return ONE JSON object matching the schema described below and nothing else.
- No prose outside the JSON. No markdown code fences.
- Where the schema names an array of objects, each entry needs every field listed.
- If you genuinely cannot fill a field from the context given, use an empty string or empty array
  and explain why in the nearest notes/risk/caveat field. Never invent facts.

SCHEMA:
${JSON.stringify(stage.schema, null, 2)}`;

  let user = `<workflow_context>\n${JSON.stringify(context, null, 2)}\n</workflow_context>\n\nProduce the output for: ${stage.name} (${stage.role}).`;

  if (feedback && feedback.length) {
    user += `\n\n<validation_feedback>\nYour previous output was rejected. Fix exactly these problems and return the corrected record:\n- ${feedback.join('\n- ')}\n</validation_feedback>`;
  }
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/* ---------- Response parsing ---------- */

function parseJsonResponse(text) {
  if (!text) throw new Error('The endpoint returned an empty response.');
  let s = String(text).trim();
  // Strip markdown fences if the response included them despite instructions.
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(s);
  } catch (_) { /* fall through to brace extraction */ }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return JSON.parse(s.slice(start, end + 1));
  }
  throw new Error('Response contained no parseable record.');
}

/* ---------- Endpoint transport ---------- */

async function postStage({ baseUrl, apiKey, messages, recordSchema, temperature }) {
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
    },
    body: JSON.stringify({
      messages,
      temperature,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'stage_output', schema: recordSchema, strict: false }
      }
    })
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status} ${res.statusText} — ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content;
}

/* ---------- Sample outputs ---------- */

function sampleOutput(stageId) {
  const D = {
    1: {
      client_name: 'Northwind Fitness Co.',
      industry: 'Consumer fitness / boutique gym',
      product_or_service: '12-week coached strength programme with app-based tracking',
      primary_goal: 'leads',
      target_geography: 'Metro area + 40 mile radius',
      budget_total: 6000,
      budget_currency: 'USD',
      offer_summary: 'Free first coached session plus a 12-week plan, no membership lock-in.',
      existing_assets: ['logo (vector)', '2 testimonial videos', 'landing page (dated)', 'Meta pixel installed'],
      constraints: ['No before/after body imagery per brand policy', 'Cannot discount below published rate card'],
      information_gaps: ['No historical CAC available', 'No Google Ads account exists yet', 'Creative has no vertical video']
    },
    2: {
      audience_segments: [
        { name: 'Returning-to-fitness professionals', summary: '35-50, lapsed 2+ years, motivated by injury avoidance', demographics: 'Household income 90k+, urban', psychographics: 'Time-poor, sceptical of gym culture, want coaching not access', platforms: ['google', 'meta'] },
        { name: 'Plateaued intermediates', summary: 'Already training, no progress in 6 months', demographics: '25-40, mid income', psychographics: 'Outcome-focused, respond to programming detail', platforms: ['meta', 'tiktok'] },
        { name: 'New-year resolvers', summary: 'Seasonal intent spike, low commitment depth', demographics: 'Broad', psychographics: 'Price-sensitive, high churn risk', platforms: ['tiktok', 'meta'] }
      ],
      competitors: [
        { name: 'Regional gym chains', positioning: 'Cheap access, high-volume membership', apparent_angles: ['Low monthly price', '24/7 access'], weaknesses: 'No coaching, no accountability' },
        { name: 'Independent coaches (archetype)', positioning: 'Personal attention, premium', apparent_angles: ['1:1 results', 'Transformation stories'], weaknesses: 'Expensive, no scalable programme' },
        { name: 'App-only training products', positioning: 'Cheap programming at scale', apparent_angles: ['Self-guided plans'], weaknesses: 'No human coaching, poor adherence' }
      ],
      market_gaps: ['Coaching quality at app-product pricing', 'A programme with an exit ramp, not a lock-in', 'Progress measured in strength, not appearance'],
      category_norms: ['Heavy use of before/after imagery (excluded by client brand policy)', 'Free trial as the standard hook', 'Testimonial-led social proof'],
      seasonal_notes: ['January intent peaks; CAC typically rises then too', 'September is a secondary, cheaper spike'],
      confidence: 'medium'
    },
    3: {
      core_offer: 'Free first coached session + a 12-week plan — no membership lock-in.',
      value_proposition: 'Real coaching at app prices, with something to show for it in 12 weeks and no contract.',
      angles: [
        { id: 'A', angle_name: 'Progress blind spot', hypothesis: 'Plateaued trainees respond to being told their current plan is why they are stuck', target_segment: 'Plateaued intermediates', emotional_driver: 'Frustration / wasted effort', hook: 'You are not lazy. Your programme is. Here is the 12-week fix.' },
        { id: 'B', angle_name: 'Risk-free commitment', hypothesis: 'Lapsed professionals will act if the downside is removed', target_segment: 'Returning-to-fitness professionals', emotional_driver: 'Fear of failing again', hook: 'One free coached session. No card. No contract. Just tell us if you want week two.' },
        { id: 'C', angle_name: 'Strength not scales', hypothesis: 'A measurable non-aesthetic promise sidesteps blocked before/after imagery', target_segment: 'Returning-to-fitness professionals', emotional_driver: 'Wanting proof that is not appearance-based', hook: 'We measure your deadlift, not your waist. Twelve weeks, tracked numbers.' },
        { id: 'D', angle_name: 'Coaching vs access', hypothesis: 'Price-sensitive resolvers convert when the competitor is reframed as an empty room', target_segment: 'New-year resolvers', emotional_driver: 'Regret at wasted subscriptions', hook: 'A gym card is a room. A coach is a plan. Same monthly money.' }
      ],
      riskiest_assumption: 'That the free coached session is genuinely attainable at this budget without overwhelming coach capacity.',
      test_priority: ['B', 'A', 'C', 'D']
    },
    4: {
      variants: [
        { angle_id: 'B', headline: 'One free coached session. No card required.', primary_text: 'Most people who restart training quit in week three because nobody is watching. Come in for one coached session. We will build your 12 weeks. If you do not want week two, you walk. No card, no contract.', description: 'Free coached session + 12-week plan', cta: 'Book the free session', platform_fit: ['meta', 'google'] },
        { angle_id: 'B', headline: 'Try one coached session before you spend a dollar.', primary_text: 'No membership. No lock-in. One session with a coach, a plan for the next twelve weeks, and no obligation to continue.', description: 'No card. No contract.', cta: 'Claim your session', platform_fit: ['meta', 'tiktok'] },
        { angle_id: 'A', headline: 'You are not lazy. Your programme is.', primary_text: 'Six months in the gym with nothing to show usually means the plan was never built for you. Twelve weeks of coached, tracked progression fixes that.', description: '12-week coached programme', cta: 'Get the plan', platform_fit: ['meta', 'tiktok'] },
        { angle_id: 'C', headline: 'We measure your deadlift, not your waist.', primary_text: 'Strength is trackable. Twelve weeks, documented numbers, a coach who adjusts as you go.', description: 'Tracked strength progression', cta: 'Start week one free', platform_fit: ['meta', 'google'] }
      ],
      compliance_flags: [
        { text: 'Free coached session + 12-week plan', concern: 'Requires a published qualification condition — Meta health and wellness policies restrict weight-loss framing, and a "free" offer needs the eligibility terms stated on the landing page.' },
        { text: 'You are not lazy. Your programme is.', concern: 'Second-person attribution aimed at a trait; low risk but worth a human read before spend.' }
      ],
      notes: 'No metrics invented. All creative avoids before/after imagery per client brand policy.'
    },
    5: {
      concepts: [
        { angle_id: 'B', concept_name: 'Open door', visual_description: 'A coach mid-instruction beside a client working a barbell, shot at chest height in a real training space, natural window light from the left, sessions visible in the background', composition: 'Two subjects, rule of thirds, coach left of frame', setting: 'Boutique gym floor, morning', lighting: 'Soft directional daylight, no studio flash', text_overlay: '"No card. No contract."', image_spec: 'A strength coach standing beside a client who is mid-lift on a barbell, chest-height camera, boutique gym floor with morning daylight through large windows from the left, other training stations softly out of focus behind them, natural documentary framing, no stylisation. The only text in the image is the words "No card. No contract." in clean white sans-serif, lower left.', aspect_ratios: ['1:1', '4:5', '9:16'] },
        { angle_id: 'A', concept_name: 'The rewritten plan', visual_description: 'Overhead of a printed training plan on a bench, one column heavily annotated in pen by a coach, a second clean printed sheet beside it, gym floor visible at frame edge', composition: 'Flat lay, plan fills two thirds', setting: 'Gym bench, mid-morning', lighting: 'Even overhead ambient light', text_overlay: '', image_spec: 'Overhead flat lay of a printed twelve-week training plan resting on a wooden gym bench, the left column covered in handwritten pen annotations from a coach, a freshly printed clean copy beside it, edge of a gym floor visible at the frame boundary, even ambient lighting, documentary product photography, no text rendered anywhere in the image.', aspect_ratios: ['1:1', '4:5'] },
        { angle_id: 'C', concept_name: 'The numbers board', visual_description: 'A whiteboard tracking twelve weeks of lift numbers with a coach marker mid-entry, client watching from the side', composition: 'Medium shot, board dominant, client soft in right third', setting: 'Training studio', lighting: 'Warm interior light with slight window spill', text_overlay: '12 WEEKS', image_spec: 'A whiteboard filled with twelve weekly columns of handwritten strength numbers, a coach holding a marker mid-entry, a client watching from the right third of frame, warm interior lighting with daylight spill from one side, honest documentary framing. The only text in the image is the words "12 WEEKS" written in the whiteboard header.', aspect_ratios: ['1:1', '9:16'] }
      ],
      asset_list: [
        { type: 'static image', count: 9, purpose: 'Three concepts across three placements' },
        { type: 'vertical video 15s', count: 3, purpose: 'One per angle for TikTok and Meta Reels — needs a video tool or editor' },
        { type: 'carousel', count: 1, purpose: 'Programme walkthrough for Meta feed' }
      ],
      production_notes: 'Client brand policy forbids before/after body imagery. All concepts above avoid it deliberately. Vertical video is out of scope for this workflow and must be produced externally.'
    },
    6: {
      jobs: [
        { job_id: 'J1', concept_name: 'Open door', asset_type: 'static image', spec: 'A strength coach standing beside a client who is mid-lift on a barbell, chest-height camera, boutique gym floor with morning daylight through large windows from the left, other training stations softly out of focus behind them, natural documentary framing. The only text in the image is the words "No card. No contract." in clean white sans-serif, lower left.', aspect_ratio: '1:1', status: 'queued' },
        { job_id: 'J2', concept_name: 'The rewritten plan', asset_type: 'static image', spec: 'Overhead flat lay of a printed twelve-week training plan resting on a wooden gym bench, the left column covered in handwritten pen annotations, a freshly printed clean copy beside it, edge of a gym floor visible at the frame boundary, even ambient lighting, documentary product photography, no text rendered anywhere in the image.', aspect_ratio: '4:5', status: 'queued' },
        { job_id: 'J3', concept_name: 'The numbers board', asset_type: 'static image', spec: 'A whiteboard filled with twelve weekly columns of handwritten strength numbers, a coach holding a marker mid-entry, a client watching from the right third of frame, warm interior lighting with daylight spill from one side, honest documentary framing. The only text in the image is the words "12 WEEKS" written in the whiteboard header.', aspect_ratio: '9:16', status: 'queued' }
      ],
      manual_items: [
        'Vertical video, 15s, three variants (one per angle) — this workflow cannot generate motion. Needs a video tool or a human editor.',
        'Carousel assembly for Meta feed — component stills exist, sequence and mobile preview need a designer.'
      ],
      handoff_note: 'Stills are queued for generation at the aspect ratios each placement needs. Every moving asset is listed as manual: nothing here produces video.'
    },
    7: {
      page_structure: [
        { section: 'Hero', purpose: 'Restate the offer and remove the risk immediately', copy: 'One free coached session and a twelve-week plan. No card. No contract.', cta: 'Book the free session' },
        { section: 'The problem', purpose: 'Name the plateau in the visitor\u2019s own terms', copy: 'Training for six months with nothing changing is almost never a discipline problem. It is a programming problem.', cta: '' },
        { section: 'How it works', purpose: 'Make the twelve weeks concrete', copy: 'Week one: coached assessment and baseline numbers. Weeks two to twelve: programmed progression with a coach adjusting weekly.', cta: '' },
        { section: 'Cost demo', purpose: 'Let the visitor price their own commitment', copy: 'Tell us how often you train and we will show you the monthly figure.', cta: 'See my price' },
        { section: 'Proof', purpose: 'Strength-based evidence within brand policy', copy: 'Client strength progression, documented week by week.', cta: '' },
        { section: 'Booking', purpose: 'Capture the lead', copy: 'Pick a session time. We confirm by text.', cta: 'Book the free session' }
      ],
      headline: 'One free coached session and a twelve-week plan. No card. No contract.',
      form_fields: [
        { field: 'First name', type: 'text', required: true, rationale: 'Personalises the confirmation and the coach handoff' },
        { field: 'Mobile', type: 'tel', required: true, rationale: 'Booking confirmations are sent by text; the highest-completing contact method for this audience' },
        { field: 'Email', type: 'email', required: true, rationale: 'Required for the platform conversion event match quality' },
        { field: 'Preferred session window', type: 'select', required: false, rationale: 'Reduces back-and-forth without blocking submission' }
      ],
      cost_demo: [
        { label: 'Sessions per week', input_type: 'slider 1-5', options_or_default: 2, note: 'Drives the base coached-session cost' },
        { label: 'Programme length', input_type: 'select', options_or_default: '12 weeks / 24 weeks', note: 'Multiplier on the base cost' },
        { label: 'Format', input_type: 'radio', options_or_default: 'Small group / One to one', note: 'One-to-one applies a 1.8x multiplier' },
        { label: 'Displayed figure', input_type: 'calculated output', options_or_default: '—', note: 'Formula: base(per-session rate x sessions x weeks) x format multiplier, shown as a monthly figure' }
      ],
      trust_elements: ['No card required to book', 'No contract, stated as a written policy', 'Coach named on the booking page', 'Cancellation terms visible before booking'],
      tracking_requirements: ['Meta pixel: Lead event on form submit, ViewContent on cost-demo interaction', 'Google Ads conversion tag: booking confirmation page', 'TikTok pixel: CompleteRegistration on submit', 'Server-side event deduplication to stop double counting across pixels']
    },
    8: {
      network_split: [
        { network: 'meta', share_percent: 50, monthly_budget: 3000, rationale: 'Best fit for the test angle and strongest intent-match against the returning-to-fitness audience' },
        { network: 'google', share_percent: 30, monthly_budget: 1800, rationale: 'Captures existing local search demand for coached strength training; new account needs a learning period' },
        { network: 'tiktok', share_percent: 20, monthly_budget: 1200, rationale: 'Cheapest reach for angle D and the seasonal resolver segment; lowest confidence on lead quality' }
      ],
      campaign_structure: [
        { network: 'meta', campaign_name: 'NWF | Leads | Angle Test', objective: 'OUTCOME_LEADS', ad_sets: 4, targeting_summary: 'One ad set per angle, 40 mile radius, 28-50, interests replaced with broad targeting plus lookalike once pixel volume allows', placements: 'Feed, Reels, Stories, Advantage+ placements on' },
        { network: 'google', campaign_name: 'NWF | Search | Coached Strength', objective: 'Search campaign, conversions', ad_sets: 3, targeting_summary: 'Exact and phrase match on coached strength training, personal trainer near me, gym with coaching; negative list for free-gym and cheap-membership queries', placements: 'Google Search only, partner network off during learning' },
        { network: 'google', campaign_name: 'NWF | PMax | Programme', objective: 'Performance Max, lead conversion', ad_sets: 1, targeting_summary: 'Asset group with stills plus headline set; audience signals from the site visitor list', placements: 'All Google inventory' },
        { network: 'tiktok', campaign_name: 'NWF | Conversions | Angle D', objective: 'CONVERSIONS', ad_sets: 2, targeting_summary: 'Broad with creative-led targeting, 25-45, metro area, Spark Ads considered once organic assets exist', placements: 'In-Feed, Spark Ads, TikTok search' }
      ],
      flighting: [
        { phase: 'Learning', dates_or_duration: 'Weeks 1-3', budget_share: 30, purpose: 'Run all angles at equal spend to get a clean read before optimising' },
        { phase: 'Scaling', dates_or_duration: 'Weeks 4-8', budget_share: 45, purpose: 'Consolidate spend into the two strongest angles, widen the winners' },
        { phase: 'Optimisation', dates_or_duration: 'Weeks 9-12', budget_share: 25, purpose: 'Shift budget to the network with the lowest cost per booked session' }
      ],
      daily_caps: [
        { network: 'meta', daily_cap: 100, rationale: 'Four ad sets at 25 per day each gives each angle enough delivery to exit learning' },
        { network: 'google', daily_cap: 60, rationale: 'Search volume in this radius caps out; PMax shares the same ceiling' },
        { network: 'tiktok', daily_cap: 40, rationale: 'Small budget on a high-volume network needs a hard cap to avoid burning the flight early' }
      ],
      measurement_plan: ['Booked session as the primary conversion, not form submit', 'Track cost per booked session per angle per network', 'Server-side events to reconcile pixel and platform reporting', 'Weekly spend reconciliation against the prepaid client balance'],
      pacing_risks: ['Free-offer traffic can saturate coach capacity well before budget is spent', 'Google Search volume may be too thin for the 60/day cap to deliver', 'TikTok lead quality may force a mid-flight reallocation']
    },
    9: {
      forecasts: [
        { network: 'meta', metric: 'cost per booked session', low: 18, mid: 32, high: 55, basis: 'Industry-typical range for local service lead gen, adjusted down for a free first session and up for a thin pixel history. Widened deliberately.' },
        { network: 'google', metric: 'cost per booked session', low: 22, mid: 40, high: 70, basis: 'Search intent is stronger but volume in a 40 mile radius is thin; range is wide because the account has no history.' },
        { network: 'tiktok', metric: 'cost per booked session', low: 14, mid: 30, high: 65, basis: 'Lowest expected cost per click, highest expected variance in lead quality. Treat the high end as the planning number.' }
      ],
      scoring_rubric: [
        { dimension: 'Cost per booked session', weight_percent: 40, what_good_looks_like: 'At or below the mid forecast for its network over a 7 day rolling window' },
        { dimension: 'Show-up rate on booked sessions', weight_percent: 25, what_good_looks_like: 'Above 60 percent of bookings attended' },
        { dimension: 'Creative engagement quality', weight_percent: 15, what_good_looks_like: 'Three-second hold rate and outbound click rate above the network median, not raw impressions' },
        { dimension: 'Progression to paid membership', weight_percent: 20, what_good_looks_like: 'At least 25 percent of attended sessions converting to a paid programme within 30 days' }
      ],
      ab_plan: [
        { test_name: 'Angle test', variable: 'Core hypothesis (angles A-D)', variants: 4, primary_metric: 'Cost per booked session', minimum_run: 'Equal spend across four ad sets until each has 30 booked sessions or 21 days, whichever comes first', decision_rule: 'Advance any angle within 25 percent of the best cost per booked session; retire the rest' },
        { test_name: 'Hook test', variable: 'Opening line within the winning angle', variants: 3, primary_metric: 'Three-second hold rate', minimum_run: '14 days at equal spend', decision_rule: 'Keep the hook whose hold rate beats the others by more than 15 percent relative' },
        { test_name: 'Destination test', variable: 'Cost demo on the page vs off', variants: 2, primary_metric: 'Booking rate per session on the page', minimum_run: 'Until each arm has 400 sessions', decision_rule: 'Ship the variant with the higher booking rate once the difference clears 10 percent relative' }
      ],
      kill_criteria: ['Any ad set above 1.5x its network mid forecast after 21 days and 30 booked sessions', 'Any network above the high forecast for two consecutive weeks with no improving trend', 'Creative with a policy rejection that cannot be cleanly resubmitted'],
      confidence: 'low',
      caveats: ['These are planning ranges, not predictions. Nothing here is observed data from this client.', 'The cost per booked session figures are industry-typical estimates for local service lead generation, not benchmarks published by the networks.', 'The Google forecast is the least reliable of the three: the 40 mile radius search volume is unverified and the measurement plan assumes pixel history the client does not yet have.']
    },
    10: {
      executive_summary: 'Northwind Fitness Co. will run a twelve-week paid campaign across Meta, Google and TikTok on a 6,000 dollar monthly budget, weighted 50/30/20. The offer is a free coached session plus a twelve-week plan with no card and no contract. Four angles go to market in the first three weeks at equal spend; from week four budget consolidates into the strongest two. The number that matters is cost per booked session, forecast in a range of roughly 18 to 70 dollars depending on the network. Two things must be resolved before spend starts: there is no Google Ads account yet, and coach capacity may not absorb free-offer demand.',
      deliverable_index: [
        { item: 'Client profile', stage_source: 'Stage 1', status: 'complete' },
        { item: 'Market and audience research', stage_source: 'Stage 2', status: 'complete' },
        { item: 'Offer and angle set (four angles)', stage_source: 'Stage 3', status: 'complete' },
        { item: 'Ad copy variants with compliance flags', stage_source: 'Stage 4', status: 'complete — flags need review' },
        { item: 'Creative concepts and production list', stage_source: 'Stage 5', status: 'complete' },
        { item: 'Static asset jobs', stage_source: 'Stage 6', status: 'queued' },
        { item: 'Vertical video, three variants', stage_source: 'Stage 6', status: 'not produced — external tool needed' },
        { item: 'Landing page and cost demo spec', stage_source: 'Stage 7', status: 'complete — build pending' },
        { item: 'Media plan across three networks', stage_source: 'Stage 8', status: 'complete' },
        { item: 'Forecast, scorecard and test plan', stage_source: 'Stage 9', status: 'complete — planning ranges only' },
        { item: 'Client-facing campaign package', stage_source: 'Stage 10', status: 'complete' }
      ],
      client_next_steps: [
        { action: 'Confirm whether coach capacity supports the free-session offer at projected volume', owner: 'Client', due: 'Before first spend' },
        { action: 'Sign the prepaid budget agreement and fund the wallet', owner: 'Client', due: 'Before first spend' },
        { action: 'Grant agency access to the existing Meta ad account and pixel', owner: 'Client', due: 'Week 1' },
        { action: 'Approve or amend the flagged ad copy claims', owner: 'Client', due: 'Week 1' }
      ],
      agency_next_steps: [
        { action: 'Create and verify the Google Ads client account under the agency MCC', owner: 'Agency', due: 'Week 1 — blocks Google spend entirely' },
        { action: 'Complete Meta Business Verification and Marketing API app review', owner: 'Agency', due: 'Critical path' },
        { action: 'Generate the queued static assets and place video production externally', owner: 'Agency', due: 'Week 1' },
        { action: 'Build and instrument the landing page with the cost demo', owner: 'Agency', due: 'Week 2' }
      ],
      risks_and_open_questions: [
        'No historical cost per acquisition from the client — all forecasts are planning ranges, not predictions.',
        'No Google Ads account exists; nothing can spend on Google until it is created and linked.',
        'No vertical video assets, and this workflow cannot produce motion of any kind.',
        'Brand policy forbids before/after imagery, which removes the category\u2019s most common creative format.',
        'Free-offer demand may exceed coach capacity before budget is spent.'
      ],
      approval_required: [
        'All ad copy — the free-offer terms must be substantiated on the landing page before any network will approve the ads.',
        'The full 6,000 dollar monthly spend commitment.',
        'Any claim about strength progression until client data is supplied to support it.',
        'Every asset flagged in stage 4 before it is uploaded to any ad account.'
      ]
    }
  };
  return D[stageId] || { note: 'Sample record not defined for this stage.' };
}

/* ---------- Single entry point the workflow calls ---------- */

async function runStage({ config, stage, context, feedback }) {
  const messages = buildRequest(stage, context, feedback);
  const recordSchema = buildRecordSchema(stage);

  if (config.mode === 'sample') {
    await new Promise(r => setTimeout(r, 380));
    return sampleOutput(stage.id);
  }

  const baseUrl = (config.endpoint || '').replace(/\/+$/, '');
  if (!baseUrl) throw new Error('No service endpoint configured.');
  const raw = await postStage({
    baseUrl, apiKey: config.apiKey, messages, recordSchema, temperature: 0.4
  });
  return parseJsonResponse(raw);
}
