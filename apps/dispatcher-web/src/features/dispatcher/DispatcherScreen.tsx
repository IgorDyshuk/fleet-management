import { useState } from "react";
import type { FormEvent } from "react";
import { Field } from "../../components/common/Field";
import {
  operationDurations,
  operationLabels,
  priorityLabels,
  sizeLabels,
} from "../../config/fleet";
import { initialForm } from "../../data/demo";
import { addMinutes, formatDuration } from "../../lib/time";
import type { BodySize, OperationType, OrderForm, Priority } from "../../types/fleet";
import { cx } from "../../lib/classNames";

type DispatcherScreenProps = {
  onCreateOrder: (form: OrderForm) => void;
};

export function DispatcherScreen({ onCreateOrder }: DispatcherScreenProps) {
  const [form, setForm] = useState<OrderForm>(initialForm);
  const presetEnd = addMinutes(form.startTime, operationDurations[form.operation]);

  function updateField<Key extends keyof OrderForm>(key: Key, value: OrderForm[Key]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCreateOrder(form);
  }

  return (
    <section>
      <form onSubmit={handleSubmit} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-500">Роль диспетчера</p>
            <h2 className="mt-1 text-2xl font-semibold text-slate-950">Новий бланк замовлення</h2>
            <p className="mt-2 text-sm text-slate-600">
              Диспетчер фіксує вхідний дзвінок і передає стандартизовану картку логісту.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            {(["urgent", "planned"] as Priority[]).map((priority) => (
              <button
                key={priority}
                type="button"
                onClick={() => updateField("priority", priority)}
                className={cx(
                  "rounded-md px-4 py-2 text-sm font-semibold",
                  form.priority === priority ? "bg-slate-950 text-white shadow-sm" : "text-slate-600",
                )}
              >
                {priorityLabels[priority]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Field label="Дата">
            <input
              type="date"
              value={form.date}
              onChange={(event) => updateField("date", event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          <Field label="Час початку">
            <input
              type="time"
              value={form.startTime}
              onChange={(event) => updateField("startTime", event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          <Field label="Адреса подачі">
            <input
              value={form.pickup}
              onChange={(event) => updateField("pickup", event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          <Field label="Адреса доставки">
            <input
              value={form.dropoff}
              onChange={(event) => updateField("dropoff", event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          <Field label="Ім'я замовника">
            <input
              value={form.clientName}
              onChange={(event) => updateField("clientName", event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          <Field label="Телефон">
            <input
              value={form.phone}
              onChange={(event) => updateField("phone", event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          <Field label="Габарит">
            <select
              value={form.size}
              onChange={(event) => updateField("size", event.target.value as BodySize)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="standard">{sizeLabels.standard}</option>
              <option value="xl">{sizeLabels.xl}</option>
            </select>
          </Field>
          <Field label="Тип операції">
            <select
              value={form.operation}
              onChange={(event) => updateField("operation", event.target.value as OperationType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              {Object.entries(operationLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Коментар" wide>
            <textarea
              value={form.comment}
              onChange={(event) => updateField("comment", event.target.value)}
              rows={4}
              className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600">
            Автопресет: {operationLabels[form.operation]} займає {formatDuration(operationDurations[form.operation])}.
            Система запропонує слот {form.startTime} - {presetEnd}.
          </p>
          <button
            type="submit"
            className="rounded-lg bg-slate-950 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            Сформувати бланк і передати логісту
          </button>
        </div>
      </form>
    </section>
  );
}
