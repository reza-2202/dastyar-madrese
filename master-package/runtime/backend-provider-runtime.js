/* Dastyar backend-provider boundary.
 * Keep provider-specific URLs, credentials and transport behind this module.
 * Browser configuration may contain only a public/publishable key.
 */
(function (root) {
  'use strict';
  var adapters = Object.create(null);

  function normalizePath(path) {
    var value = String(path || '').trim();
    if (!value || /^https?:\/\//i.test(value) || value.indexOf('\\\\') >= 0 || /[?#]/.test(value)) {
      throw new Error('Backend path must be a non-empty relative path without query or fragment');
    }
    value = value.replace(/^\/+/, '');
    var parts = value.split('/');
    for (var i = 0; i < parts.length; i++) {
      var decoded;
      try { decoded = decodeURIComponent(parts[i]); }
      catch (_) { throw new Error('Backend path contains invalid URL encoding'); }
      if (decoded === '.' || decoded === '..' || decoded.indexOf('/') >= 0 || decoded.indexOf('\\\\') >= 0) {
        throw new Error('Backend path cannot contain traversal segments');
      }
    }
    return value;
  }

  function getAdapter(config) {
    if (!config || !config.backend || typeof config.backend.provider !== 'string') {
      throw new Error('Backend provider is missing from school configuration');
    }
    var provider = adapters[config.backend.provider];
    if (!provider) throw new Error('Unsupported backend provider: ' + config.backend.provider);
    return provider;
  }

  function register(provider, adapter) {
    var key = String(provider || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_-]{1,31}$/.test(key)) throw new Error('Invalid backend provider name');
    if (!adapter || typeof adapter.createClient !== 'function' ||
        typeof adapter.rest !== 'function' || typeof adapter.storage !== 'function' ||
        typeof adapter.functions !== 'function') {
      throw new Error('Backend adapter must implement createClient, rest, storage and functions');
    }
    if (adapters[key]) throw new Error('Backend provider is already registered: ' + key);
    adapters[key] = Object.freeze({
      createClient: adapter.createClient,
      rest: adapter.rest,
      storage: adapter.storage,
      functions: adapter.functions
    });
  }

  function createClient(config, sdk, options) {
    return getAdapter(config).createClient(config.backend, sdk, options || {});
  }
  function rest(config, path, init) {
    return getAdapter(config).rest(config.backend, normalizePath(path), init || {});
  }
  function storage(config, path, init) {
    return getAdapter(config).storage(config.backend, normalizePath(path), init || {});
  }
  function functions(config, path, init) {
    return getAdapter(config).functions(config.backend, normalizePath(path), init || {});
  }

  function supabaseRequest(backend, service, path, init) {
    if (typeof root.fetch !== 'function') throw new Error('Fetch API is unavailable');
    var base = String(backend.supabaseUrl || '').replace(/\/+$/, '') + '/';
    var prefix = service === 'rest' ? 'rest/v1/' : service === 'storage' ? 'storage/v1/' : 'functions/v1/';
    var url = new URL(prefix + path, base);
    var expectedOrigin = new URL(backend.supabaseUrl).origin;
    if (url.origin !== expectedOrigin || url.pathname.indexOf('/' + prefix) !== 0) {
      throw new Error('Backend request escaped the configured Supabase ' + service + ' endpoint');
    }
    var headers = new Headers(init.headers || {});
    if (!headers.has('apikey')) headers.set('apikey', backend.publishableKey);
    if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + backend.publishableKey);
    var request = {};
    Object.keys(init).forEach(function (key) { if (key !== 'headers') request[key] = init[key]; });
    request.headers = headers;
    return root.fetch(url.href, request);
  }

  register('supabase', {
    createClient: function (backend, sdk, options) {
      if (!sdk || typeof sdk.createClient !== 'function') {
        throw new Error('Supabase JavaScript client library is unavailable');
      }
      return sdk.createClient(backend.supabaseUrl, backend.publishableKey, options);
    },
    rest: function (backend, path, init) { return supabaseRequest(backend, 'rest', path, init); },
    storage: function (backend, path, init) { return supabaseRequest(backend, 'storage', path, init); },
    functions: function (backend, path, init) { return supabaseRequest(backend, 'functions', path, init); }
  });

  root.DASTYAR_BACKEND_API = Object.freeze({
    register: register,
    createClient: createClient,
    rest: rest,
    storage: storage,
    functions: functions,
    providers: function () { return Object.keys(adapters); }
  });
})(globalThis);
