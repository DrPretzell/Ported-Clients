/**
 * The client menu shortcut.
 *
 * A normal keyboard reports `code: "ShiftRight"` for the right Shift key. Some
 * Windows layouts, remote-desktop clients and on-screen keyboards drop the code
 * and only report the key plus its location, so a menu that checks `code` alone
 * appears broken on those machines.
 */
export interface MenuShortcutEvent {
  code?: string;
  key?: string;
  location?: number;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
}

export function isMenuShortcut(event: MenuShortcutEvent): boolean {
  // Repeated keydowns while the key is held must not flutter the menu, and a
  // modified Shift belongs to the browser (Shift+Tab, Ctrl+Shift+I, …).
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return false;
  if (event.code === "ShiftRight") return true;
  return event.key === "Shift" && event.location === 2;
}

/**
 * Right Shift is also how a capital letter is typed, so the shortcut stays out
 * of form fields. The on-screen Menu button is the way in from there.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
