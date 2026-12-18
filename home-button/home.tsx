import { call } from "ardia/browser";
import { active } from "ardia/tabs";

// 24px outline house; mid grey so it reads on light and dark sidebars.
const HOUSE = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjOTk5IiBzdHJva2Utd2lkdGg9IjEuOCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNMyAxMS41IDEyIDRsOSA3LjVNNS41IDkuOFYyMGgxM1Y5LjhNMTAgMjB2LTZoNHY2Ii8+PC9zdmc+";

// Not navigate() from ardia/tabs: in Ardia 0.2.51 it updates the tab's state but never loads the page.
const goHome = () => {
  const tab = active();
  if (tab && tab.url !== "ardia://newtab") return call("tabs.navigate", { tab: tab.id, url: "ardia://newtab" });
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
