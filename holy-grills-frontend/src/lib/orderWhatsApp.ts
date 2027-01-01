import { msg } from '@/lib/messages';

export function canConfirmOrderOnWhatsApp(order: any): boolean {
  return !!order?.id && !!order?.campus_id && ['paid', 'partially_refunded'].includes(order.payment_status) &&
    !['cancelled', 'refunded', 'payment_failed'].includes(order.status) && Array.isArray(order.order_items) && order.order_items.length > 0;
}

/** Saved meal/customisation names only: no prices, address or private tracking tokens. */
export function orderWhatsAppMessage(order: any): string {
  const quantity = (value: unknown) => Math.max(1, Number(value) || 1);
  const items = (order.order_items || []).map((item: any) => {
    const count = quantity(item.quantity);
    const lines = [`${count}× ${item.name_snapshot || ''}`];
    for (const variation of item.selected_variations || []) {
      if (variation.option_name) lines.push(`  ${variation.option_name}`);
    }
    for (const addon of item.order_addon_selections || []) {
      if (addon.name_snapshot) lines.push(`  + ${count * quantity(addon.quantity)}× ${addon.name_snapshot}`);
    }
    return lines.join('\n');
  }).join('\n');
  const reference = order.order_number || String(order.id).slice(0, 8).toUpperCase();
  return msg('FE_ORDER_WHATSAPP_BODY', "Hi Holy Grills! I've paid for order #{reference}.\n\n{items}\n\nPlease confirm you have my order. Thank you!", { reference, items });
}
