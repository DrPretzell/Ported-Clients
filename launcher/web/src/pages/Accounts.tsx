import { useState } from "react";
import { bridge } from "../lib/bridge";
import { refreshHealth } from "../lib/bridgeStore";
import { countdown, prettyUuid, shortDate } from "../lib/format";
import { clearFriendNotifications } from "../lib/notifications";
import { removeOfflineAccount, resolveActive, signOut as endSession, useView } from "../lib/store";
import { Icon } from "../components/Icons";
import { MicrosoftMark } from "../components/Logo";
import { Button, Card, Chip, ConfirmDialog, CopyButton, toast } from "../components/ui";

export function AccountsPage() {
  const view = useView();
  const active = resolveActive(view);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (!active) return null;
  const microsoft = active.kind === "microsoft";

  const leave = async () => {
    setBusy(true);
    let bridgeError = false;
    try {
      if (active.kind === "microsoft") {
        try {
          await bridge.signOut(active.id);
        } catch {
          bridgeError = true;
        }
      }
    } finally {
      // Always release this tab, even if the bridge is offline. Otherwise a
      // failed sign-out traps the user on the signed-in screen.
      endSession();
      if (active.kind === "microsoft") clearFriendNotifications();
      setBusy(false);
      refreshHealth().catch(() => {});
    }
    toast(
      bridgeError
        ? "Signed out here. The bridge could not close the saved Microsoft session."
        : "Signed out",
      bridgeError ? "error" : "success",
    );
  };

  const remove = () => {
    removeOfflineAccount(active.id);
    setRemoving(false);
    toast(`Removed ${active.name} from this computer`, "success");
  };

  const otherOffline = view.state.accounts.filter((account) => account.id !== active.id);
  const otherMicrosoft = view.remote.filter((account) => account.kind === "microsoft" && account.id !== active.id);

  return (
    <div className="stack">
      <section className="active-account">
        <div className="active-account-main">
          <span className={`account-avatar account-avatar-xl ${microsoft ? "is-ms" : "is-offline"}`}>
            {active.name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <span className="eyebrow">SIGNED IN</span>
            <h2>{active.name}</h2>
            <p>
              {microsoft
                ? "Microsoft account. Minecraft: Java Edition starts with this profile."
                : "Offline client. Your account and password hash stay in this browser."}
            </p>
            <div className="chip-row">
              {microsoft ? (
                <span className="account-method">
                  <MicrosoftMark size={13} /> Microsoft account
                </span>
              ) : (
                <Chip tone="green" icon="user">
                  Offline client
                </Chip>
              )}
              <span className="mono small muted">{prettyUuid(active.uuid)}</span>
            </div>
          </div>
        </div>
        <div className="active-account-actions">
          <Button variant="secondary" onClick={() => void leave()} disabled={busy}>
            Sign out
          </Button>
          {!microsoft ? (
            <Button
              variant="quiet"
              icon={<Icon name="trash" size={14} />}
              onClick={() => setRemoving(true)}
              disabled={busy}
            >
              Remove
            </Button>
          ) : null}
        </div>
      </section>

      <div className="account-columns">
        <Card title="Account details" subtitle="What the launcher uses when it starts the game">
          <dl className="account-detail">
            <div>
              <dt>Username</dt>
              <dd>{active.name}</dd>
            </div>
            {active.kind === "offline" ? (
              <div>
                <dt>Gmail</dt>
                <dd>{active.email || "Not set"}</dd>
              </div>
            ) : null}
            <div>
              <dt>Player UUID</dt>
              <dd className="mono">
                {prettyUuid(active.uuid)}
                <CopyButton value={active.uuid} label="Copy" />
              </dd>
            </div>
            <div>
              <dt>Account type</dt>
              <dd>
                {microsoft ? (
                  <span className="account-method">
                    <MicrosoftMark size={13} /> Microsoft account
                  </span>
                ) : (
                  "Offline client"
                )}
              </dd>
            </div>
            <div>
              <dt>{microsoft ? "Session" : "Created"}</dt>
              <dd>
                {active.kind === "microsoft"
                  ? `Good for about ${countdown(active.expiresAt)}`
                  : active.createdAt
                    ? shortDate(active.createdAt)
                    : "This browser"}
              </dd>
            </div>
            {active.kind === "offline" ? (
              <div>
                <dt>Password</dt>
                <dd>Stored as a salted hash</dd>
              </div>
            ) : null}
          </dl>
          <p className="fineprint">
            {microsoft
              ? "The access token stays in the local bridge. Signing out ends this session; the bridge deletes its saved login when it can."
              : "Your password is never stored in plain text. Remove this account to delete its saved hash."}
          </p>
        </Card>

        <Card
          title="Saved on this computer"
          subtitle={`${view.state.accounts.length + view.remote.length} account${
            view.state.accounts.length + view.remote.length === 1 ? "" : "s"
          }`}
        >
          <div className="account-list">
            {view.state.accounts.map((account) => {
              const here = !microsoft && account.id === active.id;
              return (
                <div className={`account-saved ${here ? "is-active" : ""}`} key={account.id}>
                  <span className="account-avatar account-avatar-sm is-offline">
                    {account.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="account-saved-id">
                    <strong>{account.name}</strong>
                    <small>{account.email || "Offline client"}</small>
                  </span>
                  {here ? <Chip tone="gold">Signed in</Chip> : <Chip tone="muted">Offline</Chip>}
                </div>
              );
            })}
            {view.remote.map((account) => {
              const here = microsoft && account.id === active.id;
              return (
                <div className={`account-saved ${here ? "is-active" : ""}`} key={account.id}>
                  <span className="account-avatar account-avatar-sm is-ms">
                    <MicrosoftMark size={16} />
                  </span>
                  <span className="account-saved-id">
                    <strong>{account.name}</strong>
                    <small>Microsoft account</small>
                  </span>
                  {here ? <Chip tone="gold">Signed in</Chip> : <Chip tone="blue">Microsoft</Chip>}
                </div>
              );
            })}
            {!view.state.accounts.length && !view.remote.length ? (
              <p className="muted small">No accounts saved yet.</p>
            ) : null}
          </div>
          <p className="fineprint">
            Sign out to switch.{" "}
            {microsoft
              ? "Signing out closes the saved Microsoft session in the bridge."
              : "Saved offline accounts stay in this browser; signing out does not delete them."}
            {otherOffline.length || otherMicrosoft.length ? " Another saved account appears here." : ""}
          </p>
        </Card>
      </div>

      <ConfirmDialog
        open={removing}
        title="Remove this offline account?"
        body={
          <p>
            Remove <strong>{active.name}</strong> and its saved password from this browser? Versions and game files
            stay untouched.
          </p>
        }
        confirmLabel="Remove account"
        danger
        onConfirm={remove}
        onClose={() => setRemoving(false)}
      />
    </div>
  );
}
