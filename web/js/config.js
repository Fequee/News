// App configuration. These keys are PUBLIC by design (they ship to every browser),
// so only put "anon"/public keys here, never secret ones.
window.APP_CONFIG = {
  // Supabase project for the shared comment forum (see supabase/schema.sql).
  // Leave empty to run in "local mode": comments are saved only on this device.
  SUPABASE_URL: "",        // e.g. "https://abcd1234.supabase.co"
  SUPABASE_ANON_KEY: "",   // Project Settings -> API -> anon public key

  // GIPHY API key for the GIF picker (https://developers.giphy.com -> Create an App -> API).
  // Leave empty and the GIF button explains how to enable it; emoji stickers still work.
  GIPHY_API_KEY: "",

  // Content rating for GIFs: "g", "pg", "pg-13" or "r".
  GIPHY_RATING: "pg-13",
};
