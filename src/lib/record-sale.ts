import { localISODate } from '../utils/format'
import type { SaleDraft } from './sale-form'
import { supabase } from './supabase'

function saleRpcArgs(draft: SaleDraft) {
  const keepCustomer = draft.paymentMode !== 'paid' || Boolean(draft.customerName)

  return {
    p_items: draft.items.map((item) => ({
      item_name: item.itemName,
      quantity: item.quantity,
      unit_price: item.unitPrice,
    })),
    p_amount_paid: draft.amountPaid,
    p_customer_name: keepCustomer ? draft.customerName : null,
    p_customer_phone: keepCustomer ? draft.customerPhone : null,
  }
}

export async function recordSale(draft: SaleDraft): Promise<void> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { error } = await supabase.rpc('record_sale', {
    ...saleRpcArgs(draft),
    p_sale_date: localISODate(),
  })

  if (error) {
    throw error
  }
}
