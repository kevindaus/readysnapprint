import type { OutputMode } from "../../core/types";
import type { PdfWarning } from "../../core/pdf-engine";
import { useApp } from "../app-store";
import { Select } from "../controls";
import type { usePrinters } from "./use-output";

export function ModeChoice({ mode, onChange }: { mode: OutputMode; onChange: (mode: OutputMode) => void }) {
  const option = (value: OutputMode, title: string, detail: string) => (
    <label className="flex gap-2.5 rounded border border-line bg-sheet p-3 has-checked:border-guide-deep has-checked:bg-guide-pale">
      <input type="radio" name="mode" className="mt-0.5 size-4 accent-guide-deep" checked={mode === value} onChange={() => onChange(value)} />
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-muted">{detail}</span>
      </span>
    </label>
  );
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 font-semibold">What to make</legend>
      {option("overlay", "Text only", "For printing onto the pre-printed paper form.")}
      {option("digital", "Complete form", "The scanned form with the text on it, for email or plain paper.")}
    </fieldset>
  );
}

export function PrinterChoice({ mode, output }: { mode: OutputMode; output: ReturnType<typeof usePrinters> }) {
  const go = useApp((s) => s.go);
  const { printers, printer, setPrinter, profile, profiles, setProfile } = output;
  return (
    <div className="grid gap-3">
      {mode === "overlay" && (
        <>
          <Select label="Printer profile" value={profile?.id ?? ""} onChange={setProfile}
            options={[["", "No correction"], ...profiles.map((p) => [p.id, p.name] as const)]} />
          <p className="-mt-1.5 text-muted">
            {profile
              ? `Moves text ${profile.offsetXMm} mm across and ${profile.offsetYMm} mm down, at ${profile.scaleXPct}% × ${profile.scaleYPct}%.`
              : "Text may land a few millimeters off."}{" "}
            {!profile && <button className="underline" onClick={() => go("printers")}>Calibrate a printer</button>}
          </p>
        </>
      )}
      <Select label="Printer" value={printer} onChange={setPrinter}
        options={printers.length ? printers.map((p) => [p.name, p.isDefault ? `${p.name} (default)` : p.name] as const) : [["", "No printers found"]]} />
    </div>
  );
}

export function Warnings({ warnings, showPage = false }: { warnings: PdfWarning[]; showPage?: boolean }) {
  if (!warnings.length) return null;
  const shown = warnings.slice(0, 8);
  return (
    <div role="alert" className="rounded border border-alarm bg-alarm-pale p-3">
      <p className="font-semibold">Check before you print</p>
      <ul className="mt-1 list-disc pl-4">
        {shown.map((w, i) => <li key={i}>{showPage && `Row ${w.page}: `}{w.field} {w.problem}.</li>)}
      </ul>
      {warnings.length > shown.length && <p className="mt-1">And {warnings.length - shown.length} more.</p>}
    </div>
  );
}
