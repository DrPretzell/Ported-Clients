/**
 * OneClient Plus social REST client, ported from `packages/oneclient_polyplus`.
 *
 * Friends need a Minecraft session: the launcher joins a Mojang session server
 * id for this player, then trades it for a short-lived Plus bearer token. The
 * browser cannot do that exchange because `plus.polyfrost.org` and Mojang do not
 * send CORS headers, so it runs here in the bridge. Tokens stay in this process.
 *
 * This client covers the REST roster only (friends and requests). The native app
 * also opens a websocket for chat, groups and live presence; the browser polls
 * the REST list instead and does not open that socket.
 */

const PLUS_BASE_URL = "https://plus.polyfrost.org";
const MOJANG_JOIN_URL = "https://sessionserver.mojang.com/session/minecraft/join";
const MAX_PAGE_SIZE = 100;
const MAX_PAGES = 20;
const TOKEN_LIFETIME_MS = 100 * 60_000;

function randomServerId() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timeoutSignal() {
  try {
    return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(20_000)
      : undefined;
  } catch {
    return undefined;
  }
}

function keyFor(uuid) {
  return String(uuid ?? "").replace(/-/g, "").toLowerCase();
}

async function responseError(response, fallback) {
  let detail = "";
  try {
    const data = await response.clone().json();
    const value = data?.error ?? data?.message;
    if (typeof value === "string") detail = value;
    else if (typeof value?.message === "string") detail = value.message;
  } catch {
    detail = await response.clone().text().catch(() => "");
  }
  const error = new Error(detail.trim() || `${fallback} (HTTP ${response.status})`);
  error.status = response.status;
  return error;
}

export function createPlusClient({
  baseUrl = PLUS_BASE_URL,
  joinUrl = MOJANG_JOIN_URL,
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  const root = baseUrl.replace(/\/$/, "");
  let token = null;
  let tokenAt = 0;
  let tokenUuid = null;
  let tokenName = "";
  let authInFlight = null;

  function reset() {
    token = null;
    tokenAt = 0;
    tokenUuid = null;
    tokenName = "";
  }

  async function login(account) {
    if (!account?.accessToken || !account?.uuid || !account?.username) {
      throw new Error("Sign in with a Microsoft account before using Friends.");
    }

    const serverId = randomServerId();
    const join = await fetchImpl(joinUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        accessToken: account.accessToken,
        selectedProfile: String(account.uuid).replace(/-/g, ""),
        serverId,
      }),
      signal: timeoutSignal(),
    });

    if (!join.ok) {
      if (join.status === 403) {
        throw new Error("Minecraft rejected this session. Sign in again, then retry Friends.");
      }
      throw await responseError(join, "Minecraft session join failed");
    }

    const url = new URL(`${root}/account/login`);
    url.searchParams.set("username", account.username);
    url.searchParams.set("server_id", serverId);
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers: { Accept: "application/json" },
      signal: timeoutSignal(),
    });

    if (response.status === 503) {
      throw new Error("OneClient Plus sign-in is rate limited. Wait a minute, then try again.");
    }
    if (!response.ok) {
      throw await responseError(response, "OneClient Plus sign-in failed");
    }

    const data = await response.json().catch(() => ({}));
    if (!data?.token) throw new Error("OneClient Plus did not return a session token.");

    token = String(data.token);
    tokenAt = now();
    tokenUuid = account.uuid;
    tokenName = account.username;
  }

  async function refreshToken(account) {
    if (!token) throw new Error("No OneClient Plus token to refresh.");
    const response = await fetchImpl(`${root}/account/refresh`, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: timeoutSignal(),
    });
    if (!response.ok) throw await responseError(response, "OneClient Plus token refresh failed");
    const data = await response.json().catch(() => ({}));
    if (!data?.token) throw new Error("OneClient Plus did not return a refreshed token.");
    token = String(data.token);
    tokenAt = now();
    tokenUuid = account.uuid;
    tokenName = account.username;
  }

  async function renew(account) {
    // One auth exchange per client at a time. A roster refresh fan-out that
    // crosses the 100-minute token boundary must not run three Mojang joins.
    if (authInFlight) return authInFlight;
    authInFlight = (async () => {
      if (token && tokenUuid === account.uuid) {
        try {
          await refreshToken(account);
          return;
        } catch (error) {
          // A rejected refresh is expected after a long pause; a network or
          // server error is not, and retrying the Mojang flow would hide it.
          if (!(error?.status >= 400 && error?.status < 500)) throw error;
        }
      }
      reset();
      await login(account);
    })().finally(() => {
      authInFlight = null;
    });
    return authInFlight;
  }

  async function ensure(account) {
    if (token && tokenUuid === account.uuid && now() - tokenAt < TOKEN_LIFETIME_MS) return;
    await renew(account);
  }

  async function request(account, path, { method = "GET", body, retry = true } = {}) {
    await ensure(account);
    const response = await fetchImpl(`${root}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: timeoutSignal(),
    });

    if (response.status === 401 && retry) {
      // The refresh endpoint is cheaper than a Mojang join and is what the
      // native client tries first. A stale token can still be refreshed.
      await renew(account);
      return request(account, path, { method, body, retry: false });
    }
    if (!response.ok) throw await responseError(response, "OneClient Plus request failed");
    if (response.status === 204) return null;
    return response.json().catch(() => null);
  }

  async function paged(account, path) {
    const items = [];
    let cursor = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL(`${root}${path}`);
      url.searchParams.set("limit", String(MAX_PAGE_SIZE));
      if (cursor) url.searchParams.set("cursor", cursor);
      const data = await request(account, `${url.pathname}${url.search}`);
      if (!Array.isArray(data?.items)) break;
      items.push(...data.items);
      if (!data.cursor) break;
      cursor = String(data.cursor);
    }
    return items;
  }

  async function resolve(account, ids) {
    const names = new Map();
    // The native client serializes `Uuid` as the canonical hyphenated string.
    // Keep that form on the wire; normalize only the lookup key.
    const canonical = new Map();
    for (const id of ids) {
      const text = String(id ?? "");
      const key = keyFor(text);
      if (key && !canonical.has(key)) canonical.set(key, text);
    }
    const unique = [...canonical.values()];
    for (let start = 0; start < unique.length; start += MAX_PAGE_SIZE) {
      const chunk = unique.slice(start, start + MAX_PAGE_SIZE);
      const data = await request(account, "/players/resolve", {
        method: "POST",
        body: { ids: chunk },
      });
      for (const player of data?.players ?? []) {
        if (player?.id && player?.username) names.set(keyFor(player.id), String(player.username));
      }
    }
    return names;
  }

  async function friends(account) {
    const list = await paged(account, "/v1/social/friends");
    const names = await resolve(account, list.map((friend) => friend.player));
    return list.map((friend) => ({
      player: friend.player,
      username: names.get(keyFor(friend.player)) ?? String(friend.player).slice(0, 8),
      online: Boolean(friend.online),
      kind: friend.kind === "best_friend" ? "best_friend" : "friend",
      since: friend.since,
    }));
  }

  async function requests(account) {
    const [incoming, outgoing] = await Promise.all([
      paged(account, "/v1/social/requests/incoming"),
      paged(account, "/v1/social/requests/outgoing"),
    ]);
    const names = await resolve(account, [...incoming, ...outgoing].map((item) => item.player));
    const shape = (item) => ({
      id: Number(item.id),
      player: item.player,
      username: names.get(keyFor(item.player)) ?? String(item.player).slice(0, 8),
      createdAt: item.created_at,
    });
    return { incoming: incoming.map(shape), outgoing: outgoing.map(shape) };
  }

  async function sendRequest(account, username) {
    let player;
    try {
      player = await request(account, `/players/by-username/${encodeURIComponent(username)}`);
    } catch (error) {
      if (error?.status === 404) throw new Error(`No OneClient Plus player named ${username}.`);
      throw error;
    }
    if (!player?.id) throw new Error(`No OneClient Plus player named ${username}.`);
    const sent = await request(account, `/social/requests/${encodeURIComponent(player.id)}`, {
      method: "POST",
    });
    return sent?.id
      ? { id: Number(sent.id), player: sent.player ?? player.id, username }
      : null;
  }

  async function respond(account, requestId, action) {
    if (action !== "accept" && action !== "decline") {
      throw new Error("Unknown friend request action.");
    }
    await request(account, `/social/requests/${requestId}/${action}`, { method: "POST" });
  }

  return {
    async connect(account) {
      await login(account);
      return { connected: true, username: tokenName };
    },
    disconnect() {
      reset();
      return { connected: false };
    },
    status() {
      return token ? { connected: true, username: tokenName } : { connected: false };
    },
    friends,
    requests,
    sendRequest,
    respond,
  };
}
