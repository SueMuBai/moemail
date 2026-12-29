import { appendFileSync } from "node:fs";

const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account,
  DATABASE_ID: db, KV_NAMESPACE_ID: kv, GITHUB_ENV } = process.env;
if (!token || !account || !db || !kv) throw Error("Missing Cloudflare settings");

async function get(path, raw = false) {
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account + path, {
    headers: { Authorization: "Bearer " + token }
  });
  if (raw && response.status === 404) return "";
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw Error("Cloudflare " + path.split("/")[1] + " request failed with HTTP " + response.status + ", codes " + result.errors?.map(e => e.code));
  }
  if (raw) return response.text();
  return (await response.json()).result;
}

const projects = await get("/pages/projects");

const matches = projects.filter(p => {
  const prod = p.deployment_configs?.production;
  return prod?.d1_databases?.DB?.id === db && prod?.kv_namespaces?.SITE_CONFIG?.namespace_id === kv;
});
if (matches.length !== 1) throw Error("Expected exactly one existing Pages project matching both bindings");
const p = matches[0];
if (!p.canonical_deployment || !p.production_branch) throw Error("Missing production deployment");
console.log("Matched live project", p.subdomain, "last deployed", p.canonical_deployment.created_on);
if (!/^[a-z0-9-]+$/.test(p.name) || !/^[\w./-]+$/.test(p.production_branch)) throw Error("Unexpected project or branch name");
const base = "/storage/kv/namespaces/" + kv;
if (!p.deployment_configs.production.env_vars?.AUTH_SECRET) throw Error("AUTH_SECRET is missing");
const enabled = await get(base + "/values/EMAIL_SERVICE_ENABLED", true);
const keys = await get(base + "/keys?prefix=RESEND_API_KEY");
console.log("Sending enabled", enabled === "true", "Resend key present", keys.some(k => k.name === "RESEND_API_KEY"));
if (GITHUB_ENV) appendFileSync(GITHUB_ENV, 'PAGES_PROJECT=' + p.name + '\nPRODUCTION_BRANCH=' + p.production_branch + '\n');
