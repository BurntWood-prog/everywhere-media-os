# Everywhere Media — Campaign Workflow

A campaign workflow tool for a paid advertising agency, plus the agency's public website.

## What this is

A ten-stage campaign workflow. Stage one takes a raw client brief; each stage hands a structured
record to the next; the final stage packages the campaign into a client-facing deliverable.

The workflow sequence:

| Stage | Job | Produces |
|---|---|---|
| 1 | Intake | Structured client profile |
| 2 | Research | Audience, competitor and positioning landscape |
| 3 | Strategy | Core offer and the angles to test |
| 4 | Copywriting | Headlines, body copy and calls to action per angle |
| 5 | Creative direction | Creative concepts and image specifications |
| 6 | Production coordination | Asset job list |
| 7 | Conversion design | Landing page structure and cost-demo specification |
| 8 | Media planning | Network split, campaign structure and flighting |
| 9 | Performance analysis | Forecasts, scoring rubric and test plan |
| 10 | Account management | Client-facing campaign package |

Alongside the workflow:

- **Per-client prepaid wallets.** Each client's funds are held in a separate balance. A drawdown names
  one client and is refused if it would exceed that client's balance. There is an explicit transfer
  action for moving money between clients, recorded as two attributed ledger entries.
- **Weekly performance review.** Reads weekly results and returns a ramp / hold / kill verdict per ad,
  with the rule that triggered it.
- **Client-facing weekly report.** Converts the internal review into a one-page report written in
  client language, with internal verdict labels translated.

## Running it

Open `index.html` in a browser. No build step, no install, no server.

The workflow runs in **sample mode** by default, using built-in stage records, so the whole
sequence is visible with no setup. **Connected mode** posts each stage to a service endpoint you
configure in the Setup screen.

## Current state — read this before relying on it

**Working.** The workflow runs end to end in sample mode. Every stage record is validated against
its schema before it is passed on, with retry on a failed handoff. The wallet ledger enforces its
guards. The weekly review and client report produce their outputs.

**Not connected.** The three advertising networks — Meta, Google and TikTok — are not wired up.
No campaign can be created on any of them from this tool. Doing so requires approved developer
access on each platform, which is a review process with each provider, and credentials that must
be held server-side.

**No backend.** There is no server component here. Connected mode posts to a service endpoint
that you supply; that endpoint does not exist in this repository.

**Sample data.** The three weeks of results used by the weekly review and the client report are
built-in sample records included to demonstrate the report shape. They are not real figures.

**The website needs completing before publication.** The contact addresses in `site/` are
placeholders. The Terms of Service refer to "the jurisdiction in which Everywhere Media is
established" without naming it. Both must be resolved before the site is published or submitted
for any platform review.
