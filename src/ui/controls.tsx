import { useEffect, useId, useState, type ReactNode } from "react";
import { fromMm, roundMm, toMm, type Unit } from "../core/units";

export function Labeled({ label, hint, children }: {
  label: string; hint?: string; children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-0.5 block text-muted">{label}</label>
      {children(id)}
      {hint && <p className="mt-1 text-muted text-xs leading-4">{hint}</p>}
    </div>
  );
}

interface NumberInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  decimals?: number;
}

/** Keeps half-typed text such as "-" or "1." until Enter, blur or an arrow key. */
export function NumberInput({ label, value, onChange, step = 1, min = -Infinity, max = Infinity, suffix, decimals = 3 }: NumberInputProps) {
  const shown = String(Number(value.toFixed(decimals)));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string) => {
    const parsed = Number(text.replace(",", "."));
    if (text.trim() && Number.isFinite(parsed) && text !== shown) {
      onChange(Math.min(max, Math.max(min, parsed)));
    }
    setDraft(null);
  };
  return (
    <Labeled label={suffix ? `${label} (${suffix})` : label}>
      {(id) => (
        <input
          id={id}
          className="input"
          inputMode="decimal"
          value={draft ?? shown}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => draft !== null && commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(e.currentTarget.value);
            if (e.key === "Escape") setDraft(null);
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const size = e.shiftKey ? step / 5 : step;
              const base = Number(e.currentTarget.value.replace(",", "."));
              if (!Number.isFinite(base)) return;
              const next = base + (e.key === "ArrowUp" ? size : -size);
              commit(String(Number(next.toFixed(decimals))));
            }
          }}
        />
      )}
    </Labeled>
  );
}

/** Edits a millimeter value in the unit the user prefers. */
export function LengthInput({ valueMm, onChange, unit, min, ...rest }: {
  label: string; valueMm: number; onChange: (mm: number) => void; unit: Unit; min?: number;
}) {
  return (
    <NumberInput
      {...rest}
      suffix={unit}
      value={fromMm(valueMm, unit)}
      step={unit === "mm" ? 0.5 : 0.02}
      decimals={unit === "mm" ? 2 : 4}
      {...(min === undefined ? {} : { min: fromMm(min, unit) })}
      onChange={(v) => onChange(roundMm(toMm(v, unit)))}
    />
  );
}

export function Select<T extends string>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void; hint?: string;
}) {
  return (
    <Labeled label={label} {...(hint ? { hint } : {})}>
      {(id) => (
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      )}
    </Labeled>
  );
}

export function TextInput({ label, value, onChange, ...rest }: {
  label: string; value: string; onChange: (value: string) => void;
  type?: string; placeholder?: string; maxLength?: number; hint?: string; onBlur?: () => void;
}) {
  const { hint, ...input } = rest;
  return (
    <Labeled label={label} {...(hint ? { hint } : {})}>
      {(id) => (
        <input id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}
          autoComplete="off" spellCheck={false} {...input} />
      )}
    </Labeled>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 py-0.5">
      <input type="checkbox" className="size-4 accent-guide-deep" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Deleting takes a second click on the same spot instead of a dialog. */
export function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button className="btn btn-danger" onClick={() => (armed ? onDelete() : setArmed(true))} onBlur={() => setArmed(false)}>
      {armed ? "Click again to delete" : label}
    </button>
  );
}

export function Page({ title, intro, actions, children }: {
  title: string; intro?: string; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl px-10 py-8">
        <header className="mb-6 flex items-start justify-between gap-6">
          <div>
            <h1 className="text-2xl leading-8 font-semibold">{title}</h1>
            {intro && <p className="mt-1 max-w-[65ch] text-muted">{intro}</p>}
          </div>
          <div className="flex shrink-0 gap-2">{actions}</div>
        </header>
        {children}
      </div>
    </div>
  );
}
