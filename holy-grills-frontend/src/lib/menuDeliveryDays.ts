import { msg } from '@/lib/messages';
/** Delivery-day groups are display/selection only; the server prices and admits. */
export const ALL_MENU_DAYS = [1, 2, 3, 4, 5, 6, 7];
const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function itemDeliveryDays(item: any): number[] {
  const value = item?.campus_availability?.available_weekdays;
  return Array.isArray(value) && value.length ? ALL_MENU_DAYS.filter(day => value.includes(day)) : ALL_MENU_DAYS;
}
export function deliveryDayLabel(days: number[]): string {
  if (days.length === 7) return msg('FE_MENU_EVERYDAY_MEALS', 'Everyday meals');
  if (days.length && days.every(day => day >= 6)) return msg('FE_MENU_WEEKEND_TAG', 'Weekend only');
  return msg('FE_MENU_DAYS_ONLY', '{days} only', { days: days.map(day => names[day - 1]).join(', ') });
}
export function dateMatchesDays(value: string | undefined, days: number[]): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const weekday = new Date(value + 'T12:00:00Z').getUTCDay() || 7;
  return days.includes(weekday);
}
export function cartDeliveryPlan(items: any[], selected = 'all') {
  const byDays = new Map<string, { id: string; days: number[]; label: string; items: any[] }>();
  for (const item of items) {
    const days = itemDeliveryDays(item.menu_items || item.menu_item || {});
    const id = days.join(',');
    if (!byDays.has(id)) byDays.set(id, { id, days, label: deliveryDayLabel(days), items: [] });
    byDays.get(id)!.items.push(item);
  }
  const groups = [...byDays.values()];
  const chosen = groups.find(group => group.id === selected);
  const included = chosen?.items || items;
  const days = ALL_MENU_DAYS.filter(day => included.every(item => itemDeliveryDays(item.menu_items || item.menu_item || {}).includes(day)));
  return { groups, items: included, days, selection: chosen?.id || 'all',
    restricted: included.some(item => itemDeliveryDays(item.menu_items || item.menu_item || {}).length < 7),
    split: included.length !== items.length, incompatible: !!items.length && !days.length };
}
