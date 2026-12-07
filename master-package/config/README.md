# School configuration runtime

This is the first executable building block for school-neutral deployments.

## Files
- `runtime/school-config-runtime.js`: browser-safe validator and accessor for the generated `window.DASTYAR_SCHOOL_CONFIG` object.
- `tests/school-config-runtime.test.mjs`: dependency-free Node.js tests.

## Contract
The generated config must use schema version 1 and contain school identity, deployment origin/base path, backend public connection details, local storage namespace, and PWA branding. The storage namespace must exactly match the immutable school ID.

Only a Supabase publishable/anon key may be shipped to a browser. Service-role keys, secret keys, passwords, and private credentials are rejected. Unknown properties are rejected so credentials cannot be added accidentally.

## Run tests
From the repository root:

```sh
node --test master-package/tests/school-config-runtime.test.mjs
```

## Integration status
This runtime is deliberately not yet injected into the live app HTML. The next integration step must first route the existing Supabase URL/key, school identity, IndexedDB/localStorage names, parent portal and service worker through one validated config. Do not copy the generated config into the production school deployment until the migration and browser regression tests are complete.
