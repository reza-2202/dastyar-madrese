/* Dastyar backend-provider boundary.
 * Existing application code may continue using a Supabase-compatible SDK
 * while REST, Storage and Edge Function transport stay provider-neutral.
 * Only browser-safe public configuration is accepted here.
 */
(function (root) {
  'use strict';
  var adapters = Object.create(null);

  function normalizePath(path, allowQuery) {
    var value = String(path || '').trim();
    if (!value || /^https?:\/\//i.test(value) || value.indexOf('\\') >= 0 || value.indexOf('#') >= 0) {
      throw new Error('Backend path must be a non-empty relative path without fragments');
    }
    var query = '';
    var queryIndex = value.indexOf('?');
    if (queryIndex >= 0) {
      if (!allowQuery) throw new Error('Query strings are not allowed for this backend service path');
      query = value.slice(queryIndex);
      value = value.slice(0, queryIndex);
    }
    value = value.replace(/^\/+/, '');
    var segments = value.split('/');
    for (var i = 0; i < segments.length; i += 1) {
      var decoded;
      try { decoded = decodeURIComponent(segments[i]); }
      catch (_) { throw new Error('Backend path contains invalid percent encoding'); }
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
    var adapter = adapters[config.backend.provider];
    if (!adapter) throw new Error('Unsupported backend provider: ' + config.backend.provider);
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
    if (['rest', 'storage', 'functions'].indexOf(service) < 0) {
      throw new Error('Unsupported backend service: ' + service);
    }
    return getAdapter(config).request(config.backend, service, normalizePath(path, service === 'rest'), init || {});
  }

  function rest(config, path, init) { return request(config, 'rest', path, init); }
  function storage(config, path, init) { return request(config, 'storage', path, init); }
  function functions(config, path, init) { return request(config, 'functions', path, init); }

  function supabaseRequest(backend, service, path, init) {
    if (typeof root.fetch !== 'function') throw new Error('Fetch API is unavailable');
    var origin = new URL(backend.supabaseUrl);
    if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.search || origin.hash) {
      throw new Error('Supabase URL must be an HTTPS project origin');
    }
    var prefix = service === 'rest' ? 'rest/v1/' : service === 'storage' ? 'storage/v1/' : 'functions/v1/';
    var url = new URL(prefix + path, origin.origin + '/');
    if (url.origin !== origin.origin || url.pathname.indexOf('/' + prefix) !== 0) {
      throw new Error('Backend request escaped the configured Supabase ' + service + ' endpoint');
    }
    var headers = new Headers(init.headers || {});
    if (!headers.has('apikey')) headers.set('apikey', backend.publishableKey);
    if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + backend.publishableKey);
    var requestInit = {};
    Object.keys(init).forEach(function (key) { if (key !== 'headers') requestInit[key] = init[key]; });
    requestInit.headers = headers;
    return root.fetch(url.href, requestInit);
  }

  register('supabase', {
    createClient: function (backend, sdk, options) {
      if (!sdk || typeof sdk.createClient !== 'function') {
        throw new Error('Supabase JavaScript client library is unavailable');
      }
      return sdk.createClient(backend.supabaseUrl, backend.publishableKey, options);
    },
    request: function (backend, service, path, init) {
      return supabaseRequest(backend, service, path, init);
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
