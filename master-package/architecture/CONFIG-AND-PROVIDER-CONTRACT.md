# School configuration and provider contract (design specification)

**Status: specification only. It is not wired into the live app yet.**

One generated configuration must be consumed by the main app, parent portal, service worker, manifest, and Edge Functions. Do not maintain separate school identity values in each file.

## Required per-school configuration

```js
window.DASTYAR_SCHOOL_CONFIG = Object.freeze({
  schemaVersion: 1,
  school: {
    id: "replace-with-unique-school-id",
    displayName: "نام مدرسه",
    principalDisplayName: "",
    academicYear: "1405-1406"
  },
  deployment: {
    mode: "dedicated", // dedicated | shared | hybrid
    origin: "https://OWNER.github.io",
    basePath: "/REPOSITORY/",
    appUrl: "https://OWNER.github.io/REPOSITORY/",
    parentPortalFile: "parents.html",
    serviceWorkerFile: "sw.js"
  },
  backend: {
    provider: "supabase",
    supabaseUrl: "https://PROJECT.supabase.co",
    supabasePublishableKey: "sb_publishable_REPLACE_ME"
  },
  storage: {
    // Existing school one must keep its legacy values.
    namespace: "unique-school-id",
    preserveLegacySchoolOneStorage: false
  },
  pwa: {
    name: "نام برنامه مدرسه",
    shortName: "دستیار مدرسه",
    description: "سامانه آموزشی مدرسه",
    themeColor: "#1565C0"
  }
});
```

The example values above are placeholders. A generated school deployment must validate that the origin, base path, school ID, Supabase URL, and publishable key are supplied and mutually consistent. The `service_role` key, database password, JWT secret, and any private API key are forbidden in this client configuration.

## Storage identity contract

The generator must derive deterministic names from the school namespace for:
- all localStorage keys (including dynamically suffixed keys);
- the main offline IndexedDB database and its queues/cache;
- shared inbox IndexedDB;
- document archive IndexedDB;
- parent portal file-package IndexedDB;
- service-worker cache names.

Compatibility exception: the existing school-one deployment must keep the current localStorage keys and IndexedDB database names. Its configuration must explicitly select legacy preservation. New schools must use isolated names. No automatic data deletion is allowed.

## Backend provider boundary

The first provider remains the existing Supabase-compatible implementation. The application-facing contract should expose operations, not provider-specific URLs:

- `select(table, filters, options)`
- `insert(table, rows, options)`
- `update(table, patch, filters, options)`
- `delete(table, filters, options)`
- `rpc(name, args)`
- `upload(bucket, path, file, options)`
- `download(bucket, path, options)`
- `subscribe(channel, handlers)`
- `getConnectivityState()`

The adapter must preserve the existing offline queue, delta/cache policy, retry/backoff, tombstone behavior, and teacher-to-manager synchronization. This interface is an architectural seam, not permission to rewrite all database calls at once. Introduce it incrementally and prove behavioral parity before switching call sites.

## Future subscription-management extension (not active)

The master architecture may later support an owner-controlled licensing service with per-school ID, plan, expiry, status, and allowed deployment origins. This is not to be implemented or enabled in the current package phase. It must never delete, encrypt, or block access to a school's local records when a subscription expires. Any future expiry policy must define an offline grace period and preserve data export/backup access.

## Build and release invariants

- One config is the source of truth for every school-specific URL and identity.
- Main app and parent portal use the same config.
- The service worker only manages caches within its own deployment and never deletes another school's cache.
- A clean package is assembled from an allow-list; never ZIP the whole school-one repository.
- No school records, old backups, local exports, passwords, private credentials, or service-role key are included.
- A generated package is not releasable until clean Supabase installation and browser regression tests pass.
