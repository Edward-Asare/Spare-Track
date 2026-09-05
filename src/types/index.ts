export type PaymentStatus = 'paid' | 'partial' | 'unpaid'

export type Customer = {
  id: string
  user_id: string
  name: string
  phone: string | null
  created_at: string
  updated_at: string
}

export type SaleItem = {
  id: string
  sale_id: string
  item_name: string
  quantity: number
  unit_price: number
  line_total: number
  created_at: string
}

export type Sale = {
  id: string
  user_id: string
  customer_id: string | null
  total_amount: number
  amount_paid: number
  outstanding_amount: number
  payment_status: PaymentStatus
  sale_date: string
  created_at: string
  updated_at: string
}

export type Payment = {
  id: string
  user_id: string
  customer_id: string
  sale_id: string
  amount: number
  payment_date: string
  created_at: string
}

export type SaleItemInput = {
  item_name: string
  quantity: number
  unit_price: number
}

type Timestamps = 'id' | 'created_at' | 'updated_at'
type Insert<T, Optional extends keyof T = never> = Omit<
  T,
  Extract<Timestamps, keyof T> | Optional
> &
  Partial<Pick<T, Extract<Timestamps, keyof T> | Optional>>
type Update<T> = Partial<T>

export type Database = {
  public: {
    Tables: {
      customers: {
        Row: Customer
        Insert: Insert<Customer, 'user_id'>
        Update: Update<Customer>
        Relationships: []
      }
      sales: {
        Row: Sale
        Insert: Insert<
          Sale,
          'user_id' | 'amount_paid' | 'outstanding_amount' | 'payment_status' | 'sale_date'
        >
        Update: Update<Sale>
        Relationships: [
          {
            foreignKeyName: 'sales_customer_id_fkey'
            columns: ['customer_id']
            isOneToOne: false
            referencedRelation: 'customers'
            referencedColumns: ['id']
          },
        ]
      }
      sale_items: {
        Row: SaleItem
        Insert: Insert<SaleItem, 'line_total'>
        Update: Update<SaleItem>
        Relationships: [
          {
            foreignKeyName: 'sale_items_sale_id_fkey'
            columns: ['sale_id']
            isOneToOne: false
            referencedRelation: 'sales'
            referencedColumns: ['id']
          },
        ]
      }
      payments: {
        Row: Payment
        Insert: Insert<Payment, 'user_id' | 'payment_date'>
        Update: Update<Payment>
        Relationships: [
          {
            foreignKeyName: 'payments_customer_id_fkey'
            columns: ['customer_id']
            isOneToOne: false
            referencedRelation: 'customers'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'payments_sale_id_fkey'
            columns: ['sale_id']
            isOneToOne: false
            referencedRelation: 'sales'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      find_or_create_customer: {
        Args: { p_name: string; p_phone?: string | null }
        Returns: string
      }
      record_sale: {
        Args: {
          p_items: SaleItemInput[]
          p_amount_paid: number
          p_customer_name?: string | null
          p_customer_phone?: string | null
          p_sale_date?: string
        }
        Returns: string
      }
      update_sale: {
        Args: {
          p_sale_id: string
          p_items: SaleItemInput[]
          p_amount_paid: number
          p_customer_name?: string | null
          p_customer_phone?: string | null
        }
        Returns: string
      }
      record_customer_payment: {
        Args: {
          p_customer_id: string
          p_amount: number
          p_payment_date?: string
        }
        Returns: {
          remaining_outstanding: number
          allocations: Array<{
            payment_id: string
            sale_id: string
            item_name: string
            amount: number
          }>
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}
