import { newId } from "../core/id";
import { useEffect, useMemo, useState } from "react";
import {
  calibrationFromMeasurements, expectedMeasurements, generateCalibrationSheet, type Measurements,
} from "../core/calibration";
import type { PrinterProfile } from "../core/types";
import { PAPER_PRESETS } from "../core/units";
import { db } from "../platform/db";
import { savePdfAs } from "../platform/files";
import { listPrinters, printPdf, type SystemPrinter } from "../platform/printing";
import { attempt, useApp } from "./app-store";
import { DeleteButton, NumberInput, Page, Select, TextInput } from "./controls";

const blank = (): PrinterProfile => ({
  id: newId(), name: "", systemPrinter: null, offsetXMm: 0, offsetYMm: 0, scaleXPct: 100, scaleYPct: 100,
});

export function PrintersView() {
  const { printerProfiles, refreshPrinterProfiles, notify, set, settings } = useApp();
  const [printers, setPrinters] = useState<SystemPrinter[]>([]);
  const [draft, setDraft] = useState<PrinterProfile>(() => printerProfiles[0] ?? blank());
  const [paperName, setPaperName] = useState("A4");
  const paper = PAPER_PRESETS.find((p) => p.name === paperName)!;
  const expected = useMemo(() => expectedMeasurements(paper), [paper]);
  const [measured, setMeasured] = useState<Measurements>(expected);
  useEffect(() => setMeasured(expected), [expected]);
  useEffect(() => {
    void attempt(listPrinters).then((list) => setPrinters(list ?? []));
  }, []);

  const change = (part: Partial<PrinterProfile>) => setDraft((d) => ({ ...d, ...part }));
  const isSaved = printerProfiles.some((p) => p.id === draft.id);
  const target = draft.systemPrinter ?? printers.find((p) => p.isDefault)?.name ?? null;

  const sheet = (corrected: boolean) =>
    corrected ? generateCalibrationSheet(paper, draft, draft.name || "Unsaved profile") : generateCalibrationSheet(paper);
  const print = (corrected: boolean) =>
    attempt(async () => {
      await printPdf({ pdf: await sheet(corrected), printer: target, copies: 1, title: "Calibration sheet", paper });
      notify(`Sent the ${corrected ? "check" : "test"} sheet to ${target ?? "the default printer"}.`);
    });
  const saveSheet = () =>
    attempt(async () => {
      const name = await savePdfAs(`Calibration sheet ${paper.name}`, await sheet(false));
      if (name) notify(`Saved ${name}. Print it at actual size.`);
    });

  const save = () =>
    attempt(async () => {
      const name = draft.name.trim();
      if (!name) throw new Error("Give the profile a name first, such as “Epson L3210, tray 1”.");
      if (printerProfiles.some((p) => p.id !== draft.id && p.name === name)) {
        throw new Error(`Another profile is already called “${name}”.`);
      }
      await db.savePrinterProfile({ ...draft, name });
      setDraft({ ...draft, name });
      await refreshPrinterProfiles();
      if (!settings.printerProfileId) set("printerProfileId", draft.id);
      notify(`Saved ${name}.`);
    });
  const remove = () =>
    attempt(async () => {
      await db.deletePrinterProfile(draft.id);
      if (settings.printerProfileId === draft.id) set("printerProfileId", "");
      await refreshPrinterProfiles();
      setDraft(blank());
    });

  const reading = (key: keyof Measurements, letter: string, what: string) => (
    <NumberInput label={`${letter}. ${what}`} suffix="mm" step={0.1} min={0} value={measured[key]}
      onChange={(v) => setMeasured({ ...measured, [key]: v })} />
  );
  // Swapped or mistyped readings would otherwise save a correction that ruins every page.
  const plausible = (Object.keys(expected) as (keyof Measurements)[]).every(
    (k) => Math.abs(measured[k] - expected[k]) <= 15,
  );

  return (
    <Page title="Printers" intro="Every printer pulls paper in slightly off. Measure yours once, and the text will land where the form expects it."
      actions={<button className="btn" onClick={() => setDraft(blank())}>New profile</button>}>
      {printerProfiles.length > 0 && (
        <div className="mb-6 max-w-sm">
          <Select label="Profile" value={isSaved ? draft.id : ""} onChange={(id) => setDraft(printerProfiles.find((p) => p.id === id) ?? blank())}
            options={[...(isSaved ? [] : [["", "New profile"] as const]), ...printerProfiles.map((p) => [p.id, p.name] as const)]} />
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_18rem] gap-10">
        <ol className="grid gap-7">
          <Step number={1} title="Print the test sheet">
            <div className="grid grid-cols-2 gap-3">
              <Select label="Printer" value={draft.systemPrinter ?? ""} onChange={(v) => change({ systemPrinter: v || null })}
                options={[["", "System default"], ...printers.map((p) => [p.name, p.name] as const)]} />
              <Select label="Paper to test with" value={paperName} onChange={setPaperName}
                options={PAPER_PRESETS.map((p) => [p.name, p.name] as const)} />
            </div>
            <div className="mt-3 flex gap-2">
              <button className="btn btn-main" disabled={!printers.length} onClick={() => void print(false)}>Print test sheet</button>
              <button className="btn" onClick={() => void saveSheet()}>Save as PDF</button>
            </div>
          </Step>
          <Step number={2} title="Measure it with a ruler">
            <div className="grid grid-cols-2 gap-3">
              {reading("leftMm", "A", "Left edge to top-left cross")}
              {reading("topMm", "B", "Top edge to top-left cross")}
              {reading("spanXMm", "C", "Top-left to top-right cross")}
              {reading("spanYMm", "D", "Top-left to bottom-left cross")}
            </div>
            {!plausible && <p className="mt-2 text-alarm">One reading is more than 15 mm off. Check that it is in the right box and that the paper size matches.</p>}
            <button className="btn mt-3" disabled={!plausible}
              onClick={() => {
                change(calibrationFromMeasurements(paper, measured));
                notify("Correction worked out. Save the profile to keep it.");
              }}>
              Work out the correction
            </button>
          </Step>
          <Step number={3} title="Save, then check">
            <TextInput label="Profile name" value={draft.name} onChange={(name) => change({ name })} placeholder="Epson L3210, tray 1" />
            <div className="mt-3 grid grid-cols-4 gap-3">
              <NumberInput label="Across" suffix="mm" step={0.1} min={-50} max={50} value={draft.offsetXMm} onChange={(offsetXMm) => change({ offsetXMm })} />
              <NumberInput label="Down" suffix="mm" step={0.1} min={-50} max={50} value={draft.offsetYMm} onChange={(offsetYMm) => change({ offsetYMm })} />
              <NumberInput label="Width" suffix="%" step={0.1} min={50} max={150} value={draft.scaleXPct} onChange={(scaleXPct) => change({ scaleXPct })} />
              <NumberInput label="Height" suffix="%" step={0.1} min={50} max={150} value={draft.scaleYPct} onChange={(scaleYPct) => change({ scaleYPct })} />
            </div>
            <p className="mt-2 text-muted">Positive numbers move the text right and down.</p>
            <div className="mt-3 flex gap-2">
              <button className="btn btn-main" onClick={() => void save()}>Save profile</button>
              <button className="btn" disabled={!printers.length} onClick={() => void print(true)}>Print check sheet</button>
              {isSaved && <DeleteButton label="Delete profile" onDelete={() => void remove()} />}
            </div>
          </Step>
        </ol>
        <SheetDiagram paper={paper} />
      </div>
    </Page>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.75rem_1fr]">
      <span className="text-base font-semibold text-guide-deep">{number}</span>
      <div>
        <h2 className="mb-2 text-base font-semibold">{title}</h2>
        {children}
      </div>
    </li>
  );
}

/** Shows which distance each letter means. */
function SheetDiagram({ paper }: { paper: { widthMm: number; heightMm: number } }) {
  const { leftMm: inset } = expectedMeasurements(paper);
  const { widthMm: w, heightMm: h } = paper;
  const right = w - inset;
  const bottom = h - inset;
  const cross = (x: number, y: number) => (
    <path key={`${x}-${y}`} d={`M${x - 8} ${y}h16M${x} ${y - 8}v16`} stroke="#000" strokeWidth={0.8} />
  );
  const measure = (x1: number, y1: number, x2: number, y2: number, letter: string, tx: number, ty: number) => (
    <g key={letter}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-guide-deep)" strokeWidth={1.6} />
      <text x={tx} y={ty} fontSize={11} fontWeight={700} fill="var(--color-guide-deep)" textAnchor="middle">{letter}</text>
    </g>
  );
  return (
    <svg viewBox={`-2 -2 ${w + 4} ${h + 4}`} className="max-h-[420px] w-full" role="img" aria-label="Where to take measurements A to D on the test sheet">
      <rect width={w} height={h} fill="#fff" stroke="var(--color-line)" />
      {[[inset, inset], [right, inset], [inset, bottom], [right, bottom]].map(([x, y]) => cross(x!, y!))}
      {measure(0, inset, inset, inset, "A", inset / 2, inset + 11)}
      {measure(inset, 0, inset, inset, "B", inset + 8, inset / 2 + 2)}
      {measure(inset, inset, right, inset, "C", w / 2, inset + 13)}
      {measure(inset, inset, inset, bottom, "D", inset + 9, h / 2 + 4)}
    </svg>
  );
}
