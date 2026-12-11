import { useRef, useState } from "react";
import { Icon } from "./Icons";
import { BrandMark, MicrosoftMark, Wordmark } from "./Logo";
import { Button, Field, Spinner, toast } from "./ui";
import { MicrosoftSignIn } from "./MicrosoftSignIn";
import { refreshHealth, useBridge } from "../lib/bridgeStore";
import { passwordStrength } from "../lib/passwords";
import {
  loginOfflineAccount,
  registerOfflineAccount,
  setActive,
  setRemoteAccounts,
  useView,
} from "../lib/store";
import type { MicrosoftAccount } from "../lib/types";

type Method = "choose" | "offline" | "microsoft";
type OfflineMode = "login" | "register";

function finish() {
  // The launcher, with its versions, is what appears after a login.
  window.location.hash = "#/home";
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Something went wrong.";
}

export function AuthScreen() {
  const view = useView();
  const { status } = useBridge();
  const online = status === "online";

  const [method, setMethod] = useState<Method>("choose");
  const [mode, setMode] = useState<OfflineMode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [msOpen, setMsOpen] = useState(false);
  // State updates are not synchronous, so a fast double submit can start two
  // registrations before the button disables. This lock closes that gap.
  const submitting = useRef(false);

  const strength = passwordStrength(password);

  const resetOffline = (next: OfflineMode) => {
    setMode(next);
    setPassword("");
    setRepeat("");
    setError("");
  };

  const pickOffline = () => {
    setMethod("offline");
    setMode("login");
    setUsername("");
    setPassword("");
    setEmail("");
    setRepeat("");
    setError("");
  };

  const login = async () => {
    setError("");
    if (!username.trim()) return setError("Enter your username.");
    if (!password) return setError("Enter your password.");
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const account = await loginOfflineAccount(username, password);
      toast(`Welcome back, ${account.name}`, "success");
      finish();
    } catch (cause) {
      setError(message(cause));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const register = async () => {
    setError("");
    if (password !== repeat) return setError("The two passwords do not match.");
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const account = await registerOfflineAccount({ name: username, email, password });
      toast(`Offline account ${account.name} is ready`, "success");
      finish();
    } catch (cause) {
      setError(message(cause));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const signedIn = (account: MicrosoftAccount) => {
    const next = [...view.remote.filter((entry) => entry.id !== account.id), account];
    setRemoteAccounts(next, false);
    setActive({ kind: "microsoft", id: account.id });
    setMsOpen(false);
    refreshHealth();
    toast(`Signed in as ${account.name}`, "success");
    finish();
  };

  return (
    <div className="oc-auth">
      <div className="oc-auth-art" aria-hidden="true" />
      <div className="oc-auth-vignette" aria-hidden="true" />
      <div className="oc-auth-shell">
        <div className="oc-auth-brand">
          <BrandMark size={38} />
          <Wordmark />
        </div>
        <span className="eyebrow">BROWSER CLIENT</span>

        <div className="oc-auth-card">
          {method === "choose" ? (
            <>
              <header className="oc-auth-head">
                <h1>Sign in to OneClient</h1>
                <p>Choose how you want to play. You need an account before the client starts.</p>
              </header>

              <div className="oc-auth-options">
                <button type="button" className="oc-auth-option" onClick={pickOffline}>
                  <span className="oc-auth-option-icon is-offline">
                    <Icon name="user" size={22} />
                  </span>
                  <span className="oc-auth-option-text">
                    <strong>Offline client</strong>
                    <small>Play without Microsoft. Your account stays on this computer.</small>
                  </span>
                  <Icon name="chevron" size={17} />
                </button>

                <button
                  type="button"
                  className="oc-auth-option"
                  onClick={() => {
                    setMethod("microsoft");
                    setError("");
                  }}
                >
                  <span className="oc-auth-option-icon is-ms">
                    <MicrosoftMark size={22} />
                  </span>
                  <span className="oc-auth-option-text">
                    <strong>Microsoft account</strong>
                    <small>Use the Microsoft profile that owns Minecraft: Java Edition.</small>
                  </span>
                  <Icon name="chevron" size={17} />
                </button>
              </div>

              <p className="oc-auth-fine">
                Offline passwords are hashed and kept in this browser. Microsoft sign-in uses the local bridge and
                never puts the token in the page.
              </p>
            </>
          ) : null}

          {method === "offline" ? (
            <>
              <button type="button" className="oc-auth-back" onClick={() => setMethod("choose")}>
                <Icon name="arrowLeft" size={15} /> All sign-in options
              </button>
              <header className="oc-auth-head">
                <span className="oc-auth-head-icon is-offline">
                  <Icon name="user" size={20} />
                </span>
                <h1>Offline client</h1>
                <p>{mode === "login" ? "Log in to your local account." : "Create a local account. No Microsoft login."}</p>
              </header>

              <form
                className="oc-auth-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (mode === "login") void login();
                  else void register();
                }}
              >
                <Field label="Username" hint={mode === "register" ? "3 to 16 letters, numbers or underscores." : undefined}>
                  <input
                    className="input"
                    value={username}
                    autoFocus
                    autoComplete="username"
                    maxLength={16}
                    placeholder="Username"
                    onChange={(event) => {
                      setUsername(event.target.value);
                      setError("");
                    }}
                  />
                </Field>

                {mode === "register" ? (
                  <Field label="Gmail">
                    <input
                      className="input"
                      type="email"
                      value={email}
                      maxLength={160}
                      autoComplete="email"
                      inputMode="email"
                      placeholder="you@gmail.com"
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setError("");
                      }}
                    />
                  </Field>
                ) : null}

                <Field label="Password">
                  <input
                    className="input"
                    type="password"
                    value={password}
                    maxLength={128}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    placeholder="Password"
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError("");
                    }}
                  />
                </Field>

                {mode === "register" ? (
                  password ? (
                    <div className={`oc-strength is-${strength.level}`} aria-live="polite">
                      <div className="oc-strength-track" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span className="oc-strength-label">{strength.label}</span>
                    </div>
                  ) : (
                    <p className="oc-auth-fine">
                      Use at least 6 characters. The meter says Easy, Middle or Hard to guess.
                    </p>
                  )
                ) : null}

                {mode === "register" ? (
                  <Field label="Repassword">
                    <input
                      className="input"
                      type="password"
                      value={repeat}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Repassword"
                      onChange={(event) => {
                        setRepeat(event.target.value);
                        setError("");
                      }}
                    />
                  </Field>
                ) : null}

                {error ? (
                  <p className="field-error" role="alert">
                    {error}
                  </p>
                ) : null}

                <Button type="submit" variant="primary" block disabled={busy}>
                  {busy ? <Spinner /> : null}
                  {mode === "login" ? "Login" : "Register"}
                </Button>
              </form>

              <p className="oc-auth-switch">
                {mode === "login" ? "Not registered? " : "Already registered? "}
                <button
                  type="button"
                  onClick={() => resetOffline(mode === "login" ? "register" : "login")}
                >
                  {mode === "login" ? "Create an account" : "Login"}
                </button>
              </p>
            </>
          ) : null}

          {method === "microsoft" ? (
            <>
              <button type="button" className="oc-auth-back" onClick={() => setMethod("choose")}>
                <Icon name="arrowLeft" size={15} /> All sign-in options
              </button>
              <header className="oc-auth-head">
                <span className="oc-auth-head-icon is-ms">
                  <MicrosoftMark size={20} />
                </span>
                <h1>Microsoft account</h1>
                <p>Use the Microsoft profile that owns Minecraft: Java Edition.</p>
              </header>

              {view.remote.length ? (
                <div className="oc-auth-saved">
                  <span className="field-label">Saved on this computer</span>
                  {view.remote.map((account) => (
                    <button
                      key={account.id}
                      type="button"
                      className="oc-auth-saved-row"
                      onClick={() => signedIn(account)}
                    >
                      <MicrosoftMark size={16} />
                      <span>{account.name}</span>
                      <span className="oc-auth-saved-action">Continue</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <Button
                variant="primary"
                block
                disabled={!online}
                icon={<MicrosoftMark size={16} />}
                onClick={() => setMsOpen(true)}
              >
                Sign in with Microsoft
              </Button>
              <p className="oc-auth-fine">
                {online
                  ? "A short code opens microsoft.com/link. OneClient finishes the sign-in automatically."
                  : "Start the OneClient bridge to use a Microsoft account. Offline client still works."}
              </p>
            </>
          ) : null}
        </div>

        <footer className="oc-auth-foot">
          <span>OneClient</span>
          <span>{status === "online" ? "Local bridge online" : "Local bridge " + status}</span>
        </footer>
      </div>

      <MicrosoftSignIn open={msOpen} onClose={() => setMsOpen(false)} onSignedIn={signedIn} />
    </div>
  );
}
