#!/usr/bin/env node
/**
 * Generate the public, school-specific browser config from deployment environment.
 *
 * Required environment:
 *   DASTYAR_SCHOOL_ID, DASTYAR_SCHOOL_NAME, DASTYAR_ACADEMIC_YEAR,
 *   DASTYAR_DEPLOYMENT_MODE, DASTYAR_ORIGIN, DASTYAR_BASE_PATH,
 *   SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY).
 *
 * Never reads or writes a service-role/secret key.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import { URL } from 'node:url';

const env = process.env;
const required = [
  'DASTYAR_SCHOOL_ID',
  'DASTYAR_SCHOOL_NAME',
  'DASTYAR_ACADEMIC_YEAR',
  'DASTYAR_DEPLOYMENT_MODE',
  'DASTYAR_ORIGIN',
  'DASTYAR_BASE_PATH',
  'SUPABASE_URL'
];
const missing = required.filter((name) => !String(env[name] || '').trim());
const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
if (!String(publishableKey).trim()) missing.push('SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY)');
if (missing.length) {
  throw new Error('Missing required deployment variables: ' + missing.join(', '));
}

const schoolId = env.DASTYAR_SCHOOL_ID.trim();
const schoolName = env.DASTYAR_SCHOOL_NAME.trim();
const config = {
  schemaVersion: 1,
  school: {
    id: schoolId,
    displayName: schoolName,
    principalDisplayName: String(env.DASTYAR_PRINCIPAL_NAME || '').trim(),
    academicYear: env.DASTYAR_ACADEMIC_YEAR.trim()
  },
  deployment: {
    mode: env.DASTYAR_DEPLOYMENT_MODE.trim(),
    origin: env.DASTYAR_ORIGIN.trim(),
    basePath: env.DASTYAR_BASE_PATH.trim()
  },
  backend: {
    provider: 'supabase',
    supabaseUrl: env.SUPABASE_URL.trim(),
    publishableKey: String(publishableKey).trim()
  },
  storage: {
    namespace: schoolId,
    preserveLegacyNames: false
  },
  pwa: {
    name: String(env.DASTYAR_PWA_NAME || ('دستیار مدرسه و معلم — ' + schoolName)).trim(),
    shortName: String(env.DASTYAR_PWA_SHORT_NAME || 'دستیار مدرسه').trim(),
    description: String(env.DASTYAR_PWA_DESCRIPTION || 'سامانه آموزشی مدرسه').trim(),
    themeColor: String(env.DASTYAR_THEME_COLOR || '#1565C0').trim()
  }
};

const runtimePath = 'master-package/runtime/school-config-runtime.js';
if (!fs.existsSync(runtimePath)) throw new Error('Missing validation runtime: ' + runtimePath);
const sandbox = { URL };
vm.runInNewContext(fs.readFileSync(runtimePath, 'utf8'), sandbox, { timeout: 1000, filename: runtimePath });
const validation = sandbox.DASTYAR_SCHOOL_CONFIG_API.validate(config);
if (!validation.valid) {
  throw new Error('Generated school configuration is invalid: ' + validation.errors.join('; '));
}

const outputPath = 'school-config.js';
if (fs.existsSync(outputPath) && !process.argv.includes('--force')) {
  throw new Error('Refusing to overwrite existing school-config.js. Review it first or pass --force intentionally.');
}
const source = '(function(root){\n' +
  '  root.DASTYAR_SCHOOL_CONFIG = Object.freeze(' + JSON.stringify(config, null, 2) + ');\n' +
  '})(typeof self !== "undefined" ? self : globalThis);\n';
fs.writeFileSync(outputPath, source, { encoding: 'utf8', flag: 'w' });
console.log('Generated school-config.js for school ' + schoolId + ' (' + config.deployment.mode + ').');
console.log('Only a browser-safe publishable/anon key was written; no secret key was read.');
