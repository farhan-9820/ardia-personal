// Zero-dependency behavioural check for home-button/home.tsx (Node 22.15+ / 26+).
// Run: node test/home.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcPath = path.join(root, "home-button", "home.tsx");
const rawSource = fs.readFileSync(srcPath, "utf8");

// Shared mutable harness state wired into the mocked ardia/browser & ardia/tabs modules.
let env;
const makeEvent = (bucket) => ({
  on(cb) {
    bucket.add(cb);
    return () => bucket.delete(cb);
  },
});

module.registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "ardia/browser" || specifier === "ardia/tabs") {
      return { url: `mock:${specifier}`, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === "mock:ardia/browser") {
      return {
        format: "module",
        shortCircuit: true,
        source: `export const call = (...args) => globalThis.__ardiaMock.call(...args);`,
      };
    }
    if (url === "mock:ardia/tabs") {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export const active = () => globalThis.__ardiaMock.active();
          export const list = () => globalThis.__ardiaMock.list();
          export const open = (...args) => globalThis.__ardiaMock.open(...args);
          export const close = (...args) => globalThis.__ardiaMock.close(...args);
          export const closed = { on: (cb) => globalThis.__ardiaMock.closed.on(cb) };
          export const activate = (...args) => globalThis.__ardiaMock.activate(...args);
          export const opened = { on: (cb) => globalThis.__ardiaMock.opened.on(cb) };
          export const updated = { on: (cb) => globalThis.__ardiaMock.updated.on(cb) };
        `,
      };
    }
    return next(url, context);
  },
});

let importSeq = 0;
async function mountHome(mock, { closeWaitMs = 120 } = {}) {
  globalThis.__ardiaMock = mock;
  // Strip only the JSX component footer and optionally shorten the 10s wait for fast stay-timeout tests.
  const stripped = rawSource
    .replace(/const CLOSE_WAIT_MS = 10_000;/, `const CLOSE_WAIT_MS = ${closeWaitMs};`)
    .replace(/const OPEN_WAIT_MS = 2_000;/, "const OPEN_WAIT_MS = 60;")
    .replace(/export default function HomeButton\(\)[\s\S]*$/, "export { goHome };");
  const tmpFile = path.join(root, "test", `.tmp-home-${++importSeq}.ts`);
  fs.writeFileSync(tmpFile, stripped);
  try {
    const mod = await import(`${tmpFile}?v=${importSeq}`);
    await new Promise((r) => setTimeout(r, 5)); // allow module-load pre-warm to settle
    return mod.goHome;
  } finally {
    fs.unlinkSync(tmpFile);
  }
}

function createBrowser(opts = {}) {
  const closedListeners = new Set();
  const updatedListeners = new Set();
  const openedListeners = new Set();
  let nextId = 100;
  let barVersion = 1;
  const calls = [];
  const tabs = (opts.tabs ?? [
    { id: "t1", windowId: "w1", profile: "p1", url: "https://example.com", pinned: false, unloaded: false },
    { id: "t2", windowId: "w1", profile: "p1", url: "https://other.example", pinned: false, unloaded: false },
  ]).map((t) => ({ ...t }));
  let activeId = opts.activeId ?? tabs[0]?.id ?? null;
  let privateOpen = opts.privateOpen ?? false;

  const currentBar = () => [
    { title: "Ardia", path: [0], ref: "menu@Ardia", submenu: [] },
    {
      title: "File",
      path: [1],
      ref: "menu@File",
      submenu: [
        { title: "New Tab", command: "newTab", path: [1, barVersion === 1 ? 0 : 1], ref: "cmd:newTab@File\x1fNew Tab" },
        { title: "New Tab in Group", command: "newTabInGroup", path: [1, barVersion === 1 ? 1 : 2], ref: "cmd:newTabInGroup@File\x1fNew Tab in Group" },
        { title: "Close Tab", command: "closeTab", path: [1, barVersion === 1 ? 12 : 14], ref: "cmd:closeTab@File\x1fClose Tab" },
      ],
    },
  ];

  const emitClosed = (id) => { for (const cb of [...closedListeners]) cb({ id }); };
  const emitUpdated = (tab) => { for (const cb of [...updatedListeners]) cb({ ...tab }); };

  const removeOrUnload = (tab) => {
    if (tab.pinnedGroup) {
      tab.unloaded = true;
      emitUpdated(tab);
    } else {
      const idx = tabs.findIndex((t) => t.id === tab.id);
      if (idx >= 0) tabs.splice(idx, 1);
      if (activeId === tab.id) activeId = tabs[0]?.id ?? null;
      emitClosed(tab.id);
    }
  };

  const mock = {
    calls,
    tabs,
    closedListeners,
    updatedListeners,
    closed: makeEvent(closedListeners),
    updated: makeEvent(updatedListeners),
    openedListeners,
    opened: makeEvent(openedListeners),
    commandBarOpen: false,
    async activate(id) { calls.push({ op: "activate", id }); activeId = id; },
    setPrivateOpen(v) { privateOpen = v; },
    bumpMenuLayout() { barVersion = 2; },
    setActive(id) { activeId = id; },
    active() { return tabs.find((t) => t.id === activeId) ?? null; },
    list() { return tabs.map((t) => ({ ...t, active: t.id === activeId })); },
    async open(url, options = {}) {
      calls.push({ op: "open", url, options });
      const id = `t${++nextId}`;
      tabs.push({ id, windowId: options.windowId ?? "w1", profile: "p1", url, pinned: false, unloaded: false });
      if (!options.background) activeId = id;
      for (const cb of [...openedListeners]) cb({ ...tabs.at(-1) });
      return id;
    },
    async close(id) {
      calls.push({ op: "close", id });
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx >= 0) tabs.splice(idx, 1);
      emitClosed(id);
    },
    async call(method, params = {}) {
      calls.push({ op: method, params });
      if (method === "menus.bar") {
        if (privateOpen) throw new Error("refused: A private window is open, so the ardia command doesn't use the menu bar until it closes.");
        return currentBar();
      }
      if (method === "menus.runBar") {
        if (privateOpen) throw new Error("refused: A private window is open, so the ardia command doesn't use the menu bar until it closes.");
        const valid = currentBar()[1].submenu;
        const match = valid.find((r) => r.ref === params.ref && JSON.stringify(r.path) === JSON.stringify(params.path));
        if (!match) throw new Error("no_window: There's no menu bar item with that path and ref; menus.bar lists them.");
        if (match.command === "closeTab") {
          const cur = tabs.find((t) => t.id === activeId);
          if (!cur) return { ok: true, command: "closeTab" };
          if (opts.onCloseTab) {
            await opts.onCloseTab(cur, () => removeOrUnload(cur));
          } else {
            removeOrUnload(cur);
          }
          return { ok: true, command: "closeTab" };
        }
        const openBlank = (groupId = null) => {
          const tab = { id: `new${++nextId}`, windowId: params.window ?? "w1", profile: "p1", url: "", pinned: false, unloaded: false, groupId };
          tabs.push(tab);
          activeId = tab.id;
          for (const cb of [...openedListeners]) cb({ ...tab });
        };
        if (match.command === "newTab") {
          // menu_bridge.rs run_command_here: opens the tab, then always the centred command bar.
          openBlank();
          mock.commandBarOpen = true;
          return { ok: true, command: "newTab" };
        }
        if (match.command === "newTabInGroup") {
          // Handed to the window (for_ui): answers first, opens later, in the active tab's group if it has one.
          if (!opts.dropNewTab) setTimeout(() => openBlank(tabs.find((t) => t.id === activeId)?.groupId ?? null), 5);
          return { ok: true, command: "newTabInGroup" };
        }
      }
      if (method === "tabs.navigate") {
        const cur = tabs.find((t) => t.id === params.tab);
        if (cur) cur.url = params.url;
        return { ok: true };
      }
      throw new Error(`unexpected method ${method}`);
    },
  };
  return mock;
}

const tests = [
  ["1. Warm click skips menus.bar and opens a real new tab with zero leaks", async () => {
    const b = createBrowser();
    const goHome = await mountHome(b);
    assert.equal(b.calls.filter((c) => c.op === "menus.bar").length, 1, "pre-warm fetched once");
    b.calls.length = 0;

    await goHome();
    assert.deepEqual(
      b.calls.map((c) => c.op === "menus.runBar" ? c.params.ref.split("@")[0] : c.op),
      ["cmd:closeTab", "cmd:newTabInGroup"],
      "warm click runs only closeTab then newTab, zero menus.bar",
    );
    assert.equal(b.active()?.url, "");
    assert.equal(b.closedListeners.size, 0);
    assert.equal(b.updatedListeners.size, 0);
  }],

  ["2. Fresh new tab (url === '') is a no-op", async () => {
    const b = createBrowser({ tabs: [{ id: "t1", windowId: "w1", profile: "p1", url: "", pinned: false, unloaded: false }] });
    const goHome = await mountHome(b);
    b.calls.length = 0;
    await goHome();
    assert.equal(b.calls.length, 0);
  }],

  ["3. Pinned tab stays open and takes only 1 runBar(newTab) call", async () => {
    const b = createBrowser({ tabs: [{ id: "p1", windowId: "w1", profile: "p1", url: "https://mail.example", pinned: true, unloaded: false }] });
    const goHome = await mountHome(b);
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.params?.ref?.split("@")[0]), ["cmd:newTabInGroup"]);
    assert.ok(b.tabs.some((t) => t.id === "p1"), "pinned tab stays open");
    assert.equal(b.active()?.url, "");
  }],

  ["4. Pinned-group tab unloads via updated event and immediately opens newTab", async () => {
    const b = createBrowser({
      tabs: [
        { id: "g1", windowId: "w1", profile: "p1", url: "https://docs.example", pinned: false, pinnedGroup: true, unloaded: false },
        { id: "t2", windowId: "w1", profile: "p1", url: "https://other.example", pinned: false, unloaded: false },
      ],
      onCloseTab: (_tab, complete) => { setTimeout(complete, 15); },
    });
    const goHome = await mountHome(b);
    b.calls.length = 0;
    const t0 = performance.now();
    await goHome();
    const dt = performance.now() - t0;
    assert.ok(dt < 80, `expected fast event wake, took ${dt.toFixed(1)}ms`);
    assert.equal(b.tabs.find((t) => t.id === "g1")?.unloaded, true);
    assert.equal(b.active()?.url, "");
    assert.equal(b.updatedListeners.size, 0);
  }],

  ["5. Unsaved-changes prompt: slow Leave wakes immediately on closed event", async () => {
    const b = createBrowser({
      onCloseTab: (_tab, complete) => { setTimeout(complete, 35); },
    });
    const goHome = await mountHome(b, { closeWaitMs: 500 });
    b.calls.length = 0;
    const t0 = performance.now();
    await goHome();
    const dt = performance.now() - t0;
    assert.ok(dt >= 30 && dt < 120, `woke right after 35ms prompt answer (${dt.toFixed(1)}ms)`);
    assert.equal(b.active()?.url, "");
    assert.equal(b.closedListeners.size, 0);
  }],

  ["6. Unsaved-changes prompt: choosing Stay opens NO new tab", async () => {
    const b = createBrowser({ onCloseTab: () => {} }); // tab stays open
    const goHome = await mountHome(b, { closeWaitMs: 60 });
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.params?.ref?.split("@")[0]), ["cmd:closeTab"]);
    assert.equal(b.active()?.id, "t1");
    assert.equal(b.closedListeners.size, 0);
  }],

  ["7. Last awake tab opens background placeholder before closeTab and closes it after", async () => {
    const b = createBrowser({
      tabs: [{ id: "only", windowId: "w1", profile: "p1", url: "https://example.com", pinned: false, unloaded: false }],
    });
    const goHome = await mountHome(b);
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(
      b.calls.map((c) => c.op === "menus.runBar" ? c.params.ref.split("@")[0] : c.op),
      ["open", "cmd:closeTab", "cmd:newTabInGroup", "close"],
    );
    assert.equal(b.tabs.length, 1);
    assert.equal(b.active()?.url, "");
  }],

  ["8. Stale cached menu row is rejected by Ardia, auto-refreshed once, and retried safely", async () => {
    const b = createBrowser();
    const goHome = await mountHome(b);
    b.calls.length = 0;
    b.bumpMenuLayout(); // shift paths [1,0]->[1,1] and [1,12]->[1,14]
    await goHome();
    assert.deepEqual(
      b.calls.map((c) => c.op === "menus.runBar" ? `${c.params.ref.split("@")[0]}@${c.params.path[1]}` : c.op),
      ["cmd:closeTab@12", "menus.bar", "cmd:closeTab@14", "cmd:newTabInGroup@2"],
    );
    assert.equal(b.active()?.url, "");
  }],

  ["16. Home ends on the plain new tab page, with no command bar over it", async () => {
    const b = createBrowser();
    const goHome = await mountHome(b);
    await goHome();
    assert.equal(b.active()?.url, "");
    assert.equal(b.commandBarOpen, false);
    assert.equal(b.openedListeners.size, 0);
  }],

  ["17. Landing on a grouped tab still opens the new tab outside the group", async () => {
    const b = createBrowser({
      tabs: [
        { id: "t1", windowId: "w1", profile: "p1", url: "https://example.com", pinned: false, unloaded: false },
        { id: "g1", windowId: "w1", profile: "p1", url: "https://docs.example", pinned: false, unloaded: false, groupId: "grp" },
      ],
    });
    const goHome = await mountHome(b);
    await goHome();
    assert.equal(b.active()?.url, "");
    assert.equal(b.active()?.groupId, null);
    assert.equal(b.tabs.length, 2, "placeholder closed");
  }],

  ["18. If no new tab comes, the placeholder stays so the window keeps a tab", async () => {
    const b = createBrowser({
      dropNewTab: true,
      tabs: [{ id: "only", windowId: "w1", profile: "p1", url: "https://example.com", pinned: false, unloaded: false }],
    });
    const goHome = await mountHome(b);
    await goHome();
    assert.deepEqual(b.tabs.map((t) => t.url), ["ardia://newtab"]);
    assert.equal(b.openedListeners.size, 0);
  }],

  ["15. Close Tab failing for another reason never navigates the page away", async () => {
    const b = createBrowser();
    const goHome = await mountHome(b);
    const origCall = b.call;
    b.call = async (m, p) => {
      if (m === "menus.runBar" && p.ref.startsWith("cmd:closeTab")) throw new Error("refused");
      return origCall(m, p);
    };
    b.calls.length = 0;
    await assert.rejects(goHome(), /refused/);
    assert.deepEqual(b.calls.map((c) => c.op), ["menus.bar"]);
    assert.equal(b.active()?.url, "https://example.com");
  }],

  ["9. Active tab changed during stale refresh aborts before closeTab", async () => {
    const b = createBrowser();
    const goHome = await mountHome(b);
    b.bumpMenuLayout();
    const origCall = b.call;
    b.call = async (m, p) => {
      const res = await origCall(m, p);
      if (m === "menus.bar") b.setActive("t2"); // user switched tabs while refreshing
      return res;
    };
    b.calls.length = 0;
    await goHome();
    assert.ok(b.tabs.some((t) => t.id === "t1") && b.tabs.some((t) => t.id === "t2"), "no tab closed");
    assert.equal(b.calls.filter((c) => c.params?.ref?.startsWith("cmd:newTabInGroup")).length, 0);
  }],

  ["10. Double-click protection ignores overlapping clicks", async () => {
    const b = createBrowser({
      onCloseTab: (_tab, complete) => { setTimeout(complete, 25); },
    });
    const goHome = await mountHome(b);
    b.calls.length = 0;
    await Promise.all([goHome(), goHome()]);
    assert.equal(b.calls.filter((c) => c.op === "menus.runBar").length, 2);
  }],

  ["11. Private window opened after warm-up falls back to tabs.navigate (normal + pinned)", async () => {
    const b = createBrowser();
    const goHome = await mountHome(b);
    b.setPrivateOpen(true);
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.op), ["menus.runBar", "tabs.navigate"]);
    assert.equal(b.active()?.url, "ardia://newtab");

    // Pinned tab while private window is open
    const b2 = createBrowser({ tabs: [{ id: "p1", windowId: "w1", profile: "p1", url: "https://mail.example", pinned: true, unloaded: false }] });
    const goHome2 = await mountHome(b2);
    b2.setPrivateOpen(true);
    b2.calls.length = 0;
    await goHome2();
    assert.deepEqual(b2.calls.map((c) => c.op), ["menus.runBar", "tabs.navigate"]);
    assert.equal(b2.active()?.url, "ardia://newtab");
  }],

  ["12. Private window open at startup does not cache failure; warms once closed", async () => {
    const b = createBrowser({ privateOpen: true });
    const goHome = await mountHome(b);
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.op), ["menus.bar", "tabs.navigate"]);

    // Close private window, switch to t2, click Home twice
    b.setPrivateOpen(false);
    b.setActive("t2");
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.op), ["menus.bar", "menus.runBar", "menus.runBar"]);

    // Second click uses cache (no menus.bar!)
    const t3 = await b.open("https://third.example");
    b.setActive(t3);
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.op), ["menus.runBar", "menus.runBar"]);
  }],

  ["13. Last awake tab with private window open cleans up placeholder and navigates", async () => {
    const b = createBrowser({
      tabs: [{ id: "only", windowId: "w1", profile: "p1", url: "https://example.com", pinned: false, unloaded: false }],
    });
    const goHome = await mountHome(b);
    b.setPrivateOpen(true);
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(b.calls.map((c) => c.op), ["open", "menus.runBar", "tabs.navigate", "close"]);
    assert.equal(b.tabs.length, 1);
    assert.equal(b.active()?.url, "ardia://newtab");
  }],

  ["14. Stale menu row on pinned tab refreshes once and opens real new tab", async () => {
    const b = createBrowser({ tabs: [{ id: "p1", windowId: "w1", profile: "p1", url: "https://mail.example", pinned: true, unloaded: false }] });
    const goHome = await mountHome(b);
    b.bumpMenuLayout();
    b.calls.length = 0;
    await goHome();
    assert.deepEqual(
      b.calls.map((c) => c.op === "menus.runBar" ? `${c.params.ref.split("@")[0]}@${c.params.path[1]}` : c.op),
      ["cmd:newTabInGroup@1", "menus.bar", "cmd:newTabInGroup@2"],
    );
    assert.equal(b.active()?.url, "");
  }],
];

let passed = 0;
for (const [name, fn] of tests) {
  await fn();
  passed++;
  console.log(`PASS  ${name}`);
}
console.log(`\n${passed}/${tests.length} checks passed.`);
