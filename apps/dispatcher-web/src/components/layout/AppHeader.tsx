import { roleTabs } from "../../config/fleet";
import type { ApiMode } from "../../config/runtime";
import { cx } from "../../lib/classNames";
import type { Role } from "../../types/fleet";
import { Metric } from "../common/Metric";

type AppHeaderProps = {
  activeRole: Role;
  apiMode: ApiMode;
  queueCount: number;
  activeFleet: number;
  completedToday: number;
  notice: string;
  onRoleChange: (role: Role) => void;
  onResetDemo: () => void;
};

export function AppHeader({
  activeRole,
  apiMode,
  queueCount,
  activeFleet,
  completedToday,
  notice,
  onRoleChange,
  onResetDemo,
}: AppHeaderProps) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-500">Project Fleet</p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-950 sm:text-3xl">
              Диспетчеризація автопарку ритуального бюро
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-slate-600">
              Демо MVP: від дзвінка клієнта до призначення борта і виконання рейсу водієм.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center sm:min-w-96">
            <Metric label="У черзі" value={queueCount.toString()} tone="red" />
            <Metric label="Бортів у зміні" value={`${activeFleet}/7`} tone="green" />
            <Metric label="Завершено" value={completedToday.toString()} tone="blue" />
          </div>
        </div>

        <aside
          aria-label="Режим даних веб-демо"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <p className="font-semibold">Локальна демоверсія</p>
          <p className="mt-1">
            Замовлення, борти, рейси та зміни зберігаються тільки в пам&apos;яті
            браузера, не надсилаються на backend і скидаються після
            перезавантаження. {apiMode === "http"
              ? "HTTP підключено тільки для авторизації та користувачів."
              : "Backend у цьому режимі не використовується."}
          </p>
        </aside>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {roleTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onRoleChange(tab.id)}
                className={cx(
                  "min-w-44 rounded-lg border px-4 py-3 text-left transition",
                  activeRole === tab.id
                    ? "border-slate-950 bg-slate-950 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-400",
                )}
              >
                <span className="block text-sm font-semibold">{tab.label}</span>
                <span
                  className={cx(
                    "mt-0.5 block text-xs",
                    activeRole === tab.id ? "text-slate-300" : "text-slate-500",
                  )}
                >
                  {tab.description}
                </span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onResetDemo}
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm hover:border-slate-500"
          >
            Скинути демо
          </button>
        </div>

        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-900">
          {notice}
        </div>
      </div>
    </header>
  );
}
