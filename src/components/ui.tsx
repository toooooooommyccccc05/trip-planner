"use client";

import { Trash2 } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import type { Light } from "@/types";

type Tone = "primary" | "plain" | "danger";
const TONES: Record<Tone, string> = {
  primary: "bg-accent text-on-accent font-bold hover:brightness-110",
  plain: "bg-surface text-ink border border-rule hover:border-accent",
  danger: "bg-surface text-bad border border-rule hover:border-bad",
};

export function Button({ tone = "plain", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md px-3 text-sm whitespace-nowrap disabled:opacity-50 ${TONES[tone]} ${className}`}
    />
  );
}

export function IconButton({ label, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={`inline-flex size-10 shrink-0 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-ink disabled:opacity-30 ${className}`}
    />
  );
}

export function DeleteButton({ name, className = "", onClick }: { name: string; className?: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={`刪除 ${name}`} onClick={onClick}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded px-2 text-sm font-bold text-bad hover:bg-bad-bg ${className}`}>
      <Trash2 size={16} aria-hidden />刪除
    </button>
  );
}

const CONTROL =
  "w-full min-w-0 min-h-10 rounded-md border border-rule bg-surface px-2.5 text-base sm:text-sm text-ink placeholder:text-muted/70";

export function Field({ label, hint, error, children, className = "" }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1 block text-xs font-bold text-muted">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-bad">{error}</span>}
    </label>
  );
}

export function Input({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={`${CONTROL} ${className}`} />;
}

export function Select({ className = "", ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={`${CONTROL} ${className}`} />;
}

export const LIGHT_LABEL: Record<Light, string> = { green: "營業中", yellow: "待確認", red: "有衝突" };
const LIGHT_CLASS: Record<Light, string> = {
  green: "bg-ok-bg text-ok",
  yellow: "bg-warn-bg text-warn",
  red: "bg-bad-bg text-bad",
};
const DOT_CLASS: Record<Light, string> = { green: "bg-ok", yellow: "bg-warn", red: "bg-bad" };

/** 顏色之外也用形狀區分：圓 = 營業、菱形 = 待確認、方 = 衝突 */
export function LightDot({ light, className = "" }: { light: Light; className?: string }) {
  const shape = light === "green" ? "rounded-full" : light === "yellow" ? "rotate-45 rounded-[1px]" : "rounded-[1px]";
  return <span aria-hidden className={`inline-block size-2.5 shrink-0 ${shape} ${DOT_CLASS[light]} ${className}`} />;
}

export function LightChip({ light }: { light: Light }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-bold whitespace-nowrap ${LIGHT_CLASS[light]}`}>
      <LightDot light={light} />
      {LIGHT_LABEL[light]}
    </span>
  );
}
