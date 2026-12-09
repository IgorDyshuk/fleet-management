/** Customer-approved operation codes shared by mock and HTTP clients. */
export const orderOperationOptions = [
  { code: 'goods_delivery', name: 'Доставка товару' },
  { code: 'transport_to_morgue', name: 'Перевезення до моргу' },
  { code: 'home_to_cremation', name: 'Забір з дому на кремацію' },
  { code: 'morgue_to_cremation', name: 'Забір з моргу на кремацію' },
  { code: 'home_to_cemetery', name: 'Забір з дому на кладовище' },
  { code: 'morgue_to_cemetery', name: 'Забір з моргу на кладовище' },
] as const;

export type CurrentOrderOperationType = typeof orderOperationOptions[number]['code'];
export type LegacyOrderOperationType =
  | 'mortuary_pickup'
  | 'home_carry_out'
  | 'cemetery_procession'
  | 'cremation_transit';
export type OrderOperationType = CurrentOrderOperationType | LegacyOrderOperationType;

/** Legacy codes keep their original meaning when reading existing orders/history. */
export const orderOperationLabels: Readonly<Record<OrderOperationType, string>> = {
  goods_delivery: 'Доставка товару',
  transport_to_morgue: 'Перевезення до моргу',
  home_to_cremation: 'Забір з дому на кремацію',
  morgue_to_cremation: 'Забір з моргу на кремацію',
  home_to_cemetery: 'Забір з дому на кладовище',
  morgue_to_cemetery: 'Забір з моргу на кладовище',
  mortuary_pickup: 'Забір у морг',
  home_carry_out: 'Винос з дому',
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
};
