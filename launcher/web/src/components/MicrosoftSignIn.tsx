import { useEffect, useRef, useState } from "react";
import { bridge } from "../lib/bridge";
import { countdown } from "../lib/format";
import type { MicrosoftAccount } from "../lib/types";
import { Button, CopyButton, Modal, Spinner } from "./ui";

interface Device {
  flow: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
  message?: string;
}

export function MicrosoftSignIn({
  open,
  onClose,
  onSignedIn,
}: {
  open: boolean;
  onClose: () => void;
  onSignedIn: (account: MicrosoftAccount) => void;
}) {
  const [device, setDevice] = useState<Device | null>(null);
  const [phase, setPhase] = useState<"starting" | "waiting" | "error">("starting");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const doneRef = useRef(onSignedIn);
  doneRef.current = onSignedIn;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let timer: number | undefined;
    let deadline = 0;

    setDevice(null);
    setError("");
    setPhase("starting");

    bridge
      .authDevice()
      .then((next) => {
        if (cancelled) return;
        setDevice(next);
        setPhase("waiting");
        deadline = Date.now() + next.expiresIn * 1000;

        const tick = async () => {
          if (cancelled) return;
          if (Date.now() > deadline) {
            setError("The code expired before the sign-in finished. Start again.");
            setPhase("error");
            return;
          }
          try {
            const result = await bridge.authPoll(next.flow);
            if (cancelled) return;
            if (result.pending) {
              timer = window.setTimeout(tick, Math.max(3, next.interval) * 1000);
              return;
            }
            if (result.session) {
              doneRef.current({
                id: result.session.id,
                kind: "microsoft",
                name: result.session.username,
                uuid: result.session.uuid,
                expiresAt: result.session.expiresAt,
                owns: result.session.owns,
              });
            }
          } catch (cause) {
            if (cancelled) return;
            setError(cause instanceof Error ? cause.message : String(cause));
            setPhase("error");
          }
        };
        timer = window.setTimeout(tick, Math.max(3, next.interval) * 1000);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setPhase("error");
      });

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [open, attempt]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Microsoft account"
      subtitle="Use the Microsoft profile that owns Minecraft: Java Edition."
      footer={
        <Button variant="ghost" onClick={onClose}>
          {phase === "error" ? "Close" : "Cancel"}
        </Button>
      }
    >
      {phase === "starting" ? (
        <div className="signin-wait">
          <Spinner size={20} />
          <span>Asking Microsoft for a sign-in code…</span>
        </div>
      ) : null}

      {phase === "waiting" && device ? (
        <div className="signin">
          <div className="signin-code">
            <span className="signin-code-value">{device.userCode}</span>
            <CopyButton value={device.userCode} label="Copy code" />
          </div>
          <ol className="signin-steps">
            <li>
              Open{" "}
              <a className="link" href={device.verificationUri} target="_blank" rel="noreferrer">
                {device.verificationUri.replace(/^https?:\/\//, "")}
              </a>{" "}
              in a new tab.
            </li>
            <li>Enter the code above and approve the sign-in.</li>
            <li>
              Keep this window open. It finishes automatically, and the code is good for about{" "}
              {countdown(device.expiresIn * 1000 + Date.now())}.
            </li>
          </ol>
          <div className="signin-wait">
            <Spinner />
            <span>Waiting for Microsoft…</span>
          </div>
          <p className="fineprint">
            OneClient asks Microsoft for a Minecraft session and stores the token locally, so Java Edition can start. The
            token never enters the page or browser storage.
          </p>
        </div>
      ) : null}

      {phase === "error" ? (
        <div className="signin-error">
          <strong>Sign-in did not finish</strong>
          <p>{error}</p>
          <Button
            variant="outline"
            onClick={() => {
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}
    </Modal>
  );
}
