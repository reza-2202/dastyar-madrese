import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const files = [
  'index.html',
  'parents.html',
  'sw.js',
  'version.json',
  'master-package/runtime/school-config-runtime.js',
  'master-package/tools/generate-school-config.mjs',
  'master-package/tools/generate-deployment-metadata.mjs',
  'master-package/tools/master-preflight.mjs'
];

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dastyar-provision-'));
  for (const relative of files) {
    const source = path.join(packageRoot, relative);
    const target = path.join(dir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
  return dir;
}

const validEnv = {
  DASTYAR_SCHOOL_ID: 'school-demo-001',
  DASTYAR_SCHOOL_NAME: 'مدرسه آزمایشی',
  DASTYAR_ACADEMIC_YEAR: '1405-1406',
  DASTYAR_DEPLOYMENT_MODE: 'dedicated',
  DASTYAR_ORIGIN: 'https://demo.example.org',
  DASTYAR_BASE_PATH: '/',
  SUPABASE_URL: 'https://demo-project.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abcdefghijklmnopqrstuvwxyz123456'
};

function run(script, cwd, env = {}) {
  return spawnSync(process.execPath, [script], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8'
  });
}

test('fresh-school provisioning generates config and metadata that pass release preflight', () => {
  const dir = fixture();
  try {
    const generated = run('master-package/tools/generate-school-config.mjs', dir, validEnv);
    assert.equal(generated.status, 0, generated.stderr || generated.stdout);
    const metadata = run('master-package/tools/generate-deployment-metadata.mjs', dir);
    assert.equal(metadata.status, 0, metadata.stderr || metadata.stdout);
    const preflight = run('master-package/tools/master-preflight.mjs', dir);
    assert.equal(preflight.status, 0, preflight.stdout + preflight.stderr);
    assert.ok(preflight.stdout.includes('Result: 29/29 checks passed; 0 blocker(s).'), preflight.stdout);
    const config = fs.readFileSync(path.join(dir, 'school-config.js'), 'utf8');
    assert.match(config, /school-demo-001/);
    assert.doesNotMatch(config, /service_role|sb_secret_/i);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.scope, 'https://demo.example.org/');
    const version = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8'));
    assert.equal(version.schoolId, 'school-demo-001');
    assert.equal(version.deploymentMode, 'dedicated');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('school provisioning rejects a service-role or secret key before writing browser config', () => {
  const dir = fixture();
  try {
    const generated = run('master-package/tools/generate-school-config.mjs', dir, {
      ...validEnv,
      SUPABASE_PUBLISHABLE_KEY: 'service_role_secret_value_that_must_never_ship'
    });
    assert.notEqual(generated.status, 0);
    assert.match(generated.stderr, /service-role keys are forbidden|secret\/service-role keys are forbidden/i);
    assert.equal(fs.existsSync(path.join(dir, 'school-config.js')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('shared and hybrid configurations are generated but blocked by the fail-closed tenant release gate', () => {
  for (const mode of ['shared', 'hybrid']) {
    const dir = fixture();
    try {
      const generated = run('master-package/tools/generate-school-config.mjs', dir, {
        ...validEnv,
        DASTYAR_SCHOOL_ID: `school-${mode}-demo`,
        DASTYAR_DEPLOYMENT_MODE: mode
      });
      assert.equal(generated.status, 0, generated.stderr || generated.stdout);
      const metadata = run('master-package/tools/generate-deployment-metadata.mjs', dir);
      assert.equal(metadata.status, 0, metadata.stderr || metadata.stdout);
      const preflight = run('master-package/tools/master-preflight.mjs', dir);
      assert.notEqual(preflight.status, 0, `${mode} must remain blocked until tenant isolation is certified`);
      assert.match(preflight.stdout, /shared\/hybrid tenant isolation release gate/);
      assert.match(preflight.stdout, /BLOCKED by design/);
      const config = fs.readFileSync(path.join(dir, 'school-config.js'), 'utf8');
      assert.match(config, new RegExp(`school-${mode}-demo`));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
