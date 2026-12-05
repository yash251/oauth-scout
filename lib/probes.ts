import { assertPublicUrl } from "./web";
import type { Probe } from "./types";

/**
 * Probes: the part of the setup an agent can actually attempt with no
 * account and no credentials. Everything here is plain HTTP run by our
 * code, and the wording of every result is produced by code too. A model
 * never writes a "tested" claim.
 *
 * 1. Discovery   - fetch the provider's OAuth/OIDC metadata document.
 * 2. Registration - if the metadata advertises a client-registration
 *    endpoint (RFC 7591), try to register a client. This is the one place
 *    where an agent can finish "create an OAuth app" entirely on its own,
 *    and metadata alone does not tell you whether the door is really open.
 * 3. Endpoint liveness - confirm the authorize/token URLs answer, so a
 *    guide never sends a developer to an endpoint that has moved.
 */

const UA = "OAuthScout-probe/0.1 (public metadata check; no credentials)";
export const PROBE_CLIENT_NAME = "OAuth Scout probe (unused, safe to delete)";

interface HttpResult {
  status: number | null;
  ctype: string;
  body: string;
  location: string | null;
  error: string | null;
}

async function http(url: string, init: RequestInit = {}, ms = 8000): Promise<HttpResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctl.signal,
      redirect: "manual",
      headers: { "user-agent": UA, accept: "application/json, */*;q=0.5", ...(init.headers ?? {}) },
    });
    const body = (await res.text()).slice(0, 60_000);
    return {
      status: res.status,
      ctype: res.headers.get("content-type") ?? "",
      body,
      location: res.headers.get("location"),
      error: null,
    };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "AbortError" ? "timed out" : e.message) : String(e);
    return { status: null, ctype: "", body: "", location: null, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(body: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(body);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function candidates(input: string): string[] {
  const u = new URL(/^https?:\/\//.test(input) ? input : `https://${input}`);
  if (u.pathname.includes("/.well-known/")) return [u.toString()];
  const origin = u.origin;
  const path = u.pathname.replace(/\/+$/, "");
  const list = [`${origin}/.well-known/oauth-authorization-server`, `${origin}/.well-known/openid-configuration`];
  if (path && path !== "/") {
    list.unshift(
      `${origin}${path}/.well-known/openid-configuration`,
      `${origin}${path}/.well-known/oauth-authorization-server`,
      `${origin}/.well-known/oauth-authorization-server${path}`,
    );
  }
  return list;
}

export interface ProbeRun {
  probes: Probe[];
  /** one plain sentence per established fact, written by code */
  statements: { probe_id: string; text: string; kind: "endpoint" | "automation" | "gotcha" }[];
}

const registrationTried = new Map<string, Probe>();

export async function probeOAuthServer(input: string, nextId: () => string, allowRegistration = true): Promise<ProbeRun> {
  const run: ProbeRun = { probes: [], statements: [] };
  let urls: string[];
  try {
    urls = candidates(input.trim());
    await assertPublicUrl(urls[0]);
  } catch (e) {
    const id = nextId();
    run.probes.push({
      id,
      kind: "discovery",
      target: input,
      method: "GET",
      at: new Date().toISOString(),
      status: null,
      ok: false,
      summary: `Could not probe: ${e instanceof Error ? e.message : "bad input"}`,
      facts: {},
      raw: "",
    });
    return run;
  }

  // 1. Discovery
  // A provider can publish both an OAuth and an OIDC document, and they do not always agree
  // (one may advertise a registration endpoint the other omits). Read every one that exists and
  // merge, first document winning, so a capability advertised anywhere gets tested.
  let meta: Record<string, unknown> | null = null;
  let metaUrl = "";
  const tried: string[] = [];
  const docs = await Promise.all(urls.map(async (url) => ({ url, r: await http(url) })));
  for (const { url, r } of docs) {
    tried.push(`${r.status ?? r.error} ${url}`);
    const json = r.status === 200 ? parseJson(r.body) : null;
    if (json && typeof json.authorization_endpoint === "string") {
      if (!meta) {
        meta = json;
        metaUrl = url;
      } else {
        for (const [k, v] of Object.entries(json)) if (!(k in meta)) meta[k] = v;
      }
    }
  }

  const discId = nextId();
  if (!meta) {
    run.probes.push({
      id: discId,
      kind: "discovery",
      target: urls[0],
      method: "GET",
      at: new Date().toISOString(),
      status: null,
      ok: false,
      summary: "No OAuth/OIDC discovery document at the standard well-known paths.",
      facts: {},
      raw: tried.join("\n"),
    });
    run.statements.push({
      probe_id: discId,
      kind: "endpoint",
      text: `${new URL(urls[0]).host} publishes no OAuth discovery document at the standard well-known paths, so endpoints and capabilities have to come from its docs.`,
    });
    return run;
  }

  const host = new URL(metaUrl).host;
  const authz = String(meta.authorization_endpoint);
  const token = typeof meta.token_endpoint === "string" ? meta.token_endpoint : "";
  const reg = typeof meta.registration_endpoint === "string" ? meta.registration_endpoint : "";
  const pkce = strList(meta.code_challenge_methods_supported);
  const grants = strList(meta.grant_types_supported);
  const authMethods = strList(meta.token_endpoint_auth_methods_supported);
  const scopes = strList(meta.scopes_supported);
  const device = typeof meta.device_authorization_endpoint === "string";
  const cimd = meta.client_id_metadata_document_supported === true;

  const facts: Record<string, string> = {
    authorization_endpoint: authz,
    token_endpoint: token || "(not listed)",
    pkce: pkce.length ? pkce.join(", ") : "not advertised",
    grant_types: grants.length ? grants.join(", ") : "not listed",
    token_auth_methods: authMethods.length ? authMethods.join(", ") : "not listed",
    registration_endpoint: reg || "none",
    scopes_listed: scopes.length ? `${scopes.length} (${scopes.slice(0, 8).join(", ")}${scopes.length > 8 ? ", …" : ""})` : "none",
  };
  if (device) facts.device_flow = "advertised";
  if (cimd) facts.client_id_metadata_document = "supported";

  run.probes.push({
    id: discId,
    kind: "discovery",
    target: metaUrl,
    method: "GET",
    at: new Date().toISOString(),
    status: 200,
    ok: true,
    summary: `Discovery document found for ${host}.`,
    facts,
    raw: JSON.stringify(meta, null, 1).slice(0, 2400),
  });

  run.statements.push({
    probe_id: discId,
    kind: "endpoint",
    text: `${host} serves a live OAuth discovery document. Authorization endpoint: ${authz}. Token endpoint: ${token || "not listed"}.`,
  });
  if (pkce.includes("S256")) {
    run.statements.push({ probe_id: discId, kind: "endpoint", text: `${host} advertises PKCE with S256.` });
  }
  if (grants.length) {
    const refresh = grants.includes("refresh_token");
    run.statements.push({
      probe_id: discId,
      kind: "endpoint",
      text: `${host} advertises these grant types: ${grants.join(", ")}.${refresh ? "" : " refresh_token is not among them, so long-lived access may need another mechanism."}`,
    });
  }
  if (authMethods.includes("none")) {
    run.statements.push({
      probe_id: discId,
      kind: "endpoint",
      text: `${host} accepts public clients (token endpoint auth method "none"), so a client secret is not always required.`,
    });
  }
  if (cimd) {
    run.statements.push({
      probe_id: discId,
      kind: "automation",
      text: `${host} supports Client ID Metadata Documents: a client can identify itself by a URL it hosts instead of pre-registering an app.`,
    });
  }

  // 2. Registration attempt
  if (reg && allowRegistration) {
    let p = registrationTried.get(reg);
    if (!p) {
      const r = await http(reg, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: PROBE_CLIENT_NAME,
          redirect_uris: ["https://example.com/oauth-scout-probe/callback"],
          grant_types: ["authorization_code"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
      });
      const json = parseJson(r.body);
      const gotClient = !!json && typeof json.client_id === "string" && (r.status === 201 || r.status === 200);
      const err = json && typeof json.error === "string" ? json.error : "";
      let outcome: string;
      if (gotClient) outcome = "open";
      else if (r.status === 401 || r.status === 403) outcome = "protected";
      else if (r.status === 404 || r.status === 410) outcome = "missing";
      else if (r.status === 400) outcome = "rejected";
      else outcome = "unclear";
      p = {
        id: nextId(),
        kind: "registration",
        target: reg,
        method: "POST",
        at: new Date().toISOString(),
        status: r.status,
        ok: gotClient,
        summary:
          outcome === "open"
            ? "Anonymous client registration succeeded: we were issued a client_id."
            : outcome === "protected"
              ? `Registration endpoint exists but refused an anonymous request (HTTP ${r.status}${err ? `, ${err}` : ""}).`
              : outcome === "missing"
                ? `Metadata advertises a registration endpoint, but it returned HTTP ${r.status}.`
                : `Registration attempt returned HTTP ${r.status ?? r.error}${err ? ` (${err})` : ""}.`,
        facts: { outcome, http_status: String(r.status ?? r.error), ...(err ? { error: err } : {}) },
        // never keep an issued client_id/secret: the point is the status, not the credential
        raw: gotClient ? '{"client_id":"<issued, discarded>", ...}' : r.body.replace(/\s+/g, " ").slice(0, 400),
      };
      registrationTried.set(reg, p);
    } else {
      p = { ...p, id: nextId() };
    }
    run.probes.push(p);
    const outcome = p.facts.outcome;
    run.statements.push({
      probe_id: p.id,
      kind: "automation",
      text:
        outcome === "open"
          ? `Dynamic client registration is open at ${reg}: our unauthenticated request was issued a client_id (HTTP ${p.status}). An agent can obtain OAuth client credentials here with no human step and no app review.`
          : outcome === "protected"
            ? `${host} advertises dynamic client registration at ${reg}, but an unauthenticated request was refused (HTTP ${p.status}${p.facts.error ? `, ${p.facts.error}` : ""}). Registration needs existing credentials, so a human still creates the app.`
            : outcome === "missing"
              ? `${host}'s metadata advertises a registration endpoint (${reg}) that returned HTTP ${p.status} when called. The metadata overstates what works; do not plan on programmatic registration.`
              : `${host} advertises a registration endpoint (${reg}); our minimal request got HTTP ${p.status ?? p.facts.http_status}${p.facts.error ? ` (${p.facts.error})` : ""}, so open self-registration is not confirmed.`,
    });
  } else if (!reg) {
    run.statements.push({
      probe_id: discId,
      kind: "automation",
      text: `${host} advertises no dynamic client registration endpoint, so an OAuth client cannot be created through the OAuth protocol itself.`,
    });
  }

  // 3. Endpoint liveness
  const live = await Promise.all([
    http(`${authz}${authz.includes("?") ? "&" : "?"}response_type=code&client_id=oauth-scout-probe-invalid&redirect_uri=${encodeURIComponent("https://example.com/cb")}`, {
      headers: { accept: "text/html,*/*" },
    }),
    token ? http(token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=authorization_code" }) : Promise.resolve(null),
  ]);
  const [a, t] = live;
  const aAlive = a.status !== null && a.status < 500 && a.status !== 404;
  const tJson = t ? parseJson(t.body) : null;
  const tAlive = !!t && t.status !== null && t.status < 500 && t.status !== 404;
  const liveId = nextId();
  run.probes.push({
    id: liveId,
    kind: "endpoint",
    target: authz,
    method: "GET",
    at: new Date().toISOString(),
    status: a.status,
    ok: aAlive && (!token || tAlive),
    summary: `Authorize endpoint answered HTTP ${a.status ?? a.error}${t ? `; token endpoint answered HTTP ${t.status ?? t.error}${tJson && typeof tJson.error === "string" ? ` (${tJson.error})` : ""}` : ""} to deliberately invalid requests.`,
    facts: {
      authorize_status: String(a.status ?? a.error),
      ...(t ? { token_status: String(t.status ?? t.error) } : {}),
      ...(tJson && typeof tJson.error === "string" ? { token_error: tJson.error } : {}),
    },
    raw: t ? t.body.replace(/\s+/g, " ").slice(0, 300) : "",
  });
  if (!aAlive || (token && !tAlive)) {
    run.statements.push({
      probe_id: liveId,
      kind: "gotcha",
      // Say what was seen and where the inference stops: several providers answer 404 for an unknown client on a perfectly good URL.
      text: `Sent a made-up client, ${host}'s authorize endpoint answered HTTP ${a.status ?? a.error}${t ? ` and its token endpoint HTTP ${t.status ?? t.error}` : ""}. A 404 or 5xx here can mean the URL in the provider's metadata is wrong, or only that this provider answers that way for an unknown client; the probe cannot tell which.`,
    });
  } else {
    run.statements.push({
      probe_id: liveId,
      kind: "endpoint",
      text: `Both OAuth endpoints for ${host} are live: they answered deliberately invalid requests with HTTP ${a.status} (authorize) and ${t ? `HTTP ${t.status}` : "n/a"} (token).`,
    });
  }
  return run;
}
