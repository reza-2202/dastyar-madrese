/* Dastyar school configuration runtime.
 * This module validates generated, school-specific public configuration only.
 * Never place service-role or secret keys in browser configuration.
 */
(function (root) {
  'use strict';

  var TOP_KEYS = ['schemaVersion', 'school', 'deployment', 'backend', 'storage', 'pwa'];
  var SECTION_KEYS = {
    school: ['id', 'displayName', 'principalDisplayName', 'academicYear'],
    deployment: ['origin', 'basePath'],
    backend: ['provider', 'supabaseUrl', 'publishableKey'],
    storage: ['namespace', 'preserveLegacyNames'],
    pwa: ['name', 'shortName', 'description', 'themeColor']
  };

  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function validate(config) {
    var errors = [];
    function fail(path, message) { errors.push(path + ': ' + message); }
    function checkKeys(obj, allowed, path) {
      Object.keys(obj).forEach(function (key) {
        if (allowed.indexOf(key) === -1) fail(path, 'unknown property "' + key + '"');
      });
    }
    function requiredString(obj, key, path, min, max) {
      var value = obj[key];
      if (typeof value !== 'string' || value.trim().length < min || value.length > max) {
        fail(path + '.' + key, 'must be a string with length ' + min + '..' + max);
      }
    }

    if (!isObject(config)) return { valid: false, errors: ['configuration must be a plain object'] };
    checkKeys(config, TOP_KEYS, 'config');
    TOP_KEYS.forEach(function (key) {
      if (!own(config, key)) fail('config', 'missing required property "' + key + '"');
    });
    if (config.schemaVersion !== 1) fail('schemaVersion', 'only version 1 is supported');

    ['school', 'deployment', 'backend', 'storage', 'pwa'].forEach(function (section) {
      if (!isObject(config[section])) {
        fail(section, 'must be an object');
        return;
      }
      checkKeys(config[section], SECTION_KEYS[section], section);
    });

    if (isObject(config.school)) {
      ['id', 'displayName', 'academicYear'].forEach(function (k) {
        if (!own(config.school, k)) fail('school', 'missing required property "' + k + '"');
      });
      if (typeof config.school.id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,62}$/.test(config.school.id)) {
        fail('school.id', 'must be a stable lowercase ID (3..63 characters)');
      }
      requiredString(config.school, 'displayName', 'school', 2, 120);
      requiredString(config.school, 'academicYear', 'school', 4, 20);
      if (own(config.school, 'principalDisplayName')) requiredString(config.school, 'principalDisplayName', 'school', 0, 120);
    }

    if (isObject(config.deployment)) {
      ['origin', 'basePath'].forEach(function (k) {
        if (!own(config.deployment, k)) fail('deployment', 'missing required property "' + k + '"');
      });
      try {
        var origin = new URL(config.deployment.origin);
        if (origin.protocol !== 'https:' || origin.origin !== config.deployment.origin || origin.pathname !== '/') {
          fail('deployment.origin', 'must be an HTTPS origin without a path');
        }
      } catch (_) { fail('deployment.origin', 'must be a valid HTTPS origin'); }
      if (typeof config.deployment.basePath !== 'string' || !/^\/[A-Za-z0-9._-]+\/$/.test(config.deployment.basePath)) {
        fail('deployment.basePath', 'must start and end with / and contain one path segment');
      }
    }

    if (isObject(config.backend)) {
      ['provider', 'supabaseUrl', 'publishableKey'].forEach(function (k) {
        if (!own(config.backend, k)) fail('backend', 'missing required property "' + k + '"');
      });
      if (config.backend.provider !== 'supabase') fail('backend.provider', 'unsupported provider');
      if (typeof config.backend.supabaseUrl !== 'string' || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.backend.supabaseUrl)) {
        fail('backend.supabaseUrl', 'must be a Supabase HTTPS project URL');
      }
      requiredString(config.backend, 'publishableKey', 'backend', 20, 4096);
      if (typeof config.backend.publishableKey === 'string' && /(service_role|sb_secret_|SUPABASE_SERVICE_ROLE_KEY)/i.test(config.backend.publishableKey)) {
        fail('backend.publishableKey', 'secret/service-role keys are forbidden in browser configuration');
      }
    }

    if (isObject(config.storage)) {
      ['namespace', 'preserveLegacyNames'].forEach(function (k) {
        if (!own(config.storage, k)) fail('storage', 'missing required property "' + k + '"');
      });
      if (typeof config.storage.namespace !== 'string' || !/^[a-z0-9][a-z0-9-]{2,62}$/.test(config.storage.namespace)) {
        fail('storage.namespace', 'must be a stable lowercase namespace (3..63 characters)');
      }
      if (typeof config.storage.preserveLegacyNames !== 'boolean') fail('storage.preserveLegacyNames', 'must be boolean');
      if (isObject(config.school) && config.storage.namespace !== config.school.id) {
        fail('storage.namespace', 'must match school.id to prevent cross-school local data collisions');
      }
    }

    if (isObject(config.pwa)) {
      ['name', 'shortName', 'description', 'themeColor'].forEach(function (k) {
        if (!own(config.pwa, k)) fail('pwa', 'missing required property "' + k + '"');
      });
      requiredString(config.pwa, 'name', 'pwa', 2, 80);
      requiredString(config.pwa, 'shortName', 'pwa', 2, 30);
      requiredString(config.pwa, 'description', 'pwa', 0, 200);
      if (typeof config.pwa.themeColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(config.pwa.themeColor)) {
        fail('pwa.themeColor', 'must be a six-digit hex color');
      }
    }

    return { valid: errors.length === 0, errors: errors };
  }

  function getConfig() {
    var config = root.DASTYAR_SCHOOL_CONFIG;
    var result = validate(config);
    if (!result.valid) {
      var error = new Error('Dastyar school configuration is invalid: ' + result.errors.join('; '));
      error.validationErrors = result.errors;
      throw error;
    }
    return config;
  }

  root.DASTYAR_SCHOOL_CONFIG_API = Object.freeze({
    validate: validate,
    getConfig: getConfig
  });
})(globalThis);
