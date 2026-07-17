import { demoDate } from "../config/fleet";
import type { Order } from "../types/fleet";

export function toMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function fromMinutes(total: number) {
  const normalized = ((total % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function addMinutes(time: string, minutes: number) {
  return fromMinutes(toMinutes(time) + minutes);
}

export function sortByStart(a: Order, b: Order) {
  return toMinutes(a.startTime) - toMinutes(b.startTime);
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours && rest) return `${hours} год ${rest} хв`;
  if (hours) return `${hours} год`;
  return `${rest} хв`;
}

export function formatDate(date: string) {
  if (date === demoDate) return "Сьогодні";
  return date.split("-").reverse().join(".");
}

export function orderSlot(order: Order) {
  return `${order.startTime} - ${order.endTime}`;
}
