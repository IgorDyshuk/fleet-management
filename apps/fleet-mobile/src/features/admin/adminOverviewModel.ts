import type { SymbolViewProps } from 'expo-symbols';

export interface AdminMetricCardModel {
  accent: 'blue' | 'green' | 'red';
  current: number;
  fallback: string;
  icon: SymbolViewProps['name'];
  label: string;
  status: string;
  total?: number;
}

export interface AdminAttentionEvent {
  /** Current pickup time, not the timestamp when an overdue reason was detected. */
  pickupOverdue?: { scheduledAt: string | null };
  description: string;
  elapsed: string;
  id: string;
  occurredAt: string;
  severity: 'danger' | 'warning';
  targetId: string;
  targetType: 'order' | 'vehicle';
  title: string;
  badge: string;
  actorName?: string;
  actorRole?: string;
  comment?: string;
  driver?: {
    fullName: string;
    phone?: string;
  };
  problem?: string;
  updatedAt?: string;
  vehicle?: {
    name?: string;
    registrationNumber?: string;
  };
}

export interface AdminRecentEvent {
  accent: 'blue' | 'green' | 'orange' | 'red';
  description: string;
  fallback: string;
  icon: SymbolViewProps['name'];
  id: string;
  occurredAt: string;
  /** Mock-only review cards may be kept off the compact overview preview. */
  showInOverview?: boolean;
  time: string;
  title: string;
  targetId?: string;
  targetType?: 'order' | 'user' | 'vehicle';
}

export interface AdminOverviewModel {
  attentionEvents: AdminAttentionEvent[];
  metrics: AdminMetricCardModel[];
  recentEvents: AdminRecentEvent[];
}

export interface AdminRecentEventsPage {
  hasMore: boolean;
  items: AdminRecentEvent[];
  nextCursor: string | null;
}

export interface AdminRecentEventsPageOptions {
  cursor?: string | null;
  limit?: number;
}

export interface AdminOverviewService {
  readonly pollingIntervalMs?: number;
  getOverview(): Promise<AdminOverviewModel>;
  listRecentEventsPage?(
    options?: AdminRecentEventsPageOptions,
  ): Promise<AdminRecentEventsPage>;
  subscribe?(listener: () => void): () => void;
}

export const mockAdminOverview: AdminOverviewModel = {
  metrics: [
    {
      accent: 'green',
      current: 12,
      fallback: '👥',
      icon: {
        ios: 'person.2',
        android: 'group',
        web: 'group',
      },
      label: 'Водії у зміні',
      status: 'Активно',
      total: 18,
    },
    {
      accent: 'green',
      current: 7,
      fallback: '🚘',
      icon: {
        ios: 'car',
        android: 'directions_car',
        web: 'directions_car',
      },
      label: 'Вільні авто',
      status: 'Готові до рейсу',
      total: 12,
    },
    {
      accent: 'blue',
      current: 28,
      fallback: '☑',
      icon: {
        ios: 'checklist',
        android: 'assignment_turned_in',
        web: 'assignment_turned_in',
      },
      label: 'Активні замовлення',
      status: 'В роботі',
    },
    {
      accent: 'red',
      current: 3,
      fallback: '!',
      icon: {
        ios: 'exclamationmark.triangle',
        android: 'warning',
        web: 'warning',
      },
      label: 'Проблемні ситуації',
      status: 'Потребують уваги',
    },
  ],
  attentionEvents: [
    {
      actorName: 'Олег Петренко',
      actorRole: 'Водій',
      badge: 'Ремонт',
      comment: 'Потрібна діагностика перед виїздом.',
      description: 'Двигун: Двигун',
      driver: {
        fullName: 'Олег Петренко',
      },
      elapsed: '10 хв',
      id: 'attention-vehicle-aa-8899',
      occurredAt: '2026-07-23T18:50:00.000Z',
      problem: 'Двигун: Двигун',
      severity: 'danger',
      targetId: 'vehicle-aa-8899',
      targetType: 'vehicle',
      title: 'Борт AA 8899 PP',
      updatedAt: '2026-07-23T18:55:00.000Z',
      vehicle: {
        name: 'Volkswagen Crafter',
        registrationNumber: 'AA 8899 PP',
      },
    },
    {
      badge: 'Прострочено',
      description: 'Час подачі прострочено на 15 хв',
      elapsed: '15 хв',
      id: 'attention-order-276',
      occurredAt: '2026-07-23T18:35:00.000Z',
      severity: 'warning',
      targetId: 'order-276',
      targetType: 'order',
      title: 'Замовлення №276',
    },
  ],
  recentEvents: [
    {
      accent: 'blue',
      description: 'PF-2026-01246 · Олег Петренко · Виконавців призначено → Виконується',
      fallback: '↔',
      icon: {
        ios: 'arrow.triangle.2.circlepath',
        android: 'sync_alt',
        web: 'sync_alt',
      },
      id: 'recent-order-status-in-progress',
      occurredAt: '2026-07-23T18:57:00.000Z',
      targetId: 'mock-order-1246',
      targetType: 'order',
      time: '18:57',
      title: 'Статус замовлення змінено',
    },
    {
      accent: 'blue',
      description: 'PF-2026-01247 · Марія Коваль · Очікує логіста → Виконавців призначено',
      fallback: '↔',
      icon: {
        ios: 'arrow.triangle.2.circlepath',
        android: 'sync_alt',
        web: 'sync_alt',
      },
      id: 'recent-order-status-assigned',
      occurredAt: '2026-07-23T18:54:00.000Z',
      targetId: 'mock-order-1247',
      targetType: 'order',
      time: '18:54',
      title: 'Статус замовлення змінено',
    },
    {
      accent: 'blue',
      description: 'Іван Петренко · PF-2026-01248 · Час подачі: 15:20 → 16:00',
      fallback: '✎',
      icon: {
        ios: 'pencil',
        android: 'edit',
        web: 'edit',
      },
      id: 'recent-order-updated',
      occurredAt: '2026-07-23T18:50:00.000Z',
      targetId: 'mock-order-1248',
      targetType: 'order',
      time: '18:50',
      title: 'Дані замовлення оновлено',
    },
    {
      accent: 'green',
      description: 'PF-2026-01248 · Диспетчер Іван Петренко',
      fallback: '+',
      icon: {
        ios: 'document.badge.plus',
        android: 'note_add',
        web: 'note_add',
      },
      id: 'recent-order-created',
      occurredAt: '2026-07-23T18:47:00.000Z',
      targetId: 'mock-order-1248',
      targetType: 'order',
      time: '18:47',
      title: 'Створено замовлення',
    },
    {
      accent: 'red',
      description: 'PF-2026-01244 · Диспетчер Іван Петренко · Очікує логіста → Скасовано',
      fallback: '×',
      icon: {
        ios: 'xmark.circle',
        android: 'cancel',
        web: 'cancel',
      },
      id: 'recent-order-cancelled',
      occurredAt: '2026-07-23T18:46:00.000Z',
      targetId: 'mock-order-1244',
      targetType: 'order',
      time: '18:46',
      title: 'Замовлення скасовано',
    },
    {
      accent: 'green',
      description: 'Ігор Мельник · Водій',
      fallback: '👥',
      icon: {
        ios: 'person.2',
        android: 'group',
        web: 'group',
      },
      id: 'recent-user-created',
      occurredAt: '2026-07-23T18:45:00.000Z',
      time: '18:45',
      title: 'Користувача створено',
    },
    {
      accent: 'blue',
      description: 'AA 5566 OC завершив ремонт',
      fallback: '🚘',
      icon: {
        ios: 'car',
        android: 'directions_car',
        web: 'directions_car',
      },
      id: 'recent-vehicle-ready',
      occurredAt: '2026-07-23T18:20:00.000Z',
      time: '18:20',
      title: 'Борт повернуто в роботу',
    },
    {
      accent: 'orange',
      description: 'PF-2026-01245 · Олег Петренко · Виконується → Завершено',
      fallback: '☑',
      icon: {
        ios: 'checklist',
        android: 'assignment_turned_in',
        web: 'assignment_turned_in',
      },
      id: 'recent-order-completed',
      occurredAt: '2026-07-23T17:50:00.000Z',
      targetId: 'mock-order-1245',
      targetType: 'order',
      time: '17:50',
      title: 'Статус замовлення змінено',
    },
  ],
};

export class MockAdminOverviewService implements AdminOverviewService {
  async getOverview(): Promise<AdminOverviewModel> {
    return structuredClone(mockAdminOverview);
  }
}

export const mockAdminOverviewService = new MockAdminOverviewService();
