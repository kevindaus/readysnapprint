import { useUpdates } from "./update-store";

/** Stays until the user decides, on every screen. */
export function UpdateBar() {
  const { update, postponed, step, progress, error, install, postpone } = useUpdates();
  if (!update || postponed === update.version) return null;
  const installing = step === "installing";
  return (
    <div role="status" className="flex shrink-0 items-center gap-4 border-b border-guide-deep bg-guide-pale px-4 py-1.5">
      <p className={`min-w-0 flex-1 ${error ? "text-alarm select-text" : ""}`}>
        {installing
          ? `Downloading version ${update.version}${progress === null ? "…" : `, ${Math.round(progress * 100)}%`}. The app restarts when it is done.`
          : (error ?? `Version ${update.version} is available. Installing it restarts the app and clears any text you have typed into an open form.`)}
      </p>
      {!installing && (
        <>
          <button className="btn btn-quiet" onClick={postpone}>Later</button>
          <button className="btn btn-main" onClick={() => void install()}>{error ? "Try again" : "Install and restart"}</button>
        </>
      )}
    </div>
  );
}
