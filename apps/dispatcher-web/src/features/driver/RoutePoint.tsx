type RoutePointProps = {
  label: string;
  title: string;
  value: string;
};

export function RoutePoint({ label, title, value }: RoutePointProps) {
  return (
    <div className="grid grid-cols-[2.25rem_1fr] gap-3">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-950 text-sm font-semibold text-white">
        {label}
      </span>
      <div>
        <p className="text-xs font-semibold uppercase text-slate-400">{title}</p>
        <p className="mt-1 text-sm font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}
