import { cx } from "../../lib/classNames";

type MetricProps = {
  label: string;
  value: string;
  tone: "red" | "green" | "blue";
};

export function Metric({ label, value, tone }: MetricProps) {
  const toneClass = {
    red: "border-red-100 bg-red-50 text-red-700",
    green: "border-emerald-100 bg-emerald-50 text-emerald-700",
    blue: "border-blue-100 bg-blue-50 text-blue-700",
  }[tone];

  return (
    <div className={cx("rounded-lg border p-3", toneClass)}>
      <p className="text-xl font-semibold">{value}</p>
      <p className="mt-1 text-xs font-medium">{label}</p>
    </div>
  );
}
