import { describe, expect, test } from "bun:test";

/**
 * The v2 upgrade is destructive on purpose: version-1 accounts had no password,
 * so they cannot log in. Instances, servers and settings must survive it.
 */
class MemoryStorage {
  data = new Map();

  getItem(key) {
    return this.data.has(key) ? this.data.get(key) : null;
  }

  setItem(key, value) {
    this.data.set(key, String(value));
  }

  removeItem(key) {
    this.data.delete(key);
  }

  clear() {
    this.data.clear();
  }

  key(index) {
    return [...this.data.keys()][index] ?? null;
  }

  get length() {
    return this.data.size;
  }
}

globalThis.localStorage = new MemoryStorage();
globalThis.sessionStorage = new MemoryStorage();
globalThis.window = { addEventListener() {}, dispatchEvent() {} };

localStorage.setItem(
  "oneclient.web.v1",
  JSON.stringify({
    version: 1,
    accounts: [
      { id: "old-offline", kind: "offline", name: "Passmoon", uuid: "df3247cc-df2a-4288-b444-602897b36ba9", createdAt: 1 },
      { id: "old-other", kind: "offline", name: "Other", uuid: "not-a-uuid", createdAt: 2 },
    ],
    // A pre-redesign Microsoft session must not reopen the client.
    active: { kind: "microsoft", id: "old-microsoft" },
    instances: [
      {
        id: "minecraft-26-1-2",
        name: "26.1.2",
        versionId: "26.1.2-fabric0.20.1",
        loader: "fabric",
        loaderVersion: "0.20.1",
        platformId: "windows-x64",
        memoryMb: 4096,
        createdAt: 3,
      },
    ],
    servers: [{ id: "s1", name: "Local", address: "localhost:25565", edition: "java", note: "", createdAt: 4 }],
    settings: { offlineMode: true, defaultMemoryMb: 6144, javaPath: "", reduceMotion: true },
  }),
);

const store = await import("../../web/src/lib/store.ts");

describe("version 1 to 2 migration", () => {
  test("drops passwordless accounts and any saved sign-in", () => {
    const state = store.getState();
    expect(state.version).toBe(2);
    expect(state.accounts).toEqual([]);
    expect(state.active).toBeNull();
    expect(sessionStorage.getItem("oneclient.session.v1")).toBeNull();
  });

  test("keeps instances, servers and settings", () => {
    const state = store.getState();
    expect(state.instances.map((instance) => instance.versionId)).toEqual(["26.1.2"]);
    expect(state.instances[0].loader).toBe("fabric");
    expect(state.servers.map((server) => server.address)).toEqual(["localhost:25565"]);
    expect(state.settings.defaultMemoryMb).toBe(6144);
    expect(state.settings.offlineMode).toBe(true);
    expect(state.settings.reduceMotion).toBe(true);
  });

  test("persists the cleaned version 2 state once", () => {
    const saved = JSON.parse(localStorage.getItem("oneclient.web.v1"));
    expect(saved.version).toBe(2);
    expect(saved.accounts).toEqual([]);
    expect(saved.active).toBeNull();
    expect(saved.instances).toHaveLength(1);
  });

  test("a concurrent registration cannot create two accounts", async () => {
    const attempt = () =>
      store.registerOfflineAccount({
        name: "Racer",
        email: "racer@example.com",
        password: "Password123!",
      });
    const results = await Promise.allSettled([attempt(), attempt()]);
    const accounts = store
      .getState()
      .accounts.filter((account) => account.email === "racer@example.com");
    expect(accounts).toHaveLength(1);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });

  test("reset clears the account, its local friends and notifications", async () => {
    const friends = await import("../../web/src/lib/localFriends.ts");
    const notifications = await import("../../web/src/lib/notifications.ts");
    const account = store.getState().accounts[0];
    expect(account).toBeDefined();
    friends.addLocalFriend(account.id, "Notch");
    notifications.pushNotification({ title: "Test notice" });

    store.wipeLocalData();

    expect(store.getState().accounts).toEqual([]);
    expect(store.getState().active).toBeNull();
    expect(localStorage.getItem("oneclient.friends.local.v1")).toBeNull();
    expect(JSON.parse(localStorage.getItem("oneclient.notifications.v1"))).toEqual([]);
  });
});
