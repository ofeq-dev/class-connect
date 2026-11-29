// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { focusables, trapTab } from "./focus";

function tab(shift = false) {
  return new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, cancelable: true });
}

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = `
    <button id="outside">Outside</button>
    <div id="root">
      <h2 tabindex="-1" id="title">Delete?</h2>
      <input id="a" />
      <button id="hidden" hidden>Hidden</button>
      <button id="off" disabled>Off</button>
      <a id="nohref">No href</a>
      <button id="cancel">Cancel</button>
      <button id="go">Delete Session</button>
    </div>`;
  root = document.getElementById("root")!;
});

describe("focus inside a dialog", () => {
  it("lists only what Tab can reach, in order", () => {
    expect(focusables(root).map((el) => el.id)).toEqual(["a", "cancel", "go"]);
  });

  it("wraps Tab from the last control to the first", () => {
    document.getElementById("go")!.focus();
    const e = tab();
    trapTab(root, e);
    expect(document.activeElement?.id).toBe("a");
    expect(e.defaultPrevented).toBe(true);
  });

  it("wraps Shift+Tab from the first control to the last", () => {
    document.getElementById("a")!.focus();
    const e = tab(true);
    trapTab(root, e);
    expect(document.activeElement?.id).toBe("go");
    expect(e.defaultPrevented).toBe(true);
  });

  it("leaves Tab alone in the middle", () => {
    document.getElementById("a")!.focus();
    const e = tab();
    trapTab(root, e);
    expect(document.activeElement?.id).toBe("a");
    expect(e.defaultPrevented).toBe(false);
  });

  it("pulls focus back in when it has escaped", () => {
    document.getElementById("outside")!.focus();
    const e = tab();
    trapTab(root, e);
    expect(document.activeElement?.id).toBe("a");
  });

  it("ignores other keys", () => {
    document.getElementById("go")!.focus();
    const e = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    trapTab(root, e);
    expect(document.activeElement?.id).toBe("go");
    expect(e.defaultPrevented).toBe(false);
  });
});
