import { afterEach, describe, expect, it } from "vitest";
import { announceProjector, CHANNEL, STALE_MS, watchProjector } from "./presence";

// Node has the same-origin BroadcastChannel, so the window and the console talk as in a browser.
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((stop) => stop()));

function aConsole(secret: string) {
  const watch = watchProjector(secret, new BroadcastChannel(CHANNEL));
  cleanup.push(watch.stop);
  return watch;
}
function aProjectorWindow(secret: string) {
  const stop = announceProjector(secret, new BroadcastChannel(CHANNEL));
  let stopped = false;
  cleanup.push(() => !stopped && stop());
  return () => {
    stopped = true;
    stop();
  };
}

describe("Projector window presence (#68)", () => {
  it("a console sees a window it did not open itself, such as one opened from the Course desk", async () => {
    aProjectorWindow("s3cret"); // opened before this console existed
    const lecturer = aConsole("s3cret");
    expect(lecturer.isOpen()).toBe(false);
    lecturer.ask();
    await tick();
    expect(lecturer.isOpen()).toBe(true);
  });

  it("a console sees a window that opens after it", async () => {
    const lecturer = aConsole("s3cret");
    aProjectorWindow("s3cret");
    await tick();
    expect(lecturer.isOpen()).toBe(true);
  });

  it("forgets the window when it closes", async () => {
    const lecturer = aConsole("s3cret");
    const close = aProjectorWindow("s3cret");
    await tick();
    close();
    await tick();
    expect(lecturer.isOpen()).toBe(false);
  });

  it("forgets a window that stops answering", async () => {
    const lecturer = aConsole("s3cret");
    aProjectorWindow("s3cret");
    await tick();
    expect(lecturer.isOpen(Date.now() + STALE_MS + 1)).toBe(false);
  });

  it("doesn't count a window on an old link", async () => {
    aProjectorWindow("old");
    const lecturer = aConsole("new");
    lecturer.ask();
    await tick();
    expect(lecturer.isOpen()).toBe(false);
  });
});
