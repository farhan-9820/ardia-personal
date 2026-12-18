import { call } from "ardia/browser";
import { active, close, list, open } from "ardia/tabs";

// 24px outline house; mid grey so it reads on light and dark sidebars.
const HOUSE = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjOTk5IiBzdHJva2Utd2lkdGg9IjEuOCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNMyAxMS41IDEyIDRsOSA3LjVNNS41IDkuOFYyMGgxM1Y5LjhNMTAgMjB2LTZoNHY2Ii8+PC9zdmc+";

const find = (rows: any[], cmd: string): any =>
  rows.map((r) => (r.command === cmd ? r : r.submenu && find(r.submenu, cmd))).find(Boolean);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let busy = false;

// Home = Cmd+W then Cmd+T through the real menu rows, so unsaved-changes prompts and grouping behave as for the shortcuts.
// (close() from ardia/tabs skips those prompts; navigate() never loads the page in 0.2.51.)
const goHome = async () => {
  const old = active();
  if (busy || !old || old.url === "") return;
  busy = true;
  let placeholder: string | null = null;
  try {
    let bar: any[] = [];
    try { bar = await call("menus.bar"); } catch {} // refused while a private window is open
    const [newTab, closeTab] = [find(bar, "newTab"), find(bar, "closeTab")];
    if (!newTab || !closeTab) {
      if (old.url !== "ardia://newtab") await call("tabs.navigate", { tab: old.id, url: "ardia://newtab" });
      return;
    }
    const run = (row: any) => call("menus.runBar", { path: row.path, ref: row.ref, window: old.windowId });
    if (!old.pinned) {
      // Closing the last awake tab would close the window (state.rs closing_closes_window): keep a blank one alive.
      if (!list().some((t) => t.id !== old.id && t.windowId === old.windowId && t.profile === old.profile && !t.unloaded))
        placeholder = await open("ardia://newtab", { background: true, windowId: old.windowId });
      if (active()?.id !== old.id) return; // closeTab acts on the active tab
      await run(closeTab);
      // Ardia may be asking about unsaved changes: wait up to ~10s for the tab to go.
      // Closing a tab in a pinned group keeps the tab and only unloads its page.
      const stillOpen = () => list().some((t) => t.id === old.id && !t.unloaded);
      for (let i = 0; i < 400 && stillOpen(); i++) await sleep(25);
      if (stillOpen()) return; // user chose to stay
    }
    try { await run(newTab); } catch { await open("ardia://newtab", { windowId: old.windowId }); }
  } finally {
    busy = false;
    if (placeholder) await close(placeholder);
  }
};

export default function HomeButton() {
  return (
    <div
      class="flex flex-row items-center gap-2 h-8 px-2 rounded-lg cursor-pointer text-sm text-muted hover:bg-surface-hover"
      onClick={goHome}
    >
      <img src={HOUSE} class="size-4" />
      Home
    </div>
  );
}
