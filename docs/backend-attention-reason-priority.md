# Backend-контракт: приоритет причин «Потребує уваги»

Статус: обязательный контракт для backend-проекции заказов логиста
Последнее обновление: 11 августа 2026 года

Связанные документы:

- [backend-logist-implementation.md](backend-logist-implementation.md)
- [backend-attention-reason-resolution.md](backend-attention-reason-resolution.md)
- [logist-attention-reasons.md](logist-attention-reasons.md)
- [mobile-logist-workspace-architecture.md](mobile-logist-workspace-architecture.md)

## 1. Главное правило

Потребує уваги — это не отдельный статус заказа и не замена поля priority.
Это набор независимых операционных причин внутри заказа.

Backend не должен заменять одну активную причину другой. Если у заказа
одновременно просрочено время подачи и диспетчер изменил критичные данные,
обе причины остаются активными:

    pickup_overdue + order_changed

Причина считается активной только при resolvedAt = null. Закрытые причины не
удаляются: они остаются в истории с resolvedAt и resolvedBy.

## 2. Канонические коды и модель

Backend использует только следующие коды:

    type AttentionReasonCode =
      | 'pickup_overdue'
      | 'pickup_soon'
      | 'driver_rejected'
      | 'driver_confirmation_timeout'
      | 'resource_unavailable'
      | 'assignment_conflict'
      | 'order_changed'
      | 'manual_attention';

Минимальная модель причины:

    interface AttentionReason {
      id: string;
      orderId: string;
      code: AttentionReasonCode;
      source: 'dispatcher' | 'driver' | 'logist' | 'system';
      summary: string;
      details: Record<string, unknown> | null;
      detectedAt: string;
      resolvedAt: string | null;
      resolvedBy: ActorSummary | null;
    }

Классификация, приоритет и правила закрытия используют code и details, а не
поиск фраз в summary.

## 3. Фиксированный operational rank

Когда активны несколько причин, основной причиной для карточки и порядка
отображения считается следующий rank:

| Rank | Код | Короткий бейдж |
| ---: | --- | --- |
| 1 | pickup_overdue | Подача минула |
| 2 | resource_unavailable | Борт недоступний |
| 3 | driver_rejected | Водій відмовив |
| 3 | driver_confirmation_timeout | Без відповіді |
| 4 | assignment_conflict | Конфлікт графіка |
| 5 | order_changed | Зміни замовлення |
| 6 | manual_attention | Нове призначення |
| 7 | pickup_soon | Скоро подача |

Чем меньше rank, тем серьёзнее причина.

Этот rank не меняет order.priority = urgent | planned. Плановый заказ с
pickup_overdue остаётся плановым, но просроченность является его основной
причиной внимания.

## 4. Проекция для API

Backend должен возвращать все активные причины в attentionReasons, а не только
основную:

    {
      "id": "order-1247",
      "priority": "planned",
      "status": "assigned",
      "attentionReasons": [
        { "code": "pickup_overdue", "resolvedAt": null },
        {
          "code": "order_changed",
          "resolvedAt": null,
          "details": {
            "changedFields": ["scheduledAt", "pickupAddress"]
          }
        }
      ]
    }

Дополнительное поле primaryAttentionReason допускается для оптимизации, но не
заменяет полный массив attentionReasons. Если поле не передано, mobile
вычисляет основную причину по этому же rank.

Заказ появляется в очереди один раз, даже если активны несколько причин.

## 5. Сортировка очереди

Для GET /api/v1/logist/orders backend сортирует attention-заказы так:

1. operational rank основной активной причины;
2. scheduledAt по возрастанию;
3. updatedAt по убыванию;
4. стабильный id как последний tie-breaker.

Operational rank не заменяется бизнес-приоритетом urgent/planned. Фильтр
attentionReason должен искать по всем активным причинам, а не только по
primaryAttentionReason. Поэтому заказ с основной pickup_overdue должен
находиться и по фильтру order_changed.

## 6. Временные причины

pickup_soon и pickup_overdue взаимоисключающие:

    scheduledAt > now
      и scheduledAt <= now + 2 часа -> pickup_soon

    scheduledAt <= now -> pickup_overdue

При наступлении scheduledAt backend worker в одной транзакции:

1. блокирует актуальную версию заказа;
2. закрывает активную pickup_soon;
3. создаёт одну активную pickup_overdue;
4. сохраняет details.overdueMinutes;
5. увеличивает order.version;
6. добавляет history/audit;
7. публикует одно order.updated через outbox.

Одновременные pickup_soon и pickup_overdue запрещены. Worker должен быть
идемпотентным при retry и параллельных запусках. Повторная обработка не
создаёт вторую активную pickup_overdue и не увеличивает version повторно.

Для completed и cancelled временные причины закрываются автоматически и
больше не создаются.

## 7. Закрытие причин командами

Команда закрывает только причины, которые она действительно устраняет:

| Команда | Закрывает | Оставляет активными |
| --- | --- | --- |
| assignment-review/confirm | order_changed | временные и независимые причины |
| reassign / assignVehicle | assignment-specific причины и order_changed | pickup_overdue, pickup_soon |
| подтверждение текущего борта | только order_changed | просроченность и остальные причины |
| PATCH диспетчера | ничего автоматически не закрывает | все независимые причины |
| завершение заказа | временные причины | история причин |
| отмена заказа | временные причины | история причин |

Новое назначение не отменяет факт просроченного времени подачи. Поэтому
pickup_overdue остаётся активной после выбора другого борта.

## 8. Накопление order_changed

Для критичных изменений уже назначенного заказа backend создаёт одну активную
order_changed и накапливает diff:

    details: {
      changedFields: ['scheduledAt', 'pickupAddress'],
      changes: [
        {
          field: 'scheduledAt',
          before: '2026-08-10T08:30:00.000Z',
          after: '2026-08-10T09:00:00.000Z'
        }
      ]
    }

Повторное сохранение до решения логиста:

- не создаёт вторую active order_changed;
- добавляет новые поля в changedFields;
- сохраняет исходное before;
- обновляет последнее after;
- создаёт одну history-запись на каждое сохранение.

Возврат всех накопленных полей к baseline закрывает order_changed в том же
PATCH. Частичный возврат закрывает только соответствующее изменение.

## 9. Concurrency и идемпотентность

Команды, меняющие причины, требуют expectedVersion и Idempotency-Key.
Backend гарантирует:

- две параллельные команды не создают дубли активных причин;
- повтор idempotent-запроса возвращает прежний результат;
- version увеличивается один раз на фактическую транзакцию;
- history и outbox создаются атомарно;
- разрешение одной причины не закрывает остальные.

На уровне базы нужны ограничения или эквивалентные транзакционные проверки:

- не более одной активной pickup_soon на заказ;
- не более одной активной pickup_overdue на заказ;
- не более одной активной причины assignment-группы;
- уникальный idempotency key в области команды.

## 10. Граница ответственности frontend

Frontend показывает один короткий бейдж основной причины, отдельные бейджи
priority/class/status и полный набор причин в detail/accessibility.

Frontend не закрывает причины локально в production и не создаёт временные
причины самостоятельно. Backend остаётся источником истины для active/resolved,
времени подачи, rank, сортировки и history.

## 11. Обязательные integration-тесты

1. pickup_overdue и order_changed возвращаются одновременно.
2. Основной причиной становится pickup_overdue.
3. pickup_soon заменяется на pickup_overdue ровно один раз.
4. Две временные причины одновременно невозможны.
5. completed/cancelled закрывают временные причины.
6. Фильтр по вторичной причине находит заказ.
7. Список возвращает одну карточку на заказ.
8. Сортировка соблюдает operational rank.
9. Review закрывает только order_changed.
10. Reassign закрывает assignment-причины, но оставляет просроченность.
11. Несколько PATCH накапливают changedFields без дублей.
12. Возврат диспетчера к baseline закрывает order_changed.
13. Повтор idempotency key не создаёт новую запись.
14. Конфликт expectedVersion не меняет order, reasons, history или outbox.
15. Успешная транзакция публикует одно order.updated.
