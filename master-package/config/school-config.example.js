// Copy this file to school-config.js and replace every placeholder.
// This is a template only. Copy it to the deployment root as school-config.js and replace every placeholder.
// Never put a Supabase service_role/secret key in this file.
(function (root) {
root.DASTYAR_SCHOOL_CONFIG = Object.freeze({
  schemaVersion: 1,
  school: {
    id: "replace-with-unique-school-id",
    displayName: "نام مدرسه جدید",
    principalDisplayName: "",
    academicYear: "1405-1406"
  },
  deployment: {
    mode: "dedicated",
    origin: "https://YOUR-OWNER.github.io",
    basePath: "/YOUR-REPOSITORY/"
  },
  backend: {
    provider: "supabase",
    supabaseUrl: "https://YOUR-PROJECT.supabase.co",
    publishableKey: "YOUR_SUPABASE_PUBLISHABLE_KEY"
  },
  storage: {
    namespace: "replace-with-unique-school-id",
    preserveLegacyNames: false
  },
  pwa: {
    name: "دستیار مدرسه و معلم",
    shortName: "دستیار مدرسه",
    description: "سامانه آموزشی مدرسه",
    themeColor: "#1565C0"
  }
});
})(typeof self !== 'undefined' ? self : globalThis);
