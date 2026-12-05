/**
 * Client-safe Composio constants (no directory JSON), so the report view can
 * render the snippet in the browser.
 */

/** Callback URL a developer registers with the provider when using their own OAuth app through Composio. */
export const COMPOSIO_REDIRECT_URI = "https://backend.composio.dev/api/v3/toolkits/auth/callback";

export function composioSnippet(slug: string | null, appName: string): string {
  const toolkit = (slug ?? appName).toLowerCase().replace(/[^a-z0-9_]/g, "");
  return `import { Composio } from "@composio/core";

const composio = new Composio(); // reads COMPOSIO_API_KEY

// Point Composio at YOUR ${appName} OAuth app instead of a shared one.
const authConfig = await composio.authConfigs.create("${toolkit}", {
  type: "use_custom_auth",
  authScheme: "OAUTH2",
  name: "${appName} (our app)",
  credentials: {
    client_id: process.env.${toolkit.toUpperCase()}_CLIENT_ID,
    client_secret: process.env.${toolkit.toUpperCase()}_CLIENT_SECRET,
    oauth_redirect_uri: "${COMPOSIO_REDIRECT_URI}",
  },
});`;
}
