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
    if (!value || /^https?:\/\//i.test(value) || value.indexOf('\\\\') >= 0) {
      throw new Error('Backend REST path must be a non-empty relative path');
    }
    value = value.replace(/^\/+/, '');
    var pathname = value.split(/[?#]/, 1)[0];
    var segments = pathname.split('/');
    for (var i = 0; i < segments.length; i += 1) {
      var decoded;
      try { decoded = decodeURIComponent(segments[i]); }
      catch (_) { throw new Error('Backend REST path contains invalid percent encoding'); }
      if (decoded === '.' || decoded === '..' || decoded.indexOf('/') >= 0 || decoded.indexOf('\\\\') >= 0) {
        throw new Error('Backend REST path cannot traverse parent paths');
      }
    }
    return value;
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

  function rest(config, path, init) {
    return getAdapter(config).request(config.backend, normalizePath(path), init || {});
  }

  register('supabase', {
    createClient: function (backend, sdk, options) {
      if (!sdk || typeof sdk.createClient !== 'function') {
        throw new Error('Supabase JavaScript client library is unavailable');
      }
      return sdk.createClient(backend.supabaseUrl, backend.publishableKey, options);
    },
    request: function (backend, path, init) {
      if (typeof root.fetch !== 'function') throw new Error('Fetch API is unavailable');
      var base = String(backend.supabaseUrl).replace(/\/+$/, '') + '/rest/v1/';
      var url = new URL(path, base);
      var expectedOrigin = new URL(backend.supabaseUrl).origin;
      if (url.origin !== expectedOrigin || url.pathname.indexOf('/rest/v1/') !== 0) {
        throw new Error('Backend REST request escaped the configured Supabase REST endpoint');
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
    providers: function () { return Object.keys(adapters); }
  });
})(globalThis);
