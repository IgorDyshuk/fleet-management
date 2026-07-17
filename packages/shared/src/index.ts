/**
 * Общие платформонезависимые типы и константы Project Fleet.
 * В этот пакет нельзя добавлять зависимости от React, React Native или браузерного DOM.
 */

export type UserRole = "dispatcher" | "logist" | "driver" | "admin";

export const PROJECT_TIME_ZONE = "Europe/Kyiv" as const;
