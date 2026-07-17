import type { ReactNode } from "react";
import { cx } from "../../lib/classNames";

type FieldProps = {
  label: string;
  children: ReactNode;
  wide?: boolean;
};

export function Field({ label, children, wide = false }: FieldProps) {
  return (
    <label className={cx("block", wide && "md:col-span-2")}>
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      {children}
    </label>
  );
}
