import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { priceServiceLine, withSurcharges } from '../lib/pricing'

const CartContext = createContext(null)

// A cart item looks like:
// {
//   cartId: string (local uuid),
//   service: full services row (pricing columns included),
//   values: { [requirementId]: string | File | File[] },
//   quantity: number (pages, copies, diplomas… for per-unit services),
//   express: boolean
// }
// Kept in memory only (not localStorage) because file inputs can't be
// serialized — the cart resets on a hard refresh. If persistence across
// reloads becomes a priority later, swap this for IndexedDB.
export function CartProvider({ children }) {
  const [items, setItems] = useState([])

  // The cart (and its selected files) would be lost on reload or tab
  // close, so ask the browser to confirm while it has content.
  useEffect(() => {
    if (items.length === 0) return undefined
    function warn(e) {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [items.length])

  // Adds a service and, optionally, linked procedures (translation, MINREX…)
  // that reuse its documents. Linked lines carry parentCartId and always
  // follow their parent, which is the order submit_order() expects.
  function addItem(service, values, { quantity = 1, express = false, surcharge = null, addons = [] } = {}) {
    const cartId = crypto.randomUUID()
    setItems((prev) => [
      ...prev,
      { cartId, service, values, quantity, express, surcharge },
      ...addons.map((addon) => ({
        cartId: crypto.randomUUID(),
        parentCartId: cartId,
        service: addon.service,
        values: {},
        quantity: addon.quantity || 1,
        express: false
      }))
    ])
    return cartId
  }

  // Removing a service also removes the procedures linked to it.
  function removeItem(cartId) {
    setItems((prev) => prev.filter((i) => i.cartId !== cartId && i.parentCartId !== cartId))
  }

  function clearCart() {
    setItems([])
  }

  const pricing = useMemo(() => {
    const lines = items.map((item) => ({
      cartId: item.cartId,
      ...withSurcharges(priceServiceLine(item.service, item.quantity, item.express), item.surcharge)
    }))
    return {
      lines,
      total: lines.reduce((sum, line) => sum + line.total, 0),
      hasQuoteItems: lines.some((line) => line.needsQuote)
    }
  }, [items])

  return (
    <CartContext.Provider
      value={{ items, addItem, removeItem, clearCart, total: pricing.total, pricing }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  return useContext(CartContext)
}
