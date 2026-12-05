# OAuth Scout

**An afternoon, or a quarter?** Before you promise an integration, send a scout.

A developer gives an app name. An agent walks that provider's OAuth app setup and approval path, tests what it can without an account, and returns a field report: how much of *your* time it takes, how long you *wait*, what an agent can do for you, where you take over, and a receipt for every claim.

Take-home for the Composio APM (Integrations) role. Not a Composio product.

**Live:** https://oauth-scout.vercel.app · **Audit of its own claims:** https://oauth-scout.vercel.app/audit

![Twelve providers on one time axis: hatched bars are time spent waiting on someone else](docs/library.png)

## The problem, as I read it

Composio's toolkit pages already tell a developer which buttons to click. What they cannot tell them is what decides the project plan:

- Is this forty minutes, or forty minutes plus eight weeks of waiting on a review team?
- Which of my choices (scopes, audience, listing) puts me on the slow path?
- What can I hand to an agent, and where exactly do I have to show up?
- How much of this guide is checked, and how much is a model sounding confident?

A generated setup guide that is confidently wrong is worse than no guide, because the cost lands weeks later. So the product is built around the last question as much as the first three.

## What you get

| | |
| --- | --- |
| **Library** (`/`) | Every report on one time axis, sorted by how long you wait before any customer can connect. Seeded with twelve apps chosen for different gates: open self-serve, scope review, listing review, partner gate, per-customer apps. |
| **Live run** (`/scout?q=…`) | Type any app. Watch three investigators search, read, probe, and have their quotes accepted or rejected in real time. The report replaces the run when it lands, and the URL becomes the share link. One to two minutes on a free model tier. |
| **Report** (`/g/<slug>`) | Verdict, two clocks per route, the handoff line, steps with ready-to-paste material, receipts, live probe results, open questions, corrections, and a “stuck?” box for error messages and reviewer emails. |
| **Audit** (`/audit`) | What the checks caught across all reports, and an independent spot check of a sample against primary sources. |
| **For agents** | `/g/<slug>/guide.md`, `/g/<slug>/guide.md?for=agent` (wrapped in working instructions), `/g/<slug>/guide.json`, `/llms.txt`. |

| Live run | Report |
| --- | --- |
| ![A live investigation with three investigator lanes](docs/live.png) | ![A report: the two clocks and the evidence in a rail, the path and steps beside it](docs/report.png) |

![One step with its receipts open: each claim, the quoted sentence, the source, and what the code check found](docs/receipts.png)

## Run it

Needs Node 20+ and pnpm. Both keys below are free and need no card.

```bash
pnpm install
cp .env.example .env.local
# GEMINI_API_KEY  from https://aistudio.google.com/apikey   (required for live runs)
# TAVILY_API_KEY  from https://app.tavily.com                (optional, strongly recommended)

pnpm dev                              # http://localhost:3000
pnpm scout "Calendly"                 # the same pipeline, in the terminal
pnpm scout "Calendly" --library       # save the result into data/library (ships with the repo)
node scripts/ingest-directory.mjs     # refresh Composio's managed / bring-your-own directory
pnpm typecheck && pnpm lint
```

Without any key the app still serves the library, the audit page and the exports. Any OpenAI-compatible endpoint works instead of Gemini: set `LLM_API_KEY` and `LLM_BASE_URL` (see `.env.example`).

**Deploy:** import the repo into Vercel and set the same environment variables, then add a public Blob store (`vercel blob create-store <name> --access public`), which sets `BLOB_READ_WRITE_TOKEN`. Without a Blob store a finished report is still streamed to the browser that asked for it, but a reload can reach an instance that never saw it. The live demo has one.

## Key decisions

**1. Two clocks, not a difficulty badge.** “Medium” hides the only thing that matters for planning. Each step carries hands-on minutes and waiting days separately, and each route marks two milestones: first working token, and any customer can connect. A model estimates each step; `lib/clocks.ts` adds them up. No model ever states a total.

**2. Code assigns the evidence tag, not the model.** Every claim is a finding. A finding that cites a source must include a verbatim quote, and `lib/verify.ts` looks for that quote in the page we fetched (exact match after normalising, or at least 80% of its four-word shingles).

| Tag | Earned by |
| --- | --- |
| Tested | Our own HTTP request produced it. No model wrote the sentence. |
| Documented | Quote found on a page on the provider's own domain (or Composio's docs for that toolkit). |
| Reported | Quote found on a community or third-party page. |
| Unverified | A source was named, but the page could not be opened or no usable quote was given. |
| Inferred | The agent's reasoning, no source. |

A quote that is not on the page is rejected, shown in the run, and handed back once with the page text; a second miss drops the claim. Whether a page is “official” is decided from its domain, not from what the model says. This rule exists because the first runs showed the model calling a vendor's blog official.

**3. A second check, held to the same rule.** The claims that drive time, cost and limits get an independent search. A “confirmed” or “disputed” verdict only counts if it comes with a quote that code finds on a *different* page; otherwise it is downgraded to “unconfirmed”. The check runs before the write-up, so the editor never builds on a claim its own checker disputed. This rule also came from watching it fail: an early checker “confirmed” claims by quoting the claim back.

**4. The scout attempts the setup, as far as that is possible without an account.** `lib/probes.ts` fetches the provider's OAuth and OIDC metadata, sends deliberately invalid requests to the authorize and token endpoints to see that they are alive, and, where the provider advertises dynamic client registration (RFC 7591), tries to register a client. It also looks for a hosted MCP server at `mcp.<provider domain>`, since that is where self-serve registration has started to appear. Results are recorded by code. This is what decides the “how far an agent gets alone” meter, and it has caught a registration endpoint that the provider's own metadata advertises but that returns 404.

**5. A bounded workflow, not a free-roaming agent.** About eleven model calls per report: plan → (probes, searches, seed pages in parallel) → triage → three investigators (setup, approval, field) → one follow-up round → second check → write → assemble. The model still makes the judgement calls: what to search, which pages matter, what to chase, what the findings add up to. Bounding it is what lets a report finish while someone is watching, fit a free quota, and fail in predictable places.

**6. Any model, free by default.** Every model call is “text in, schema-validated JSON out” over a plain OpenAI-compatible endpoint (`lib/llm.ts`): no SDK, no tool-calling protocol. A fast worker model does the many small calls. The two calls where judgement shows (the second-check verdict and the write-up) go to a list of stronger models, best first, each on a short timeout; one that is slow or out of quota is skipped, and the worker takes over if none answers. The report records which model actually wrote it. Because tags are assigned by code, trust in a report does not depend on which model produced it.

**7. Routes.** “How hard is Google?” has no single answer; it depends on scopes and audience. Reports hold one to four routes over a shared list of steps. The route shown first is always one on which any customer can connect: if the editor picks an internal or capped route while a production route exists, code switches to the shortest production route.

**8. The handoff line.** Each step names its actor: you, an agent, the provider, or each customer's admin. Where a person has to click, the agent still prepares what they paste (form values, a scope justification, the email to the review team). “Hand to your agent” copies the report wrapped in instructions that tell a coding agent which steps to do, where to stop, and which claims to verify first.

**9. Grounded in Composio's directory.** `data/composio-directory.json` is parsed from Composio's public managed-auth page (139 toolkits with a managed OAuth app, 548 bring-your-own). Each report opens with which side the app is on, because that changes the question from “how do I ship” to “when should I start my own app”.

**10. Library and live are one code path.** There is no hand-written guide in this repo. `data/library/*.json` was produced by `pnpm scout "<app>" --library`, flaws included.

## What was tested, what sources support, what is uncertain

**Tested**
- The unauthenticated probes run against live provider endpoints on every investigation; each report lists the requests and responses.
- Dynamic client registration was attempted for real where advertised. The probe registers a public client named `OAuth Scout probe (unused, safe to delete)`, never stores what comes back, and can be switched off with `SCOUT_DCR_ATTEMPT=0`.
- The quote gate, the source classifier and the clock arithmetic are deterministic and were exercised with accepting and rejecting cases.
- The live flow was driven through a real browser from the home page to a finished report, locally and on the deployed site. On the deployment an app outside the library (Airtable) took 84 seconds, and the report was still there after a reload and for a second visitor.
- The pages were measured at a 390px viewport for horizontal overflow after a long URL in a report widened the page; none remains on the home page, the audit page or five reports.

**Supported by sources**
- Everything tagged Documented or Reported, with the quote and link in each report's evidence ledger.
- **Spot check.** Twelve claims that reports plan around (review times, fees, token lifetimes; chosen by `scripts/pick-spot-checks.mjs`) were re-read against the provider's own pages by a separate Claude session that is not part of the pipeline and was told not to trust the pipeline. Ten hold. One is only partly right: a report says Zoom reviews “usually take 5–7 business days”, which comes from a third-party blog; Zoom's own figure is a first *response* within 5 business days, and it publishes no total. One could not be verified: “allow four to eight weeks” for a Xero App Store listing appears on no Xero page. Both had been tagged Reported rather than Documented, so the tags pointed the right way, but the reports' waiting ranges still lean on them. Full notes are in `data/audit/spot-checks.json` and on `/audit`.

**Uncertain or not done**
- No provider approval was completed or attempted, and no console was logged into. Approval timelines are the provider's stated numbers or developers' reports.
- Hands-on minutes are the editor model's estimates unless a step says otherwise.
- No person has yet followed a report with a real developer account. `data/audit/field-tests.json` is where that record goes; the audit page shows the section once it has entries.
- Live reports on the deployment are stored in a public Blob store, with no expiry and no moderation. That was run once end to end, not under load.

## What checking taught me, and what changed

Each of these was found by running the pipeline on real providers and reading the output against the sources.

| Found | Changed |
| --- | --- |
| The model tagged a vendor's blog about Xero as an official source. | “Official” is now decided from the page's domain, never from the model's label. |
| The second checker “confirmed” claims by quoting the claim itself back. | A verdict only counts with a quote that code finds on a different page; otherwise it becomes “unconfirmed”. |
| One provider's metadata advertises a client-registration endpoint that returns 404. | Registration is attempted, not read off the metadata; the mismatch is logged as a correction. |
| A probe sentence said an endpoint “did not answer normally” when GitHub answers 404 for any unknown client. | The sentence now states what was observed and that a 404 alone cannot tell a wrong URL from an unknown client. |
| GitHub's own docs were demoted to “community” because anyone can publish on github.com. | A platform's documentation hosts count as official when the platform is the provider being investigated. |
| The fast model, when it had to write a report, chose the quick internal route as the usual one. | Code enforces that the usual route reaches production. |
| A docs page delivered as one giant paragraph put 258k tokens into a single run. | Page excerpts split oversized blocks and have a hard cap. |
| The strongest free model allows about twenty calls a day and sometimes takes two minutes. | A list of editor models with short timeouts and fallback, so runs keep finishing. |
| On the first deployment a finished live report was gone after a reload: the instance that answered the reload had never seen it. | The deployment now stores live reports in Vercel Blob, and the README says what happens without it. Turning that on broke the build once (the storage client reads the clock during prerender), which is fixed in `lib/store.ts`. |
| One report's headline said a first token takes 15 minutes while its own steps added up to 20–45. | Code now compares the headline's first-token time with the computed clock, rewrites it when they cannot both be true, and logs the change as a correction. |

## Limitations

- **A verified quote proves the page says it.** It does not prove the page is current or that the sentence applies to your scopes, plan or region. Reports are dated; re-run them.
- **“Official” is by domain.** The planner model lists the provider's domains. A wrong list would promote a third-party page (or demote a real one, as with a provider that documents on a parent company's domain).
- **Search decides coverage.** Without `TAVILY_API_KEY`, search only reaches Hacker News and Stack Overflow and official pages come from URLs the planner proposes. Pages that need JavaScript are read through a public reader proxy (`r.jina.ai`), which is a third-party dependency.
- **Free-tier models are slow and rate-limited at unpredictable times.** The fallback keeps runs finishing; quality drops a little when the editor model is unavailable. Google may use free-tier prompts to improve its products; only the app name and public page text are sent.
- **The public endpoint has per-instance guards only** (two concurrent runs, a daily cap, a seven-day freshness cache). It is a demo, not a rate-limited service.
- **Twelve apps, not a hundred.** Filling the library is a loop over `pnpm scout --library`; what stopped me was the free quota and the time box, not the design.
- **Fetched pages are untrusted input.** They are passed to the model as data with an instruction to ignore embedded instructions, outputs are schema-validated, and server-side fetches refuse private addresses. That reduces the risk of a hostile page steering a report; it does not remove it.

## With more time

1. Field tests: follow five reports with real accounts and calibrate the minute estimates against them.
2. Re-run the library on a schedule and diff the findings, so a provider changing its review policy becomes an alert instead of a surprise.
3. A browser agent that walks the console in the developer's own session, turning “drafts” steps into “config as code”.
4. Expose the reports as an MCP server so an agent can ask “what gates stand between me and Xero?” mid-task.

## Design

The interface follows [`DESIGN.md`](DESIGN.md), a system I call Ledger: ink on near-white, hairline rules, one accent, no cards. Two rules carry meaning. Evidence tiers are told apart by the shape of their mark, so they survive greyscale. Hatching always means waiting on someone else and is used for nothing else.

## Layout

```
app/                    pages and API routes (Next.js 16, App Router)
  api/generate          POST → server-sent events: the investigation, then the report
  api/unstick           POST → what an error message or reviewer email means, grounded in a report
  g/[slug]              the report, plus guide.md and guide.json
  scout                 the live run
  audit                 what the checks caught
components/             report view, live run, library table
DESIGN.md               the design system ("Ledger") the interface follows
lib/
  agent/run.ts          the pipeline
  agent/prompts.ts      prompts and output schemas
  probes.ts             unauthenticated OAuth probes
  verify.ts             quote check and source classification
  clocks.ts             time arithmetic and formatting
  llm.ts                one function: text in, validated JSON out
  search.ts  web.ts     search backends; page fetching with an SSRF guard
  composio.ts           managed / bring-your-own lookup
  store.ts              library (repo) and live reports (disk or Vercel Blob)
data/
  library/              reports that ship with the repo
  audit/                spot checks and field tests
  composio-directory.json
scripts/                scout CLI, directory ingest
```
