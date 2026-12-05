/**
 * Tests for the parts of the pipeline that are supposed to be deterministic:
 * if these are wrong, every evidence tag and every total in a report is wrong.
 *
 *   pnpm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeClocks, fmtDays, fmtMinutes, reconcileHeadline } from "../lib/clocks";
import type { StepDraft } from "../lib/types";
import { checkQuote, officialDomains, sourceTypeForUrl } from "../lib/verify";
import { excerpt } from "../lib/web";

const PAGE = `Unverified apps are limited to 100 users. Once the cap is reached, new users see an error.
Verification typically takes 4–6 weeks for apps requesting restricted scopes — plan accordingly.
Your app’s “redirect URI” must match exactly.`;

test("quote gate accepts a verbatim quote", () => {
  assert.equal(checkQuote("Unverified apps are limited to 100 users.", PAGE).status, "exact");
});

test("quote gate ignores typography: curly quotes, dashes, markdown", () => {
  assert.equal(checkQuote(`Your app's "redirect URI" must match exactly.`, PAGE).status, "exact");
  assert.equal(checkQuote("Verification typically takes 4-6 weeks for apps requesting **restricted scopes**", PAGE).status, "exact");
});

test("quote gate accepts two verbatim parts joined by an ellipsis", () => {
  assert.equal(checkQuote("Unverified apps are limited to 100 users ... new users see an error.", PAGE).status, "exact");
});

test("quote gate rejects a paraphrase", () => {
  assert.equal(checkQuote("Apps that are not verified can only have one hundred users in total.", PAGE).status, "not_found");
});

test("quote gate rejects a changed number", () => {
  // The dangerous case: right sentence, wrong figure.
  assert.equal(checkQuote("Verification typically takes 2–3 days for apps requesting restricted scopes", PAGE).status, "not_found");
});

test("quote gate rejects quotes too short to mean anything", () => {
  assert.equal(checkQuote("100 users", PAGE).status, "not_found");
});

test("official is decided by domain, not by what the model says", () => {
  const xero = officialDomains(["xero.com"], ["https://login.xero.com"]);
  assert.equal(sourceTypeForUrl("https://developer.xero.com/documentation/guides/oauth2/limits", "community", xero), "official");
  assert.equal(sourceTypeForUrl("https://docs.stackone.com/connectors/xero", "official", xero), "third_party");
  assert.equal(sourceTypeForUrl("https://github.com/XeroAPI/xero-node/issues/309", "official", xero), "community");
  assert.equal(sourceTypeForUrl("https://developer.xero.com/community-forum-archive/discussion/1", "official", xero), "community");
});

test("a platform's docs are official only when the platform is the provider", () => {
  const github = officialDomains(["github.com"], ["https://github.com/login/oauth"]);
  assert.equal(sourceTypeForUrl("https://docs.github.com/en/apps/oauth-apps", "official", github), "official");
  assert.equal(sourceTypeForUrl("https://github.com/orgs/community/discussions/1", "official", github), "community");
  assert.equal(sourceTypeForUrl("https://docs.github.com/en/apps", "official", officialDomains(["xero.com"], [])), "community");
});

const step = (over: Partial<StepDraft>): StepDraft => ({
  id: "s",
  title: "",
  actor: "you",
  detail: "",
  hands_on_minutes: { min: 0, max: 0 },
  wait_days: { min: 0, max: 0 },
  cost_usd: { min: 0, max: 0, note: "" },
  estimate_basis: "estimated",
  agent_assist: "",
  artifact: { title: "", format: "none", body: "" },
  blockers: [],
  finding_ids: [],
  milestone: "none",
  ...over,
});

test("clocks keep hands-on and waiting apart and stop the first-token clock at its milestone", () => {
  const steps = [
    step({ id: "s1", actor: "agent", hands_on_minutes: { min: 2, max: 5 } }),
    step({ id: "s2", hands_on_minutes: { min: 10, max: 20 }, milestone: "first_token", estimate_basis: "documented" }),
    step({ id: "s3", hands_on_minutes: { min: 60, max: 120 }, cost_usd: { min: 500, max: 1000, note: "assessment" } }),
    step({ id: "s4", actor: "provider", wait_days: { min: 28, max: 42 }, milestone: "production", estimate_basis: "reported" }),
  ];
  const [clock] = computeClocks({ steps, routes: [{ id: "r1", label: "", when: "", step_ids: ["s1", "s2", "s3", "s4", "missing"], is_default: true, outcome: "" }] });
  assert.deepEqual(clock.first_token?.hands_on_min, { min: 12, max: 25 });
  assert.deepEqual(clock.first_token?.wait_days, { min: 0, max: 0 });
  assert.deepEqual(clock.total.hands_on_min, { min: 72, max: 145 });
  assert.deepEqual(clock.total.wait_days, { min: 28, max: 42 });
  assert.deepEqual(clock.total.cost_usd, { min: 500, max: 1000 });
  assert.deepEqual(clock.total.agent_min, { min: 2, max: 5 });
  assert.equal(clock.grounded, 0.5); // 2 of the 4 numbered steps cite a source for their time
});

test("clock arithmetic survives nonsense from a model", () => {
  const [clock] = computeClocks({
    steps: [step({ id: "s1", hands_on_minutes: { min: 30, max: 10 } }), step({ id: "s2", wait_days: { min: -5, max: Number.NaN } })],
    routes: [{ id: "r1", label: "", when: "", step_ids: ["s1", "s2"], is_default: true, outcome: "" }],
  });
  assert.deepEqual(clock.total.hands_on_min, { min: 30, max: 30 });
  assert.deepEqual(clock.total.wait_days, { min: 0, max: 0 });
});

test("durations read the way a person would say them", () => {
  assert.equal(fmtMinutes({ min: 25, max: 55 }), "25–55 min");
  assert.equal(fmtMinutes({ min: 180, max: 540 }), "3–9 hrs");
  assert.equal(fmtDays({ min: 0, max: 0 }), "no wait");
  assert.equal(fmtDays({ min: 42, max: 90 }), "6 weeks – 3 months");
});

test("a page that is one enormous paragraph cannot swallow the prompt budget", () => {
  const giant = "Lorem ipsum dolor sit amet. ".repeat(20_000) + "Review takes 10 business days. " + "Filler text here. ".repeat(5_000);
  const out = excerpt(giant, "review days", 7500);
  assert.ok(out.length < 9000, `excerpt was ${out.length} characters`);
  assert.ok(out.includes("Review takes 10 business days."));
});

test("headline: a stated first-token time that the steps contradict is replaced by the clock", () => {
  const fix = reconcileHeadline("First working token takes 15 minutes for your own account. Review takes 3 to 7 business days.", { min: 20, max: 45 });
  assert.equal(fix?.said, "15 minutes");
  assert.equal(fix?.headline, "First working token takes 20–45 min for your own account. Review takes 3 to 7 business days.");
});

test("headline: a time inside or near the clock is left alone, and review waits are never touched", () => {
  assert.equal(reconcileHeadline("You can get a working OAuth token in 20 minutes, but review takes 5 working days.", { min: 20, max: 30 }), null);
  assert.equal(reconcileHeadline("You can get a working token in under 15 minutes.", { min: 10, max: 20 }), null);
  assert.equal(reconcileHeadline("First working token takes 30 to 60 minutes in Testing mode, but production takes 6 weeks.", { min: 25, max: 55 }), null);
  assert.equal(reconcileHeadline("GitHub requires zero review. Listing takes 2 hours of paperwork.", { min: 7, max: 15 }), null);
});
