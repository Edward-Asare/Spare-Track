import type { SaleItem } from '../types'
import { formatCedis } from '../utils/format'

export function saleItemsLabel(items: Array<{ item_name: string }>): string {
  if (items.length === 0) {
    return 'No items'
  }

  if (items.length === 1) {
    return items[0].item_name.trim() || '1 item'
  }

  return `${items.length} items`
}

export function formatSaleItemLine(
  item: Pick<SaleItem, 'item_name' | 'quantity' | 'unit_price' | 'line_total'>,
): string {
  return `${item.item_name} × ${item.quantity} @ ${formatCedis(item.unit_price)} = ${formatCedis(item.line_total)}`
}
