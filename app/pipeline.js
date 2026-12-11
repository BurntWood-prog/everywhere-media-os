/* ============================================================
   CAMPAIGN WORKFLOW — RUNNER
   Runs the ten stages in sequence. Every stage's output is
   validated before it is allowed to feed the next stage.
   ============================================================ */

const RETRY_LIMIT = 2;

class Workflow {
  constructor(config, hooks = {}) {
    this.config = config;
    this.hooks = hooks;
    this.state = { stages: {}, order: STAGES.map(s => s.id), runAt: null, aborted: false };
  }

  contextFor(stageId) {
    const ctx = { stage: stageId, prior_stages: {} };
    for (const st of STAGES) {
      if (st.id < stageId && this.state.stages[st.id] && this.state.stages[st.id].output) {
        ctx.prior_stages[`stage_${st.id}_${st.role}`] = this.state.stages[st.id].output;
      }
    }
    return ctx;
  }

  async runStage(stage, extraContext = {}) {
    const record = { status: 'running', output: null, errors: [], attempts: 0, startedAt: Date.now() };
    this.state.stages[stage.id] = record;
    this.hooks.onStageStart?.(stage, record);

    const context = { ...this.contextFor(stage.id), ...extraContext };
    let feedback = [];

    for (let attempt = 1; attempt <= RETRY_LIMIT + 1; attempt++) {
      record.attempts = attempt;
      this.hooks.onAttemptStart?.(stage, attempt, feedback);

      let output;
      try {
        output = await runStage({
          config: this.config, stage, context, feedback
        });
      } catch (err) {
        record.errors = [`Call failed: ${err.message}`];
        this.hooks.onStageError?.(stage, record.errors);
        if (attempt > RETRY_LIMIT) { record.status = 'failed'; return record; }
        feedback = ['The previous attempt returned an error rather than JSON.'];
        continue;
      }

      const problems = validateOutput(stage, output);
      if (problems.length === 0) {
        record.output = output;
        record.status = 'complete';
        record.errors = [];
        record.finishedAt = Date.now();
        this.hooks.onStageComplete?.(stage, record);
        return record;
      }

      record.errors = problems;
      this.hooks.onStageInvalid?.(stage, problems, attempt);
      feedback = problems;

      if (attempt > RETRY_LIMIT) {
        // Out of retries: keep the output but mark it. Downstream stages still run,
        // and the defect is carried to the final report rather than silently dropped.
        record.output = output;
        record.status = 'complete_with_warnings';
        record.finishedAt = Date.now();
        this.hooks.onStageComplete?.(stage, record);
        return record;
      }
    }
    return record;
  }

  async run(rawBrief) {
    this.state.runAt = new Date().toISOString();
    this.hooks.onRunStart?.(this.state);

    // Stage 1 is seeded with the raw upload plus the stage-1 schema reminder.
    await this.runStage(STAGES[0], { raw_client_brief: rawBrief });

    for (let i = 1; i < STAGES.length; i++) {
      if (this.state.aborted) break;
      const stage = STAGES[i];
      const extra = {};
      if (stage.id === 8) {
        const s1 = this.state.stages[1]?.output;
        if (s1) extra.budget_total_from_brief = s1.budget_total;
      }
      await this.runStage(stage, extra);
    }

    this.hooks.onRunComplete?.(this.state);
    return this.state;
  }

  /* Ordered list of defects raised anywhere in the run, for the final report. */
  defectSummary() {
    const out = [];
    for (const id of this.state.order) {
      const s = this.state.stages[id];
      if (!s) continue;
      const st = STAGES.find(s => s.id === id);
      if (s.status === 'failed') out.push({ stage: id, stage_name: st.name, kind: 'stage_failed', detail: s.errors.join('; ') });
      else if (s.status === 'complete_with_warnings') out.push({ stage: id, stage_name: st.name, kind: 'schema_warnings', detail: s.errors.join('; ') });
      else if (s.attempts > 1) out.push({ stage: id, stage_name: st.name, kind: 'corrected_on_retry', detail: `Passed on attempt ${s.attempts}` });
    }
    return out;
  }
}
