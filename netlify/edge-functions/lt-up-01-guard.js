import { evaluateAiEnginePolicy } from "../../LuminaryEngine/api/lib/ai-engine-policy.mjs";

let lastGood = null;
const CACHE_MS = 5000;
const STALE_MS = 60_000;
const POLICY_URL_DEFAULT = "https://hsztdhyhpzwgyrtbrjuy.supabase.co/functions/v1/central-admin?resource=ai-engine-policy";

async function readPolicy() {
  const now = Date.now();
  if (lastGood && now - lastGood.fetchedAt < CACHE_MS) return lastGood.value;

  const endpoint = Netlify.env.get("AI_ENGINE_POLICY_URL") || POLICY_URL_DEFAULT;
  const token = Netlify.env.get("AI_ENGINE_POLICY_READ_TOKEN") || "";
  if (!token) throw new Error("AI Engine policy reader is not configured.");

  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: { "x-lt-policy-reader": token, accept: "application/json" },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) throw new Error("AI Engine policy endpoint returned " + response.status);
    const result = await response.json();
    if (!result || !result.policy || typeof result.policy !== "object") throw new Error("AI Engine policy response is invalid.");
    lastGood = { value: result.policy, fetchedAt: now };
    return result.policy;
  } catch (error) {
    if (lastGood && now - lastGood.fetchedAt <= STALE_MS) return lastGood.value;
    throw error;
  }
}

function maintenanceResponse(message, apiRequest) {
  const safeMessage = message.replace(/[<>&"]/g, "");
  if (apiRequest) {
    return Response.json(
      { error: "maintenance_mode", message: safeMessage },
      { status: 503, headers: { "cache-control": "no-store", "retry-after": "300" } },
    );
  }
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Maintenance | Luminary AI Engine</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080d18;color:#eef2ff;font:16px/1.6 system-ui,sans-serif}.card{max-width:620px;margin:24px;padding:44px;border:1px solid #28364d;border-radius:18px;background:#101a2b}p{color:#bdc8db}.mark{letter-spacing:.18em;color:#d6b86a;font-size:12px}</style></head><body><main class="card"><div class="mark">LUMINARY TECHNICALS</div><h1>Under maintenance</h1><p>${safeMessage}</p><p>Please return later.</p></main></body></html>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "300" } },
  );
}

export default async function ltUp01Guard(request, context) {
  const path = new URL(request.url).pathname;
  const statusProbe = path === "/api/lt-up-01-status";
  if (["/health", "/api/health", "/v1/health", "/.netlify/functions/health"].includes(path)) return;
  if (Netlify.env.get("AI_ENGINE_POLICY_ENFORCEMENT") !== "true") {
    if (statusProbe) return Response.json({ status: "ok", enforcement: false }, { headers: { "cache-control": "no-store" } });
    return;
  }
  const requestPath = new URL(request.url).pathname;
  const apiRequest = requestPath.startsWith("/v1/") || requestPath.startsWith("/api/");
  let policy;
  try {
    policy = await readPolicy();
  } catch {
    return Response.json(
      { error: "operational_policy_unavailable", message: "Luminary AI Engine access controls are temporarily unavailable." },
      { status: 503, headers: { "cache-control": "no-store", "retry-after": "60" } },
    );
  }

  const visitor = {
    country: context.geo.country?.code || "",
    subdivision: context.geo.subdivision?.code
      ? (context.geo.subdivision.code.includes("-") ? context.geo.subdivision.code : (context.geo.country?.code || "") + "-" + context.geo.subdivision.code)
      : "",
    geoAvailable: Boolean(context.geo.country?.code),
    ip: context.ip || "",
  };
  const evaluateScope = scope => evaluateAiEnginePolicy(policy, { ...visitor, scope });

  // The in-app preflight covers already-open tabs. Evaluate both scopes so
  // website-only maintenance and API-only maintenance both stop new model
  // generations from an updated Luminary AI Engine client.
  const results = statusProbe
    ? [evaluateScope("website"), evaluateScope("api")]
    : [evaluateScope(apiRequest ? "api" : "website")];
  const result = results.find(item => item.decision === "block") ||
    results.find(item => item.decision === "maintenance") ||
    results[0];

  if (result.decision === "maintenance") {
    return maintenanceResponse(result.message || "Luminary AI Engine is temporarily unavailable while maintenance is in progress.", apiRequest || statusProbe);
  }
  if (result.decision === "block") {
    if (apiRequest || statusProbe) return Response.json(
      { error: "access_restricted", message: "Access to Luminary AI Engine is not available from this network or region." },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
    return new Response("<!doctype html><html lang=\\\"en\\\"><head><meta charset=\\\"utf-8\\\"><meta name=\\\"viewport\\\" content=\\\"width=device-width,initial-scale=1\\\"><title>Access restricted | Luminary AI Engine</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080d18;color:#eef2ff;font:16px/1.6 system-ui,sans-serif}.card{max-width:620px;margin:24px;padding:44px;border:1px solid #28364d;border-radius:18px;background:#101a2b}p{color:#bdc8db}</style></head><body><main class=\\\"card\\\"><h1>Access restricted</h1><p>Access to Luminary AI Engine is not available from this network or region.</p></main></body></html>", { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (statusProbe) return Response.json({ status: "ok", enforcement: true, preview_only: policy.preview_only === true, effective_enforcement: policy.preview_only !== true, revision: policy.revision || null }, { headers: { "cache-control": "no-store" } });
  return;
}

export const config = {
  path: "/*",
  excludedPath: [
    "/*.js", "/*.mjs", "/*.css", "/*.map", "/*.png", "/*.jpg", "/*.jpeg", "/*.gif", "/*.webp", "/*.svg",
    "/*.ico", "/*.woff", "/*.woff2", "/*.ttf", "/*.eot", "/*.json", "/*.txt",
    "/assets/*", "/public/*", "/LuminaryEngine/public/*",
    "/robots.txt", "/sitemap.xml", "/manifest.json",
  ],
};
