import { useEffect } from "react";
import { Icon, type IconName } from "./Icons";
import {
  clearNotifications,
  markAllRead,
  useNotifications,
  type NotificationKind,
} from "../lib/notifications";

const ICONS: Record<NotificationKind, IconName> = {
  info: "info",
  success: "check",
  error: "info",
  friend: "users",
  launcher: "cube",
};

function when(at: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(at).toLocaleDateString();
}

/**
 * The notification bell. Every launcher toast lands here, and the Friends panel
 * adds a notice for each incoming request. The list is local to this browser.
 */
export function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const items = useNotifications();

  // Opening the bell is the same as reading the list in the native client.
  useEffect(() => {
    markAllRead();
  }, []);

  return (
    <div className="oc-people-pop oc-notice-pop" role="dialog" aria-label="Notifications">
      <header className="oc-people-head">
        <span className="oc-people-icon">
          <Icon name="bell" size={18} />
        </span>
        <div className="oc-people-title">
          <h2>Notifications</h2>
          <p>Launcher events and friend requests</p>
        </div>
        <button type="button" className="oc-people-close" onClick={onClose} aria-label="Close notifications">
          <Icon name="x" size={16} />
        </button>
      </header>

      <div className="oc-people-body oc-notice-body">
        {items.length ? (
          <div className="oc-notice-list">
            {items.map((item) => (
              <article className={`oc-notice is-${item.kind}`} key={item.id}>
                <span className="oc-notice-icon">
                  <Icon name={ICONS[item.kind]} size={15} />
                </span>
                <div className="oc-notice-main">
                  <strong>{item.title}</strong>
                  {item.body ? <p>{item.body}</p> : null}
                  <time dateTime={new Date(item.at).toISOString()}>{when(item.at)}</time>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="oc-people-state">
            <span className="oc-people-state-icon">
              <Icon name="bell" size={24} />
            </span>
            <h3>No notifications yet</h3>
            <p>Launcher events and new friend requests will appear here.</p>
          </div>
        )}
      </div>

      {items.length ? (
        <footer className="oc-people-foot">
          <button type="button" className="oc-mini-btn" onClick={clearNotifications}>
            Clear all
          </button>
        </footer>
      ) : null}
    </div>
  );
}
