import { describe, expect, test } from "bun:test";
import { createPlusClient } from "../../server/plus.js";

const UUID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACCOUNT = {
  accessToken: "minecraft-token",
  uuid: UUID_A,
  username: "Passmoon",
};

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OneClient Plus client", () => {
  test("joins the Mojang session and logs in with the Plus token", async () => {
    const calls = [];
    const client = createPlusClient({
      fetchImpl: async (url, init = {}) => {
        calls.push({ url: String(url), init });
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") {
          return new Response(null, { status: 204 });
        }
        if (parsed.pathname === "/account/login") {
          return json({ token: "plus-token" });
        }
        throw new Error(`unexpected ${parsed.pathname}`);
      },
    });

    const status = await client.connect(ACCOUNT);
    expect(status).toEqual({ connected: true, username: "Passmoon" });

    const join = calls.find((call) => call.url.includes("sessionserver.mojang.com"));
    const joinBody = JSON.parse(join.init.body);
    expect(joinBody.accessToken).toBe("minecraft-token");
    expect(joinBody.selectedProfile).toBe("aaaaaaaaaaaa4aaa8aaaaaaaaaaaaaaa");
    expect(joinBody.serverId).toMatch(/^[0-9a-f]{40}$/);

    const login = calls.find((call) => new URL(call.url).pathname === "/account/login");
    const loginUrl = new URL(login.url);
    expect(loginUrl.searchParams.get("username")).toBe("Passmoon");
    expect(loginUrl.searchParams.get("server_id")).toBe(joinBody.serverId);
    expect(login.init.headers.Authorization).toBeUndefined();
  });

  test("follows cursor pages and resolves friend names", async () => {
    const friendPages = [
      {
        items: [{ player: UUID_A, kind: "friend", since: "2026-01-01T00:00:00Z", online: true }],
        cursor: "next",
      },
      {
        items: [{ player: UUID_B, kind: "best_friend", since: "2026-02-01T00:00:00Z", online: false }],
        cursor: null,
      },
    ];
    let friendCalls = 0;

    const client = createPlusClient({
      fetchImpl: async (url, init = {}) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") return new Response(null, { status: 204 });
        if (parsed.pathname === "/account/login") return json({ token: "plus-token" });
        if (parsed.pathname === "/v1/social/friends") {
          const page = friendPages[friendCalls++];
          expect(parsed.searchParams.get("limit")).toBe("100");
          if (friendCalls === 2) expect(parsed.searchParams.get("cursor")).toBe("next");
          return json(page);
        }
        if (parsed.pathname === "/players/resolve") {
          expect(init.method).toBe("POST");
          // The native client sends canonical hyphenated UUIDs, not 32-hex.
          expect(JSON.parse(init.body).ids.sort()).toEqual([UUID_A, UUID_B].sort());
          return json({
            players: [
              { id: UUID_A, username: "Passmoon" },
              { id: UUID_B, username: "Friend" },
            ],
          });
        }
        throw new Error(`unexpected ${parsed.pathname}`);
      },
    });

    await client.connect(ACCOUNT);
    const friends = await client.friends(ACCOUNT);
    expect(friends).toHaveLength(2);
    expect(friends[0]).toMatchObject({ username: "Passmoon", online: true, kind: "friend" });
    expect(friends[1]).toMatchObject({ username: "Friend", online: false, kind: "best_friend" });
    expect(friendCalls).toBe(2);
  });

  test("refreshes an expired bearer token instead of joining again", async () => {
    let friendAuthorizations = [];
    const client = createPlusClient({
      fetchImpl: async (url, init = {}) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") return new Response(null, { status: 204 });
        if (parsed.pathname === "/account/login") return json({ token: "old-token" });
        if (parsed.pathname === "/v1/social/friends") {
          friendAuthorizations.push(init.headers.Authorization);
          if (friendAuthorizations.length === 1) return json({ error: "expired" }, 401);
          return json({ items: [], cursor: null });
        }
        if (parsed.pathname === "/account/refresh") {
          expect(init.headers.Authorization).toBe("Bearer old-token");
          return json({ token: "new-token" });
        }
        throw new Error(`unexpected ${parsed.pathname}`);
      },
    });

    await client.connect(ACCOUNT);
    expect(await client.friends(ACCOUNT)).toEqual([]);
    expect(friendAuthorizations).toEqual(["Bearer old-token", "Bearer new-token"]);
  });

  test("resolves a username and sends a friend request", async () => {
    const paths = [];
    const client = createPlusClient({
      fetchImpl: async (url, init = {}) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") return new Response(null, { status: 204 });
        if (parsed.pathname === "/account/login") return json({ token: "plus-token" });
        paths.push(parsed.pathname);
        if (parsed.pathname === "/players/by-username/Friend") {
          return json({ id: UUID_B, username: "Friend" });
        }
        if (parsed.pathname === `/social/requests/${UUID_B}` && init.method === "POST") {
          return json({ id: 12, player: UUID_B, created_at: "2026-12-09T00:00:00Z" });
        }
        throw new Error(`unexpected ${init.method} ${parsed.pathname}`);
      },
    });

    await client.connect(ACCOUNT);
    const sent = await client.sendRequest(ACCOUNT, "Friend");
    expect(sent).toMatchObject({ id: 12, player: UUID_B, username: "Friend" });
    expect(paths).toEqual(["/players/by-username/Friend", `/social/requests/${UUID_B}`]);
  });

  test("reports an unknown username instead of posting a request", async () => {
    const client = createPlusClient({
      fetchImpl: async (url) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") return new Response(null, { status: 204 });
        if (parsed.pathname === "/account/login") return json({ token: "plus-token" });
        if (parsed.pathname === "/players/by-username/Missing") return json({ error: "not found" }, 404);
        throw new Error(`unexpected ${parsed.pathname}`);
      },
    });

    await client.connect(ACCOUNT);
    await expect(client.sendRequest(ACCOUNT, "Missing")).rejects.toThrow(
      "No OneClient Plus player named Missing.",
    );
  });

  test("reports a rejected Minecraft session", async () => {
    const client = createPlusClient({
      fetchImpl: async (url) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") return json({ error: "invalid" }, 403);
        throw new Error(`unexpected ${parsed.pathname}`);
      },
    });

    await expect(client.connect(ACCOUNT)).rejects.toThrow("Minecraft rejected this session");
  });

  test("accepts and declines a request by id", async () => {
    const paths = [];
    const client = createPlusClient({
      fetchImpl: async (url) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === "sessionserver.mojang.com") return new Response(null, { status: 204 });
        if (parsed.pathname === "/account/login") return json({ token: "plus-token" });
        paths.push(`${parsed.pathname}`);
        return new Response(null, { status: 204 });
      },
    });

    await client.connect(ACCOUNT);
    await client.respond(ACCOUNT, 7, "accept");
    await client.respond(ACCOUNT, 7, "decline");
    expect(paths).toEqual(["/social/requests/7/accept", "/social/requests/7/decline"]);
  });
});
