#!/usr/bin/env node
/**
 * Fail-closed release preflight for a generated Dastyar school package.
 *
 * Run from the package root:
 *   node master-package/tools/master-preflight.mjs
 *
 * This tool is intentionally read-only. It never rewrites application files,
 * local storage, Supabase, or deployment settings.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { URL } from "node:url";

const root = process.cwd();
const read = (file) => {
  const full = path.join(root, file);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
};
const checks = [];
let configuredDeploymentMode = null;
const add = (name, pass, detail) => checks.push({ name, pass: !!pass, detail });
const app = read("index.html");
const parents = read("parents.html");
const worker = read("sw.js");
const manifestText = read("manifest.webmanifest");
const versionText = read("version.json");
const config = read("school-config.js");
const required = ["index.html", "parents.html", "sw.js", "manifest.webmanifest", "version.json"];
for (const file of required) add(`required file: ${file}`, !!read(file), read(file) ? "present" : "missing");

add("version metadata has no school-one deployment URL", !!versionText && !/reza-2202\.github\.io\/dastyar-madrese|\/dastyar-madrese\//.test(versionText),
  "version.json must be generated for the target school deployment");

add("generated school-config.js exists", !!config,
  config ? "present" : "missing; package generation has not injected the school configuration");

if (config) {
  try {
    const sandbox = { URL };
    vm.runInNewContext(config, sandbox, { timeout: 1000, filename: "school-config.js" });
    const runtimeSource = read("master-package/runtime/school-config-runtime.js");
    if (!runtimeSource) throw new Error("missing master-package/runtime/school-config-runtime.js");
    vm.runInNewContext(runtimeSource, sandbox, { timeout: 1000, filename: "school-config-runtime.js" });
    const api = sandbox.DASTYAR_SCHOOL_CONFIG_API;
    const result = api.validate(sandbox.DASTYAR_SCHOOL_CONFIG);
    configuredDeploymentMode = sandbox.DASTYAR_SCHOOL_CONFIG?.deployment?.mode || null;
    add("school config passes runtime validation", result.valid,
      result.valid ? "school identity, backend, storage namespace and PWA fields are valid" : result.errors.join("; "));
  } catch (error) {
    add("school config passes runtime validation", false, error.message || String(error));
  }
}

if (app) {
  add("main app loads school config before application code",
    /school-config\.js/.test(app.slice(0, 30000)) && /school-config-runtime\.js/.test(app.slice(0, 30000)),
    "must be loaded before the Supabase client and application initialization");
  add("main app does not contain production Supabase endpoint",
    !/ulaxykeiusmihfvuxnxy\.supabase\.co/i.test(app),
    "production school-one Supabase URL must not ship in a new school's app");
  add("main app does not contain production publishable key",
    !/sb_publishable_7T0rFOE6BDPqyym3CjSRKQ_DwOV_TN0/.test(app),
    "replace the school-one public key through generated config");
  const rosterNames = [...app.matchAll(/(?:const|var)\s+([A-Z0-9_]*(?:STUDENTS|ROSTER)[A-Z0-9_]*)\s*=\s*\[(?!\s*\])/g)].map(m => m[1]);
  add("no embedded class roster arrays", rosterNames.length === 0,
    rosterNames.length ? `embedded roster constants: ${rosterNames.join(", ")}` : "no matching roster constants found");
  add("no fixed school-one deployment path", !/\/dastyar-madrese\//.test(app),
    "all base paths and asset URLs must be generated from the school config");
  add("main app has no hard-coded school-one identity",
    !/دبستان شهید فتح‌الله فلاح‌پور|سید حسین نورایی انور|مدرسه شهید فتح الله فلاح‌پور|پژمان سامانی‌پور/.test(app),
    "school, principal and school staff identity must come from the generated config");
  add("main app has no default demo credentials",
    !/Admin@1404|password\s*:\s*['"]1234['"]/.test(app),
    "new schools must not inherit known demo usernames/passwords");
  add("main app academic year is configuration-driven",
    !/۱۴۰۵–۱۴۰۶|۱۴۰۶–۱۴۰۷/.test(app),
    "academic year and rollover defaults must come from school config");
}
if (parents) {
  add("parent portal loads school config before application code",
    /school-config\.js/.test(parents.slice(0, 20000)) && /school-config-runtime\.js/.test(parents.slice(0, 20000)),
    "parent portal must use the exact same school configuration as the main app");
  add("parent portal does not contain production Supabase endpoint",
    !/ulaxykeiusmihfvuxnxy\.supabase\.co/i.test(parents),
    "production school-one endpoint must not ship");
  add("parent portal does not contain production publishable key",
    !/sb_publishable_7T0rFOE6BDPqyym3CjSRKQ_DwOV_TN0/.test(parents),
    "production public key must be replaced");
  add("parent portal has no school-one GitHub Pages fallback",
    !/reza-2202\.github\.io\/dastyar-madrese/.test(parents),
    "icon and fallback URLs must be relative to the generated deployment");
  add("parent portal has no school-one brand",
    !/دبستان شهید فتح‌الله فلاح‌پور|سید حسین نورایی انور/.test(parents),
    "parent portal branding must come from the same generated school config");
}
if (worker) {
  add("service worker has a school-specific cache namespace",
    /importScripts\([^)]*school-config\.js/.test(worker) && /DASTYAR_SCHOOL_CONFIG|schoolNamespace|schoolId/.test(worker),
    "cache name and deletion filter must be scoped to one immutable school ID");
  add("service worker does not delete all dastyar-shell caches",
    !/key\.indexOf\(['"]dastyar-shell-['"]\)\s*===\s*0/.test(worker),
    "broad cache deletion can erase another school's cache on the shared GitHub Pages origin");
  add("service worker has no fixed school-one base path",
    !/\/dastyar-madrese\//.test(worker),
    "BASE must be generated from deployment.basePath");
}
if (manifestText) {
  let manifest;
  try { manifest = JSON.parse(manifestText); } catch { manifest = null; }
  add("manifest is valid JSON", !!manifest, "manifest.webmanifest must parse as JSON");
  if (manifest) {
    add("manifest has no school-one origin/path", !/reza-2202\.github\.io|dastyar-madrese/.test(manifestText),
      "id, start_url, scope, icon URLs and share_target must be generated");
    add("manifest display mode is standalone", manifest.display === "standalone",
      `display=${String(manifest.display)}`);
  }
}
// Shared and hybrid deployment must fail closed until the real data-plane
// tenant migration, trusted membership/authentication, and cross-tenant tests
// have been implemented and executed against a disposable database.
if (configuredDeploymentMode === "dedicated") {
  add("deployment mode is currently eligible for dedicated-profile validation", true,
    "dedicated mode still requires a clean isolated database install and browser acceptance tests");
} else if (configuredDeploymentMode === "shared" || configuredDeploymentMode === "hybrid") {
  add("shared/hybrid tenant isolation release gate", false,
    "BLOCKED by design: the current package does not yet contain a reviewed executable tenant_id migration for all 30 school tables plus passing cross-tenant database, Storage, Realtime and Edge Function tests. Do not deploy this profile.");
} else if (configuredDeploymentMode) {
  add("deployment mode release gate", false, "unsupported deployment mode: " + configuredDeploymentMode);
}

if (config) {
  add("client config contains no service-role/secret key",
    !/(service_role|sb_secret_|SUPABASE_SERVICE_ROLE_KEY)/i.test(config),
    "only a publishable/anon key may be present in a browser bundle");
}

const failed = checks.filter(c => !c.pass);
console.log("Dastyar master-package preflight (read-only)");
console.log("============================================");
for (const c of checks) console.log(`${c.pass ? "PASS" : "BLOCK"}  ${c.name}\n      ${c.detail}`);
console.log(`\nResult: ${checks.length - failed.length}/${checks.length} checks passed; ${failed.length} blocker(s).`);
if (failed.length) process.exitCode = 1;
