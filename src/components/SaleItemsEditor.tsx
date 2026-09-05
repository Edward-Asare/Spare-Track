import { Button } from './ui/Button'
import { Input } from './ui/Input'
import type { SaleLineErrors, SaleLineValues } from '../lib/sale-form'
import { formatCedis } from '../utils/format'

export function SaleItemsEditor({
  items,
  lineTotals,
  itemErrors,
  itemsError,
  disabled,
  idPrefix = '',
  onChangeItem,
  onAddItem,
  onRemoveItem,
}: {
  items: SaleLineValues[]
  lineTotals: Array<number | null>
  itemErrors?: SaleLineErrors[]
  itemsError?: string
  disabled: boolean
  idPrefix?: string
  onChangeItem: (index: number, patch: Partial<SaleLineValues>) => void
  onAddItem: () => void
  onRemoveItem: (index: number) => void
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-3 text-base font-medium text-stone-700">Items</legend>

      {itemsError ? (
        <p className="mb-3 text-sm text-red-600" role="alert">
          {itemsError}
        </p>
      ) : null}

      <div className="space-y-3">
        {items.map((item, index) => {
          const errors = itemErrors?.[index]
          const lineTotal = lineTotals[index] ?? null

          return (
            <div
              key={item.key}
              className="space-y-3 rounded-xl border border-stone-200 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-stone-500">Item {index + 1}</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onRemoveItem(index)}
                  disabled={disabled}
                >
                  Remove
                </Button>
              </div>

              <Input
                id={`${idPrefix}item-${index}-name`}
                name={`itemName-${index}`}
                label="Item Name"
                placeholder="Brake Pad"
                autoComplete="off"
                autoCapitalize="words"
                value={item.itemName}
                onChange={(event) => onChangeItem(index, { itemName: event.target.value })}
                error={errors?.itemName}
                disabled={disabled}
              />

              <div className="grid grid-cols-2 gap-3">
                <Input
                  id={`${idPrefix}item-${index}-quantity`}
                  name={`quantity-${index}`}
                  label="Quantity"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="1"
                  value={item.quantity}
                  onChange={(event) => onChangeItem(index, { quantity: event.target.value })}
                  error={errors?.quantity}
                  disabled={disabled}
                />
                <Input
                  id={`${idPrefix}item-${index}-unit-price`}
                  name={`unitPrice-${index}`}
                  label="Unit Price"
                  prefix="GH₵"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={item.unitPrice}
                  onChange={(event) => onChangeItem(index, { unitPrice: event.target.value })}
                  error={errors?.unitPrice}
                  disabled={disabled}
                />
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm text-stone-500">Line Total</p>
                <p className="text-base font-semibold tabular-nums text-stone-900">
                  {lineTotal === null ? '—' : formatCedis(lineTotal)}
                </p>
              </div>
            </div>
          )
        })}
      </div>

      <Button
        id={`${idPrefix}add-item`}
        type="button"
        variant="secondary"
        className="mt-3 w-full"
        onClick={onAddItem}
        disabled={disabled}
      >
        Add Item
      </Button>
    </fieldset>
  )
}
