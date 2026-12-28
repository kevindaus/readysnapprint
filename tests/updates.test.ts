import { afterEach, beforeEach, expect, it, vi } from "vitest";

const updater = vi.hoisted(() => ({ checkForUpdate: vi.fn(), installUpdate: vi.fn() }));
vi.mock("../src/platform/updater", () => updater);
vi.mock("../src/platform/db", () => ({ db: {} }));
vi.mock("../src/platform/files", () => ({}));
vi.mock("../src/platform/raster", () => ({}));
vi.mock("../src/platform/secrets", () => ({}));

const { CHECK_INTERVAL_MS, useUpdates, watchForUpdates } = await import("../src/ui/update-store");

let focus: () => void = () => undefined;
let stop: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { addEventListener: (_: string, f: () => void) => (focus = f), removeEventListener: vi.fn() });
  updater.checkForUpdate.mockReset().mockResolvedValue(null);
  updater.installUpdate.mockReset();
  useUpdates.setState({ step: "idle", update: null, postponed: null, error: null });
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
});

it("finds a release published while the app is open", async () => {
  stop = watchForUpdates();
  await vi.advanceTimersByTimeAsync(0);
  expect(useUpdates.getState().update).toBeNull();
  updater.checkForUpdate.mockResolvedValue({ version: "0.2.0" });
  await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
  expect(useUpdates.getState().update?.version).toBe("0.2.0");
});

it("survives being offline and tries again later", async () => {
  updater.checkForUpdate.mockRejectedValue(new Error("offline"));
  stop = watchForUpdates();
  await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2);
  expect(updater.checkForUpdate).toHaveBeenCalledTimes(3);
  expect(useUpdates.getState().error).toBeNull();
});

it("checks on return only after a long break", async () => {
  stop = watchForUpdates();
  focus();
  expect(updater.checkForUpdate).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + CHECK_INTERVAL_MS);
  focus();
  expect(updater.checkForUpdate).toHaveBeenCalledTimes(2);
});

it("keeps the update on offer when installing fails", async () => {
  useUpdates.setState({ update: { version: "0.2.0" } as never });
  updater.installUpdate.mockRejectedValue(new Error("no space"));
  await useUpdates.getState().install();
  expect(useUpdates.getState()).toMatchObject({ step: "idle", error: "The update was not installed: no space", update: { version: "0.2.0" } });
});
