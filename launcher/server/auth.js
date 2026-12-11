/**
 * Microsoft sign-in, ported from `packages/oneclient_auth/src/msa.rs`.
 *
 * The same device-code flow the desktop launcher uses, plus the Xbox Live and
 * Minecraft Services chain. It lives in the bridge because login.microsoftonline.com
 * does not send CORS headers, so a browser tab cannot perform the token exchange.
 */
import { MICROSOFT_CLIENT_ID } from "../src/args.js";

const AUTHORITY = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
const SCOPES = "XboxLive.SignIn XboxLive.offline_access";

async function postForm(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body),
  });
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "x-xbl-contract-version": "1" },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

export async function requestDeviceCode() {
  const { status, json } = await postForm(`${AUTHORITY}/devicecode`, {
    client_id: MICROSOFT_CLIENT_ID,
    scope: SCOPES,
  });

  if (status !== 200 || !json.device_code) {
    throw new Error(json.error_description ?? `Microsoft rejected the device code request (HTTP ${status})`);
  }

  return {
    deviceCode: json.device_code,
    userCode: json.user_code,
    verificationUri: json.verification_uri,
    expiresIn: json.expires_in,
    interval: json.interval ?? 5,
    message: json.message,
  };
}

/**
 * One poll of the device-code endpoint. Microsoft returns `authorization_pending`
 * until the user finishes signing in, so the browser keeps calling this.
 */
export async function pollDeviceCode(deviceCode) {
  const { status, json } = await postForm(`${AUTHORITY}/token`, {
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    client_id: MICROSOFT_CLIENT_ID,
    device_code: deviceCode,
  });

  if (json.error === "authorization_pending") return { pending: true };
  if (json.error === "slow_down") return { pending: true, slowDown: true };
  if (json.error) {
    return { error: json.error_description ?? json.error };
  }
  if (status !== 200 || !json.access_token) {
    return { error: `Microsoft returned HTTP ${status}` };
  }

  return { msaToken: json.access_token };
}

/** Exchange a Microsoft access token for a Minecraft profile and session. */
export async function completeLogin(msaToken) {
  const steps = [];

  const xbl = await postJson("https://user.auth.xboxlive.com/user/authenticate", {
    Properties: {
      AuthMethod: "RPS",
      SiteName: "user.auth.xboxlive.com",
      RpsTicket: msaToken,
    },
    RelyingParty: "http://auth.xboxlive.com",
    TokenType: "JWT",
  });
  if (!xbl.json.Token) {
    throw new Error(xbl.json.XErr ? `Xbox Live rejected the sign-in (${xbl.json.XErr})` : "Xbox Live sign-in failed");
  }
  steps.push({ step: "Xbox Live user token", ok: true });

  const xsts = await postJson("https://xsts.auth.xboxlive.com/xsts/authorize", {
    Properties: { SandboxId: "RETAIL", UserTokens: [xbl.json.Token] },
    RelyingParty: "rp://api.minecraftservices.com/",
    TokenType: "JWT",
  });
  if (!xsts.json.Token) {
    const reason = xsts.json.XErr === 2148916233
      ? "This Microsoft account has no Xbox profile yet: sign in once at xbox.com, then try again."
      : xsts.json.XErr === 2148916238
        ? "This account is a child account and needs a family group before it can play."
        : `Xbox XSTS authorization failed${xsts.json.XErr ? ` (${xsts.json.XErr})` : ""}`;
    throw new Error(reason);
  }
  steps.push({ step: "XSTS authorization", ok: true });

  const uhs = xsts.json.DisplayClaims?.xui?.[0]?.uhs ?? xbl.json.DisplayClaims?.xui?.[0]?.uhs;
  if (!uhs) throw new Error("Xbox did not return a user hash");

  const login = await postJson("https://api.minecraftservices.com/authentication/login_with_xbox", {
    identityToken: `XBL3.0 x=${uhs};${xsts.json.Token}`,
  });
  if (!login.json.access_token) {
    throw new Error("Minecraft Services refused the session");
  }
  steps.push({ step: "Minecraft access token", ok: true });

  const entitlementsResponse = await fetch("https://api.minecraftservices.com/entitlements/mcstore", {
    headers: { Authorization: `Bearer ${login.json.access_token}`, Accept: "application/json" },
  });
  const entitlements = await entitlementsResponse.json().catch(() => ({}));
  const owns = (entitlements.items ?? []).some((item) =>
    String(item.name ?? "").includes("minecraft"),
  );
  const profileResponse = await fetch("https://api.minecraftservices.com/minecraft/profile", {
    headers: { Authorization: `Bearer ${login.json.access_token}`, Accept: "application/json" },
  });

  if (!profileResponse.ok) {
    throw new Error(
      owns
        ? "Minecraft Services would not return a profile for this account."
        : "This account does not own Minecraft: Java Edition.",
    );
  }

  const profile = await profileResponse.json();
  steps.push({ step: "Minecraft profile", ok: true });

  return {
    session: {
      accessToken: login.json.access_token,
      uuid: profile.id,
      username: profile.name,
      userType: "msa",
      xuid: profile.xuid ?? "0",
      expiresAt: Date.now() + Number(login.json.expires_in ?? 86400) * 1000,
      owns,
      steps,
    },
  };
}
