/* Dastyar school configuration runtime.
 * This module validates generated, school-specific public configuration only.
 * Never place service-role or secret keys in browser configuration.
 */
(function (root) {
  'use strict';

  var TOP_KEYS = ['schemaVersion', 'school', 'deployment', 'backend', 'storage', 'pwa'];
  var SECTION_KEYS = {
    school: ['id', 'displayName', 'principalDisplayName', 'academicYear'],
    deployment: ['mode', 'origin', 'basePath'],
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
      requiredString(config.school, 'academicYear', 'school', 9, 20);
      if (typeof config.school.displayName === 'string' && /[<>\u0000-\u001f]/.test(config.school.displayName)) {
        fail('school.displayName', 'must be plain text without markup or control characters');
      }
      var normalizedAcademicYear = typeof config.school.academicYear === 'string'
        ? config.school.academicYear.replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); }).replace(/[–—]/g, '-')
        : '';
      var academicParts = normalizedAcademicYear.match(/^(\d{4})-(\d{4})$/);
      if (!academicParts || Number(academicParts[2]) !== Number(academicParts[1]) + 1) {
        fail('school.academicYear', 'must be two consecutive four-digit years, e.g. 1405-1406');
      }
      if (own(config.school, 'principalDisplayName')) requiredString(config.school, 'principalDisplayName', 'school', 0, 120);
      if (typeof config.school.principalDisplayName === 'string' && /[<>\u0000-\u001f]/.test(config.school.principalDisplayName)) fail('school.principalDisplayName', 'must be plain text without markup or control characters');
    }

    if (isObject(config.deployment)) {
      ['mode', 'origin', 'basePath'].forEach(function (k) {
        if (!own(config.deployment, k)) fail('deployment', 'missing required property "' + k + '"');
      });
      if (['dedicated', 'shared', 'hybrid'].indexOf(config.deployment.mode) === -1) {
        fail('deployment.mode', 'must be dedicated, shared, or hybrid');
      }
      try {
        var origin = new URL(config.deployment.origin);
        if (origin.protocol !== 'https:' || origin.origin !== config.deployment.origin || origin.pathname !== '/') {
          fail('deployment.origin', 'must be an HTTPS origin without a path');
        }
      } catch (_) { fail('deployment.origin', 'must be a valid HTTPS origin'); }
      if (typeof config.deployment.basePath !== 'string' || !/^\/(?:[A-Za-z0-9._-]+\/)?$/.test(config.deployment.basePath)) {
        fail('deployment.basePath', 'must be / for a domain-root deployment or /segment/ for a subpath deployment');
      } else {
        var basePathSegment = config.deployment.basePath.slice(1, -1);
        if (basePathSegment === '.' || basePathSegment === '..') {
          fail('deployment.basePath', 'dot segments are not allowed in a deployment base path');
        }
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

  function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
    return Object.freeze(value);
  }

  function getConfig() {
    var config = root.DASTYAR_SCHOOL_CONFIG;
    var result = validate(config);
    if (!result.valid) {
      var error = new Error('Dastyar school configuration is invalid: ' + result.errors.join('; '));
      error.validationErrors = result.errors;
      throw error;
    }
    return deepFreeze(config);
  }


  var installedNamespace = null;
  function storagePrefix(config) {
    return config.storage.preserveLegacyNames ? null : 'dastyar-' + config.storage.namespace + '--';
  }
  function scopedName(name, prefix) {
    var value = String(name);
    if (value.indexOf(prefix) === 0) return value;
    if (/^dastyar-[a-z0-9][a-z0-9-]{2,62}--/.test(value)) {
      throw new Error('Cannot access browser storage already namespaced to another school');
    }
    return prefix + value;
  }
  function installIndexedDBNamespace(prefix) {
    if (!prefix || !root.indexedDB) return;
    var factory = root.indexedDB;
    var proto = Object.getPrototypeOf(factory);
    if (!proto) return;
    if (proto.__dastyarNamespaceInstalled) {
      if (proto.__dastyarNamespacePrefix !== prefix) {
        throw new Error('Dastyar IndexedDB namespace is already bound to another school');
      }
      return;
    }
    var originalOpen = proto.open;
    if (typeof originalOpen !== 'function') {
      throw new Error('Browser IndexedDB API is incomplete; refusing unsafe namespace activation');
    }
    var originalDelete = proto.deleteDatabase;
    var originalDatabases = proto.databases;
    if (typeof originalOpen === 'function') {
      proto.open = function () {
        var args = Array.prototype.slice.call(arguments);
        args[0] = scopedName(args[0], prefix);
        return originalOpen.apply(this, args);
      };
    }
    if (typeof originalDelete === 'function') {
      proto.deleteDatabase = function () {
        var args = Array.prototype.slice.call(arguments);
        args[0] = scopedName(args[0], prefix);
        return originalDelete.apply(this, args);
      };
    }
    if (typeof originalDatabases === 'function') {
      proto.databases = function () {
        return originalDatabases.apply(this, arguments).then(function (rows) {
          return (rows || []).filter(function (row) {
            return row && typeof row.name === 'string' && row.name.indexOf(prefix) === 0;
          }).map(function (row) {
            var copy = {};
            Object.keys(row).forEach(function (key) { copy[key] = row[key]; });
            copy.name = copy.name.slice(prefix.length);
            return copy;
          });
        });
      };
    }
    Object.defineProperties(proto, {
      __dastyarNamespaceInstalled: { value: true, configurable: false },
      __dastyarNamespacePrefix: { value: prefix, configurable: false }
    });
  }
  function getWebStorage(name) {
    try { return root[name]; } catch (_) { return null; }
  }
  function installWebStorageNamespace(storage, prefix) {
    if (!prefix || !storage) return;
    var proto = Object.getPrototypeOf(storage);
    if (!proto) return;
    if (proto.__dastyarNamespaceInstalled) {
      if (proto.__dastyarNamespacePrefix !== prefix) {
        throw new Error('Dastyar Web Storage namespace is already bound to another school');
      }
      return;
    }
    var get = proto.getItem, set = proto.setItem, remove = proto.removeItem;
    var key = proto.key;
    var lengthDescriptor = Object.getOwnPropertyDescriptor(proto, 'length');
    if (typeof get !== 'function' || typeof set !== 'function' ||
        typeof remove !== 'function' || typeof key !== 'function' ||
        !lengthDescriptor || typeof lengthDescriptor.get !== 'function') {
      throw new Error('Browser Web Storage API is incomplete; refusing unsafe namespace activation');
    }
    proto.getItem = function (name) { return get.call(this, scopedName(name, prefix)); };
    proto.setItem = function (name, value) { return set.call(this, scopedName(name, prefix), value); };
    proto.removeItem = function (name) { return remove.call(this, scopedName(name, prefix)); };
    proto.key = function (index) {
      var count = 0;
      for (var i = 0, total = lengthDescriptor.get.call(this); i < total; i++) {
        var raw = key.call(this, i);
        if (typeof raw === 'string' && raw.indexOf(prefix) === 0) {
          if (count === Number(index)) return raw.slice(prefix.length);
          count++;
        }
      }
      return null;
    };
    proto.clear = function () {
      for (var i = lengthDescriptor.get.call(this) - 1; i >= 0; i--) {
        var raw = key.call(this, i);
        if (typeof raw === 'string' && raw.indexOf(prefix) === 0) remove.call(this, raw);
      }
    };
    if (lengthDescriptor.configurable) {
      try {
        Object.defineProperty(proto, 'length', {
          configurable: true,
          enumerable: lengthDescriptor.enumerable,
          get: function () {
            var count = 0;
            for (var i = 0, total = lengthDescriptor.get.call(this); i < total; i++) {
              var raw = key.call(this, i);
              if (typeof raw === 'string' && raw.indexOf(prefix) === 0) count++;
            }
            return count;
          }
        });
      } catch (_) { /* key() and clear() remain scoped even if length is not configurable */ }
    }
    Object.defineProperties(proto, {
      __dastyarNamespaceInstalled: { value: true, configurable: false },
      __dastyarNamespacePrefix: { value: prefix, configurable: false }
    });
  }
  function activate() {
    var config = getConfig();
    var location = root.location;
    if (location && location.origin && location.origin !== config.deployment.origin) {
      throw new Error('Dastyar deployment origin does not match the generated school configuration');
    }
    if (location && location.pathname && location.pathname.indexOf(config.deployment.basePath) !== 0) {
      throw new Error('Dastyar page is outside the configured school deployment base path');
    }
    var prefix = storagePrefix(config);
    if (installedNamespace && installedNamespace !== prefix) {
      throw new Error('Dastyar storage namespace cannot change during this page lifetime');
    }
    if (prefix) {
      installIndexedDBNamespace(prefix);
      installWebStorageNamespace(getWebStorage('localStorage'), prefix);
      installWebStorageNamespace(getWebStorage('sessionStorage'), prefix);
    }
    installedNamespace = prefix || 'legacy';
    // The main app and parent portal load the backend adapter before activate().
    // Service workers intentionally omit it and only use the school-scoped cache.
    if (root.DASTYAR_BACKEND_API && typeof root.DASTYAR_BACKEND_API.installFetchRouter === 'function') {
      root.DASTYAR_BACKEND_API.installFetchRouter(config);
    }
    return config;
  }

  root.DASTYAR_SCHOOL_CONFIG_API = Object.freeze({
    validate: validate,
    getConfig: getConfig,
    activate: activate
  });
})(globalThis);
