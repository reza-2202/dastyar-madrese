/* Dastyar backend-provider boundary.
 * Existing application code may continue using the Supabase-compatible client
 * surface while provider-specific construction and REST transport live here.
 * Only browser-safe public configuration is accepted.
 */
(function (root) {
  'use strict';
  var adapters = Object.create(null);

  function normalizePath(path) {
    var value = String(path || '').trim();
    if (!value || /^https?:\/\//i.test(value) || value.indexOf('\\') >= 0 || value.indexOf('#') >= 0) {
      throw new Error('Backend path must be a non-empty relative path without fragments');
    }
    value = value.replace(/^\/+/, '');
    var pathname = value.split(/[?#]/, 1)[0];
    var segments = pathname.split('/');
    for (var i = 0; i < segments.length; i += 1) {
      var decoded;
      try { decoded = decodeURIComponent(segments[i]); }
      catch (_) { throw new Error('Backend REST path contains invalid percent encoding'); }
      if (decoded === '.' || decoded === '..' || decoded.indexOf('/') >= 0 || decoded.indexOf('\\') >= 0) {
        throw new Error('Backend path traversal is not allowed');
      }
    }
    return value + query;
  }

  function getAdapter(config) {
    if (!config || !config.backend || typeof config.backend.provider !== 'string') {
      throw new Error('Backend provider is missing from school configuration');
    }
    var provider = config.backend.provider;
    var adapter = adapters[provider];
    if (!adapter) throw new Error('Unsupported backend provider: ' + provider);
    return adapter;
  }

  function register(provider, adapter) {
    var key = String(provider || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_-]{1,31}$/.test(key)) throw new Error('Invalid backend provider name');
    if (!adapter || typeof adapter.createClient !== 'function' || typeof adapter.request !== 'function') {
      throw new Error('Backend adapter must implement createClient and request');
    }
    if (adapters[key]) throw new Error('Backend provider is already registered: ' + key);
    adapters[key] = Object.freeze({ createClient: adapter.createClient, request: adapter.request });
  }

  function createClient(config, sdk, options) {
    return getAdapter(config).createClient(config.backend, sdk, options || {});
  }

  function request(config, service, path, init) {
    var adapter = getAdapter(config);
    var allowed = ['rest', 'storage', 'functions'];
    if (allowed.indexOf(service) < 0) throw new Error('Unsupported backend service: ' + service);
    return adapter.request(config.backend, service, normalizePath(path, true), init || {});
  }

  function rest(config, path, init) { return request(config, 'rest', path, init); }
  function storage(config, path, init) { return request(config, 'storage', path, init); }
  function functions(config, path, init) { return request(config, 'functions', path, init); }

  register('supabase', {
    createClient: function (backend, sdk, options) {
      if (!sdk || typeof sdk.createClient !== 'function') {
        throw new Error('Supabase SDK library is unavailable');
      }
      return sdk.createClient(backend.supabaseUrl, backend.publishableKey, options);
    },
    request: function (backend, service, path, init) {
      if (typeof root.fetch !== 'function') throw new Error('Fetch API is unavailable');
      var prefixes = { rest: '/rest/v1/', storage: '/storage/v1/', functions: '/functions/v1/' };
      var prefix = prefixes[service];
      if (!prefix) throw new Error('Unsupported Supabase service: ' + service);
      var baseUrl = String(backend.supabaseUrl).replace(/\/+$/, '');
      var url = new URL(prefix + path, baseUrl + '/');
      var expectedOrigin = new URL(baseUrl).origin;
      if (url.origin !== expectedOrigin || url.pathname.indexOf(prefix) !== 0) {
        throw new Error('Backend request escaped the configured Supabase service endpoint');
      }
      var headers = new Headers(init.headers || {});
      if (!headers.has('apikey')) headers.set('apikey', backend.publishableKey);
      if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + backend.publishableKey);
      var request = {};
      Object.keys(init).forEach(function (key) { if (key !== 'headers') request[key] = init[key]; });
      request.headers = headers;
      return root.fetch(url.href, request);
    }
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
