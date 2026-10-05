// server/utils/google.js
// Google sign-in via the standard OAuth 2.0 authorization-code flow.
// No SDK needed — two fetch calls.

const { baseUrl } = require("./config");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

const configured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

/** Must match, character for character, a redirect URI in Google Cloud Console. */
const redirectUri = (req) => process.env.GOOGLE_REDIRECT_URI || `${baseUrl(req)}/api/auth/google/callback`;

function authUrl(state, req) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

async function profileFromCode(code, req) {
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(req),
      grant_type: "authorization_code",
    }),
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.access_token) {
    const err = new Error(tokens.error_description || tokens.error || "Google token exchange failed");
    err.code = tokens.error || "token_exchange_failed"; // e.g. redirect_uri_mismatch, invalid_client
    throw err;
  }

  const profileRes = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = await profileRes.json().catch(() => ({}));
  if (!profileRes.ok || !profile.sub) throw new Error("Couldn't read the Google profile");
  return profile; // { sub, email, email_verified, name, ... }
}

module.exports = { configured, redirectUri, authUrl, profileFromCode };
