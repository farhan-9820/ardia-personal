# Home Button

Adds a **Home** button to the bottom of Ardia's sidebar. Clicking it closes the current tab and opens a real new tab, with the animation, the bookmarks bar and the cursor in the search box. It runs Ardia's own Close Tab and New Tab commands, like pressing Cmd+W and then Cmd+T.

Written for Ardia 0.2.51 on macOS.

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
- **If you set a custom new tab page or make new tabs open the command bar,** the result may differ. Neither was tested.
- **It asks for more access than it needs.** The `browser` capability covers windows, tabs, groups, splits, bookmarks, history and settings, and running Ardia's menu commands needs it. The code only reads the tab list and opens, closes or navigates tabs. It makes no network requests.
- **Why it doesn't just go to `ardia://newtab`:** Ardia plays the animation only for a tab under two seconds old, and (when the bar is set to show on new tabs) shows bookmarks only if the tab has no address.
- **It does nothing on a fresh new tab.**
- **`ardia plugins check` only checks the manifest.** It passed on both of the versions that didn't work, so test in the browser too.
- **`ardia plugins enable` fails on 0.2.51** with "There's no method plugins.enable". Use Settings instead.
- **The icon is a fixed mid grey**, so it doesn't follow your theme colours.

## Files

- `plugin.json`: the manifest, with the capabilities and the sidebar slot
- `home.tsx`: the button and its click handler
