# Master package release preflight

This is a read-only release gate. It does not modify the application or contact Supabase.

Run it from the root of a generated school package:

```sh
node master-package/tools/master-preflight.mjs
```

The check is expected to **fail against the current school-one source snapshot**. That is intentional: it detects embedded student rosters, school-one backend settings, hard-coded deployment paths, and broad service-worker cache deletion. A failure is not a request to bypass the check. Fix the source/build pipeline, then rerun the gate before producing a distributable ZIP.

This is a static preflight, not a substitute for browser regression tests or a clean Supabase deployment test.
