# Home Button

Adds a **Home** button to the bottom of Ardia's sidebar. Clicking it takes the current tab to Ardia's default page (`ardia://newtab`) without opening a new tab.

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
- **It asks for more access than it needs.** The `browser` capability covers windows, tabs, groups, splits, bookmarks, history and settings, and Ardia has no smaller one for this. The code only finds the active tab and sends it to the new tab page. It makes no network requests.
- **Why it needs `browser`:** in 0.2.51, `navigate()` from `ardia/tabs` updates the tab's state but never loads the page, so clicking did nothing. The button calls `tabs.navigate` through `ardia/browser` instead. If `navigate()` is fixed, the `browser` capability can be dropped.
- **It does nothing on a tab that already shows the new tab page.**
- **`ardia plugins check` only checks the manifest.** It passed on both of the versions that didn't work, so test in the browser too.
- **`ardia plugins enable` fails on 0.2.51** with "There's no method plugins.enable". Use Settings instead.
- **The icon is a fixed mid grey**, so it doesn't follow your theme colours.

## Files

- `plugin.json`: the manifest, with the capabilities and the sidebar slot
- `home.tsx`: the button and its click handler
