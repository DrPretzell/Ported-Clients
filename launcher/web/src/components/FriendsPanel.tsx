import { useEffect, useState } from "react";
import { Icon } from "./Icons";
import { Button, Spinner, toast } from "./ui";
import { headUrlForName } from "../lib/skins";
import {
  connectPlus,
  disconnectPlus,
  hasPlusConsent,
  refreshPlus,
  respondPlus,
  sendPlusRequest,
  usePlusSocial,
  PRIVACY_URL,
  TERMS_URL,
  type PlusRequest,
} from "../lib/plus";
import { addLocalFriend, listLocalFriends, removeLocalFriend, type LocalFriend } from "../lib/localFriends";
import type { Account } from "../lib/types";

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Something went wrong.";
}

/**
 * The Friends section from the native launcher: roster, incoming and outgoing
 * requests, and an add-by-name box. OneClient Plus is a REST service here; the
 * bridge exchanges the Minecraft session for a token and this panel polls the
 * list. Chat and groups stay in the native app.
 */
export function FriendsPanel({
  account,
  onClose,
  onAccounts,
}: {
  account: Account | null;
  onClose: () => void;
  onAccounts: () => void;
}) {
  const microsoft = account?.kind === "microsoft" ? account : null;
  const social = usePlusSocial(microsoft);
  const { status, friends, requests, loading, busy } = social;
  const [localFriends, setLocalFriends] = useState<LocalFriend[]>([]);
  const [consent, setConsent] = useState(hasPlusConsent);
  const [sending, setSending] = useState(false);
  const [action, setAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [query, setQuery] = useState("");
  const sessionId = account?.id ?? null;
  const errorText = error || social.error;

  useEffect(() => {
    setConsent(hasPlusConsent());
    setError("");
    setFormError("");
    setQuery("");
    setLocalFriends(account?.kind === "offline" ? listLocalFriends(account.id) : []);
  }, [sessionId, account?.kind]);

  const connect = async () => {
    if (!microsoft) return;
    if (!consent) {
      setError("Accept the OneClient terms and privacy policy first.");
      return;
    }
    setError("");
    try {
      await connectPlus(microsoft);
      toast("Friends connected", "success");
    } catch (cause) {
      setError(message(cause));
    }
  };

  const disconnect = async () => {
    if (!microsoft) return;
    setError("");
    try {
      await disconnectPlus(microsoft);
      toast("Friends disconnected");
    } catch (cause) {
      setError(message(cause));
    }
  };

  const send = async () => {
    if (!microsoft) return;
    const clean = query.trim();
    setFormError("");
    if (!/^[A-Za-z0-9_]{1,16}$/.test(clean)) {
      setFormError("Enter a Minecraft name with 1 to 16 letters, numbers or underscores.");
      return;
    }
    setSending(true);
    try {
      await sendPlusRequest(microsoft, clean);
      setQuery("");
      toast(`Friend request sent to ${clean}`, "success");
    } catch (cause) {
      setFormError(message(cause));
    } finally {
      setSending(false);
    }
  };

  const respond = async (request: PlusRequest, decision: "accept" | "decline") => {
    if (!microsoft) return;
    setAction(`${request.id}:${decision}`);
    setError("");
    try {
      await respondPlus(microsoft, request.id, decision);
      toast(decision === "accept" ? `You are now friends with ${request.username}` : "Friend request declined", "success");
    } catch (cause) {
      setError(message(cause));
    } finally {
      setAction(null);
    }
  };

  return (
    <div className="oc-people-pop" role="dialog" aria-label="Friends">
      <header className="oc-people-head">
        <span className="oc-people-icon">
          <Icon name="users" size={18} />
        </span>
        <div className="oc-people-title">
          <h2>Friends</h2>
          <p>
            {!account
              ? "OneClient Plus"
              : account.kind === "offline"
                ? "Offline client · local list"
                : status?.connected
                  ? `Connected as ${status.username ?? account.name}`
                  : account.name}
          </p>
        </div>
        <button type="button" className="oc-people-close" onClick={onClose} aria-label="Close friends">
          <Icon name="x" size={16} />
        </button>
      </header>

      <div className="oc-people-body">
        {!account ? (
          <div className="oc-people-state">
            <span className="oc-people-state-icon">
              <Icon name="users" size={24} />
            </span>
            <h3>Sign in to use Friends</h3>
            <p>Every OneClient account has a Friends section after login.</p>
            <Button variant="primary" size="sm" onClick={onAccounts}>
              Open Accounts
            </Button>
          </div>
        ) : account.kind === "offline" ? (
          <>
            <p className="oc-people-intro">
              Offline clients have a local friend list. It stays on this computer and does not show live presence.
            </p>
            <form
              className="oc-people-form"
              onSubmit={(event) => {
                event.preventDefault();
                const clean = query.trim();
                setFormError("");
                try {
                  setLocalFriends(addLocalFriend(account.id, clean));
                  setQuery("");
                  toast(`Added ${clean} to your friend list`, "success");
                } catch (cause) {
                  setFormError(message(cause));
                }
              }}
            >
              <input
                className="input"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setFormError("");
                }}
                placeholder="Add a friend by Minecraft name"
                maxLength={16}
                aria-label="Friend's Minecraft name"
              />
              <Button type="submit" size="sm" variant="secondary" disabled={!query.trim()}>
                Add
              </Button>
            </form>
            {formError ? (
              <p className="oc-people-error" role="alert">
                {formError}
              </p>
            ) : null}

            <section className="oc-people-section" aria-label="Local friends">
              <h3>Friends · {localFriends.length}</h3>
              {localFriends.length ? (
                localFriends.map((friend) => (
                  <div className="oc-person" key={friend.name}>
                    <span className="oc-avatar" style={{ width: 32, height: 32 }}>
                      <img src={headUrlForName(friend.name, 32)} alt="" />
                    </span>
                    <div className="oc-person-id">
                      <strong>{friend.name}</strong>
                      <small>Saved offline friend</small>
                    </div>
                    <div className="oc-person-actions">
                      <button
                        type="button"
                        className="oc-mini-btn"
                        onClick={() => {
                          setLocalFriends(removeLocalFriend(account.id, friend.name));
                          toast(`Removed ${friend.name}`, "success");
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="oc-people-empty">No friends yet. Add one with their Minecraft name.</p>
              )}
            </section>

            <p className="oc-people-fine">
              This list is local. Live presence and friend requests need a Microsoft account.
            </p>
          </>
        ) : status === null ? (
          <div className="oc-people-loading">
            <Spinner size={18} />
            <span>Checking OneClient Plus…</span>
          </div>
        ) : !status.connected ? (
          <>
            <p className="oc-people-intro">
              Connect to see your OneClient Plus friends and friend requests. The bridge keeps the Plus token in
              memory on this computer.
            </p>
            <label className="oc-consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                I accept the{" "}
                <a href={TERMS_URL} target="_blank" rel="noreferrer">
                  Terms
                </a>{" "}
                and{" "}
                <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
                  Privacy Policy
                </a>
                .
              </span>
            </label>
            {errorText ? (
              <p className="oc-people-error" role="alert">
                {errorText}
              </p>
            ) : null}
            <Button variant="primary" block disabled={!consent || busy} onClick={() => void connect()}>
              {busy ? <Spinner /> : null}
              Connect Friends
            </Button>
            <p className="oc-people-fine">
              OneClient Plus is a Polyfrost service. Chat and groups stay in the native launcher.
            </p>
          </>
        ) : (
          <>
            <div className="oc-people-tools">
              <button type="button" className="oc-mini-btn" onClick={() => void refreshPlus()} disabled={loading}>
                {loading ? <Spinner size={12} /> : <Icon name="refresh" size={13} />}
                Refresh
              </button>
              <button type="button" className="oc-mini-btn" onClick={() => void disconnect()} disabled={busy}>
                Disconnect
              </button>
            </div>

            {errorText ? (
              <p className="oc-people-error" role="alert">
                {errorText}
              </p>
            ) : null}

            <form
              className="oc-people-form"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <input
                className="input"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setFormError("");
                }}
                placeholder="Add a friend by Minecraft name"
                maxLength={16}
                aria-label="Friend's Minecraft name"
              />
              <Button type="submit" size="sm" variant="secondary" disabled={sending || !query.trim()}>
                {sending ? <Spinner size={12} /> : "Add"}
              </Button>
            </form>
            {formError ? (
              <p className="oc-people-error" role="alert">
                {formError}
              </p>
            ) : null}

            {loading && !friends.length && !requests.incoming.length && !requests.outgoing.length ? (
              <div className="oc-people-loading">
                <Spinner size={16} />
                <span>Loading your friends…</span>
              </div>
            ) : null}

            {requests.incoming.length ? (
              <section className="oc-people-section" aria-label="Friend requests">
                <h3>Requests · {requests.incoming.length}</h3>
                {requests.incoming.map((request) => (
                  <div className="oc-person" key={`in-${request.id}`}>
                    <span className="oc-avatar" style={{ width: 32, height: 32 }}>
                      <img src={headUrlForName(request.username, 32)} alt="" />
                    </span>
                    <div className="oc-person-id">
                      <strong>{request.username}</strong>
                      <small>wants to be friends</small>
                    </div>
                    <div className="oc-person-actions">
                      <button
                        type="button"
                        className="oc-mini-btn is-primary"
                        disabled={action !== null}
                        onClick={() => void respond(request, "accept")}
                      >
                        {action === `${request.id}:accept` ? <Spinner size={11} /> : "Accept"}
                      </button>
                      <button
                        type="button"
                        className="oc-mini-btn"
                        disabled={action !== null}
                        onClick={() => void respond(request, "decline")}
                      >
                        {action === `${request.id}:decline` ? <Spinner size={11} /> : "Decline"}
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            ) : null}

            <section className="oc-people-section" aria-label="Friends list">
              <h3>Friends · {friends.length}</h3>
              {friends.length ? (
                friends.map((friend) => (
                  <div className="oc-person" key={friend.player}>
                    <span className="oc-avatar" style={{ width: 32, height: 32 }}>
                      <img src={headUrlForName(friend.username, 32)} alt="" />
                    </span>
                    <div className="oc-person-id">
                      <strong>{friend.username}</strong>
                      <small>
                        {friend.kind === "best_friend"
                          ? "Best friend"
                          : friend.online
                            ? "Online"
                            : "Offline"}
                      </small>
                    </div>
                    <span
                      className={`oc-online-dot ${friend.online ? "" : "is-offline"}`}
                      title={friend.online ? "Online" : "Offline"}
                    />
                  </div>
                ))
              ) : loading ? null : (
                <p className="oc-people-empty">No friends yet. Add one with their Minecraft name.</p>
              )}
            </section>

            {requests.outgoing.length ? (
              <section className="oc-people-section" aria-label="Sent friend requests">
                <h3>Sent · {requests.outgoing.length}</h3>
                {requests.outgoing.map((request) => (
                  <div className="oc-person" key={`out-${request.id}`}>
                    <span className="oc-avatar" style={{ width: 32, height: 32 }}>
                      <img src={headUrlForName(request.username, 32)} alt="" />
                    </span>
                    <div className="oc-person-id">
                      <strong>{request.username}</strong>
                      <small>Request pending</small>
                    </div>
                  </div>
                ))}
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
