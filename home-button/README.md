# Home Button

Adds a **Home** button to the bottom of Ardia's sidebar. Clicking it closes the current tab and opens a real new tab, with the animation, the bookmarks bar and the cursor in the search box. It runs Ardia's own menu commands, with the same result as pressing Cmd+W and then Cmd+T.

Written for Ardia 0.2.51 on macOS.

**[See what changed in 1.2.0](https://y59su8nbp4ly.postplan.dev)**: before and after, timings and what has been tested.

## Install

From the root of this repo:

```sh
ardia plugins check ./home-button
ardia plugins install ./home-button
```

Then open **Settings › Plugins › Home Button**, review what it asks for and turn it on.

After changing the files, install again with `--force`:

```sh
ardia plugins install --force ./home-button
```

Ardia runs its own copy in `~/.config/ardia/plugins/home-button`, so edits here do nothing until you reinstall. If `plugin.json` changed, Ardia asks you to approve the plugin again.

To remove it: `ardia plugins remove home-button`

## Caveats

- **It sits at the bottom of the sidebar, not the top.** Ardia 0.2.51 accepts the `sidebar.header` slot in `plugin.json` but never draws it, so a button there doesn't appear. `sidebar.footer` works. Newer Ardia source does draw `sidebar.header`; once your version does, change `slot` in `plugin.json` to move the button up.
- **It closes the page you were on.** Ardia asks first if the page has unsaved changes. If you choose to stay, no new tab opens. Cmd+Shift+T should bring a closed page back.
- **The new tab opens where Ardia's new tab position setting puts it** (the bottom by default), not in the old tab's place. I found no safe way for a plugin to move a tab.
- **Pinned tabs stay open.** A new tab opens as well. A tab in a pinned group stays in the group, but its page is unloaded.
- **In a split view, only the active pane closes.**
- **With a private window open, Ardia refuses the menu commands.** The button then loads `ardia://newtab` in the current tab, which closes nothing but has no animation or bookmarks bar.
- **It runs New Tab in Group, not New Tab.** When a plugin runs New Tab, Ardia 0.2.51 always opens the floating command bar over the page, whatever your settings say. New Tab in Group does what Cmd+T does when the active tab is in no group. If closing the page lands on a grouped tab, the button switches to a temporary blank tab first, so the new tab stays out of the group.
- **If you set a custom new tab page or make new tabs open the command bar,** the result may differ. Neither was tested.
- **It asks for more access than it needs.** The `browser` capability covers windows, tabs, groups, splits, bookmarks, history and settings, and running Ardia's menu commands needs it. The code caches the `Close Tab` and `New Tab in Group` menu rows on load (refreshing once if Ardia rejects a stale row), listens to `ardia/tabs` `closed`/`updated`/`opened` events instead of polling, and otherwise only reads the tab list and opens, closes, switches or navigates tabs. It makes no network requests.
- **Why it doesn't just go to `ardia://newtab`:** Ardia plays the animation only for a tab under two seconds old, and (when the bar is set to show on new tabs) shows bookmarks only if the tab has no address.
- **Why click-to-new-tab still takes a few milliseconds inside Ardia:** plugins can't call `run` directly (`ardia/browser` only exposes `menus.runBar`), and Ardia rebuilds its menu catalog on every `menus.runBar` call before running `Close Tab` and `New Tab in Group`. Caching `menus.bar` and replacing the 25 ms polling loop removes the plugin's own overhead, while the remaining time sits inside Ardia itself.
- **Ardia's control pill shows for about 3 seconds after a click.** Ardia shows it whenever a plugin runs a menu command, with the logo of the last program that identified itself. To hide it, turn off **Show the control pill** in **Settings › Plugins › Command Line** (without that plugin, **Settings › Advanced › Automation**). That also hides it when a program really is controlling Ardia. Don't press Stop: it turns off the `ardia` command.
- **It does nothing on a fresh new tab.**
- **`ardia plugins check` only checks the manifest.** It passed on both of the versions that didn't work, so test in the browser too.
- **`ardia plugins enable` fails on 0.2.51** with "There's no method plugins.enable". Use Settings instead.
- **The icon is a fixed mid grey**, so it doesn't follow your theme colours.

## Files

- `plugin.json`: the manifest, with the capabilities and the sidebar slot
- `home.tsx`: the button and its click handler
- `../test/home.test.mjs`: checks against a fake Ardia; run `node test/home.test.mjs` from the repo root
