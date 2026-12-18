import { call } from "ardia/browser";
import { activate, active, close, closed, list, open, opened, updated } from "ardia/tabs";

// 24px outline house; mid grey so it reads on light and dark sidebars.
const HOUSE = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjOTk5IiBzdHJva2Utd2lkdGg9IjEuOCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNMyAxMS41IDEyIDRsOSA3LjVNNS41IDkuOFYyMGgxM1Y5LjhNMTAgMjB2LTZoNHY2Ii8+PC9zdmc+";

type MenuRow = { path: number[]; ref: string };
type MenuRows = { newTab: MenuRow; closeTab: MenuRow };

const CLOSE_WAIT_MS = 10_000;
const OPEN_WAIT_MS = 2_000;
let cachedRows: MenuRows | null = null;
let loadingRows: Promise<MenuRows | null> | null = null;
let busy = false;

const extractRows = (bar: any[]): MenuRows | null => {
  let newTab: MenuRow | null = null;
  let closeTab: MenuRow | null = null;
  const walk = (rows: any[]) => {
    for (let i = 0; i < rows.length && (!newTab || !closeTab); i++) {
      const r = rows[i];
      if (r.command === "newTabInGroup") newTab = { path: r.path, ref: r.ref };
      else if (r.command === "closeTab") closeTab = { path: r.path, ref: r.ref };
      else if (r.submenu) walk(r.submenu);
    }
  };
  walk(bar);
  return newTab && closeTab ? { newTab, closeTab } : null;
};

// menus.bar is static; menus.runBar checks both path and ref, so a stale entry is rejected rather than misrouted.
const loadRows = (force = false): Promise<MenuRows | null> => {
  if (force) cachedRows = null;
  else if (cachedRows) return Promise.resolve(cachedRows);
  else if (loadingRows) return loadingRows;
  const req = call("menus.bar")
    .then((bar: any) => {
      const rows = Array.isArray(bar) ? extractRows(bar) : null;
      if (rows) cachedRows = rows;
      return rows;
    })
    .catch(() => null) // refused while a private window is open
    .finally(() => { if (loadingRows === req) loadingRows = null; });
  loadingRows = req;
  return req;
};

const stillOpen = (id: string) => list().some((t) => t.id === id && !t.unloaded);
const isPrivateErr = (err: unknown) => /private window/i.test(String(err));
const run = (row: MenuRow, windowId: string) =>
  call("menus.runBar", { path: row.path, ref: row.ref, window: windowId });

// Run from a plugin, the New Tab row always opens the floating command bar over the page (menu_bridge.rs, Command::NewTab).
// New Tab in Group is handed to the window instead, which does a plain Cmd+T when the active tab is in no group.
// It returns before the tab exists, so wait for the tab. False if none came.
const runNewTab = async (row: MenuRow, windowId: string, placeholder: string | null) => {
  let off = () => {};
  let timer: any = null;
  const came = new Promise<boolean>((resolve) => {
    off = opened.on((t: any) => { if (t?.windowId === windowId && t.id !== placeholder) resolve(true); });
    timer = setTimeout(() => resolve(false), OPEN_WAIT_MS);
  });
  try {
    await run(row, windowId);
    return await came;
  } finally {
    off();
    clearTimeout(timer);
  }
};

void loadRows(); // pre-warm once on load so the first click skips menus.bar

// Home = Cmd+W then Cmd+T through menu rows, so unsaved-changes prompts and grouping behave as for the shortcuts.
// (close() from ardia/tabs skips those prompts; navigate() never loads the page in 0.2.51.)
const goHome = async () => {
  const old = active();
  if (busy || !old || old.url === "") return;
  busy = true;
  let placeholder: string | null = null;
  let fresh = false;
  const navigateFallback = async () => {
    if (old.url !== "ardia://newtab") await call("tabs.navigate", { tab: old.id, url: "ardia://newtab" });
  };
  try {
    let rows = cachedRows;
    if (!rows) {
      rows = await loadRows();
      fresh = true;
    }
    if (!rows) {
      await navigateFallback();
      return;
    }

    if (!old.pinned) {
      // Closing the last awake tab would close the window (state.rs closing_closes_window): keep a blank one alive.
      if (!list().some((t) => t.id !== old.id && t.windowId === old.windowId && t.profile === old.profile && !t.unloaded))
        placeholder = await open("ardia://newtab", { background: true, windowId: old.windowId });
      if (active()?.id !== old.id) return; // closeTab acts on the active tab

      let gone = false;
      let wake: ((closedNow: boolean) => void) | null = null;
      let timer: any = null;
      const settle = (closedNow: boolean) => {
        if (gone) return;
        gone = true;
        offClosed();
        offUpdated();
        if (timer !== null) { clearTimeout(timer); timer = null; }
        wake?.(closedNow);
      };
      // Closing a tab in a pinned group keeps the tab and only unloads its page.
      const offClosed = closed.on((e: any) => { if (e?.id === old.id) settle(true); });
      const offUpdated = updated.on((t: any) => { if (t?.id === old.id && t.unloaded) settle(true); });
      try {
        try {
          await run(rows.closeTab, old.windowId);
        } catch (err) {
          if (isPrivateErr(err)) { await navigateFallback(); return; }
          if (fresh) throw err; // never navigate a page Ardia declined to close
          rows = await loadRows(true);
          fresh = true;
          if (!rows) { await navigateFallback(); return; }
          if (active()?.id !== old.id) return;
          try { await run(rows.closeTab, old.windowId); } catch (e) {
            if (!isPrivateErr(e)) throw e;
            await navigateFallback();
            return;
          }
        }
        // Ardia may be asking about unsaved changes: wait up to 10s for the closed/unloaded event (no polling).
        if (!gone && stillOpen(old.id)) {
          const closedNow = await new Promise<boolean>((resolve) => {
            if (gone) return resolve(true);
            wake = resolve;
            timer = setTimeout(() => settle(!stillOpen(old.id)), CLOSE_WAIT_MS);
          });
          if (!closedNow) return; // user chose to stay
        }
      } finally {
        offClosed();
        offUpdated();
        if (timer !== null) clearTimeout(timer);
      }
    }

    // From a grouped tab the row would open inside that group: step onto an ungrouped blank tab first.
    if (list().find((t) => t.active && t.windowId === old.windowId)?.groupId) {
      placeholder ??= await open("ardia://newtab", { background: true, windowId: old.windowId });
      if (placeholder) await activate(placeholder);
    }
    const openNewTab = async (row: MenuRow) => {
      // No tab came: keep the placeholder, it may be the only tab left.
      if (!(await runNewTab(row, old.windowId, placeholder))) placeholder = null;
    };
    try {
      await openNewTab(rows.newTab);
    } catch (err) {
      if (old.pinned && isPrivateErr(err)) { await navigateFallback(); return; }
      if (!fresh && !isPrivateErr(err)) {
        const refreshed = await loadRows(true);
        if (refreshed) {
          try { await openNewTab(refreshed.newTab); return; } catch {}
        } else if (old.pinned) {
          await navigateFallback();
          return;
        }
      }
      await open("ardia://newtab", { windowId: old.windowId });
    }
  } finally {
    if (placeholder) await close(placeholder).catch(() => {});
    busy = false;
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
