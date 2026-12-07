#!/usr/bin/env node
/**
 * Generate school-specific PWA metadata from the reviewed public school-config.js.
 * Run from the deployment root: node master-package/tools/generate-deployment-metadata.mjs
 * This script never reads or writes credentials outside the public config file.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import { URL } from 'node:url';

const configPath = 'school-config.js';
if (!fs.existsSync(configPath)) throw new Error('Missing generated school-config.js');
const sandbox = { URL };
vm.runInNewContext(fs.readFileSync(configPath, 'utf8'), sandbox, { timeout: 1000, filename: configPath });
const runtimePath = 'master-package/runtime/school-config-runtime.js';
vm.runInNewContext(fs.readFileSync(runtimePath, 'utf8'), sandbox, { timeout: 1000, filename: runtimePath });
const config = sandbox.DASTYAR_SCHOOL_CONFIG;
if (!config || !sandbox.DASTYAR_SCHOOL_CONFIG_API) {
  throw new Error('school-config.js or the validation runtime is missing');
}
const validation = sandbox.DASTYAR_SCHOOL_CONFIG_API.validate(config);
if (!validation.valid) throw new Error('Invalid school config: ' + validation.errors.join('; '));
const baseUrl = new URL(config.deployment.basePath, config.deployment.origin).href;
const asset = name => new URL(name, baseUrl).href;
const manifest = {
  id: baseUrl,
  name: config.pwa.name,
  short_name: config.pwa.shortName,
  description: config.pwa.description,
  start_url: baseUrl + '?source=pwa',
  scope: baseUrl,
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  orientation: 'any',
  background_color: config.pwa.themeColor,
  theme_color: config.pwa.themeColor,
  lang: 'fa',
  dir: 'rtl',
  prefer_related_applications: false,
  categories: ['education', 'productivity'],
  icons: [
    { src: asset('icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: asset('icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: asset('icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ],
  launch_handler: { client_mode: 'navigate-existing' },
  share_target: {
    action: baseUrl + '?share-target=1',
    method: 'POST',
    enctype: 'multipart/form-data',
    params: {
      title: 'title', text: 'text', url: 'url',
      files: [{ name: 'files', accept: ['application/pdf', 'application/octet-stream', 'application/json', '.json', 'text/plain', '.txt', '.pdf', 'application/msword', '.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx', 'image/*'] }]
    }
  }
};
fs.writeFileSync('manifest.webmanifest', JSON.stringify(manifest, null, 2) + '\n');
const versionPath = 'version.json';
const version = fs.existsSync(versionPath) ? JSON.parse(fs.readFileSync(versionPath, 'utf8')) : {};
version.url = baseUrl;
version.name = config.pwa.name;
version.schoolId = config.school.id;
version.deploymentMode = config.deployment.mode;
fs.writeFileSync(versionPath, JSON.stringify(version, null, 2) + '\n');
console.log('Generated manifest.webmanifest and version.json for ' + config.school.id);
