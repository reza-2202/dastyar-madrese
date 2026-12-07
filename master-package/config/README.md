# School configuration runtime

This is the first executable building block for school-neutral deployments.

## Files
- `runtime/school-config-runtime.js`: browser-safe validator and accessor for the generated `window.DASTYAR_SCHOOL_CONFIG` object.
- `runtime/backend-provider-runtime.js`: provider boundary for Supabase client construction and REST transport; additional Supabase REST/Storage/Functions call sites in the inherited app still need to be moved behind this adapter.
- `tests/school-config-runtime.test.mjs`: dependency-free Node.js tests.

## Contract
The generated config must use schema version 1 and contain school identity, deployment origin/base path, backend public connection details, local storage namespace, and PWA branding. Copy the example file to the deployment root as `school-config.js`; both the main app and parent portal load it before their application code. The storage namespace must exactly match the immutable school ID.

Only a Supabase publishable/anon key may be shipped to a browser. Service-role keys, secret keys, passwords, and private credentials are rejected. Unknown properties are rejected so credentials cannot be added accidentally.

## Run tests
From the repository root:

```sh
node --test master-package/tests/school-config-runtime.test.mjs
```

## Integration status
The runtime is now loaded by the main app and parent portal, and its activation scopes localStorage, sessionStorage and IndexedDB names to the immutable school ID unless `preserveLegacyNames` is explicitly enabled for a legacy deployment. The service worker imports the same config/runtime and scopes its cache and shared-inbox database. PWA manifest and all remaining school-specific identity, roster, asset path, and server-function settings still require the release-generation phase. Do not deploy this work branch to the production school.


## Generate school-specific PWA metadata

After placing the reviewed public `school-config.js` at the deployment root, run:

```sh
node master-package/tools/generate-deployment-metadata.mjs
```

This generates the school's manifest identity, install name, icon URLs, share-target URL, and version-check URL from the same configuration. It does not publish or deploy anything.


The school academic year must be two consecutive four-digit years (Latin or Persian digits). The app formats it for reports and derives the following year for the rollover tool. School and principal display names are plain text only; markup/control characters are rejected.


## Generate a school configuration without editing application code

1. Copy `config/deployment.env.example` into the deployment environment.
2. Replace the sample school ID, name, academic year, deployment mode, GitHub Pages origin/base path, Supabase URL and publishable key.
3. Set the values as environment variables (for GitHub Actions, use repository/environment Variables and Secrets; the publishable key is public by design, but do not use a service-role or secret key).
4. From the repository root, run:

```sh
node master-package/tools/generate-school-config.mjs
```

The generator validates the result with the same runtime used by the app, then creates the root `school-config.js`. It refuses to overwrite an existing file unless `--force` is explicitly supplied. It never reads a service-role environment variable and never prints the publishable key.

Supported deployment modes are `dedicated`, `shared`, and `hybrid`. Selecting a mode does not itself make shared tenancy safe; shared/hybrid remain blocked until the tenant-isolation design and auth prerequisites are implemented and tested.


### Browser storage isolation detail

The school runtime applies the immutable school namespace to both `localStorage` and `sessionStorage`, including `clear()`, `key()` and `length`, and namespaces IndexedDB database names. This is a client-side collision-prevention measure only; it is not a security boundary and does not replace server-side tenant authorization or RLS.


### Immutable runtime configuration

After validation, the runtime deeply freezes the school configuration object and each nested section. The school ID, deployment target, backend endpoint, storage namespace and PWA identity therefore cannot be changed accidentally by later application code. This is a client-side integrity safeguard, not an authorization boundary; server-side tenant verification and RLS remain mandatory.


### Rejecting foreign browser-storage namespaces

For newly namespaced school deployments, the runtime rejects explicit Web Storage keys and IndexedDB database names already carrying another school's `dastyar-<school-id>--` prefix. It does not silently re-prefix those names. This helps prevent an imported or manually constructed identifier from addressing a different school's browser namespace. It does not identify legacy unnamespaced backup files; the backup/restore workflow must separately validate the immutable school ID embedded in backup metadata.
