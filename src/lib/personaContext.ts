import type { Order, Persona } from '../types';
import {
  formatCurrencyBreakdown,
  formatOrderAmountWithCurrency,
  type UnifiedSellerStats,
} from './sellerStats';

export const STORE_MANAGER_PERSONA_ID = 'proton-store-manager' as const;

const MAX_CONTEXT_TITLE_LEN = 120;

/**
 * Strips line breaks/control characters and caps length so listing titles cannot
 * inject extra structured lines into the Store Manager system context.
 */
function sanitizeContextText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/"/g, "'")
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > MAX_CONTEXT_TITLE_LEN
    ? `${cleaned.slice(0, MAX_CONTEXT_TITLE_LEN - 1)}…`
    : cleaned;
}

/**
 * Formats a short non-PII reference suffix (matches quick-action chips in PersonasView).
 */
function formatShortOrderRef(orderId: unknown): string {
  if (typeof orderId !== 'string') return '------';
  const trimmed = orderId.trim();
  if (!trimmed) return '------';
  return trimmed.slice(-6);
}

/**
 * Authoritative identity check for the built-in Store Manager system persona.
 * Strictly checks the canonical identifier and never relies on display name,
 * Georgian label, role, or description.
 */
export function isStoreManagerPersona(
  persona: Pick<Persona, 'id'> | null | undefined
): boolean {
  return Boolean(
    persona &&
      typeof persona.id === 'string' &&
      persona.id === STORE_MANAGER_PERSONA_ID
  );
}

/**
 * Builds the minimized store telemetry context strictly for `proton-store-manager`.
 *
 * Explicitly excludes buyer PII and untrusted buyer free-text:
 * - No `buyerId`
 * - No `buyerName`
 * - No `shippingDetails` / `deliveryAddress`
 * - No `buyerInstructions`
 * - No full raw Firestore order document IDs
 */
export function buildStoreManagerContext(
  sellerStats: UnifiedSellerStats,
  options?: {
    formatOrderAmount?: (order: Order) => string;
  }
): string {
  const formatAmount = options?.formatOrderAmount ?? formatOrderAmountWithCurrency;
  const lowStockItems = Array.isArray(sellerStats.lowStockItems)
    ? sellerStats.lowStockItems
    : [];
  const pendingOrders = Array.isArray(sellerStats.pendingOrders)
    ? sellerStats.pendingOrders
    : [];

  const lowStockLine =
    lowStockItems.length > 0
      ? lowStockItems
          .map(
            (i) =>
              `${sanitizeContextText(i.title, 'Market Listing')} (Qty: ${Number(i.quantity) || 0})`
          )
          .join(', ')
      : 'All listings sufficiently stocked';

  const pendingOrdersBlock =
    pendingOrders.length > 0
      ? `• Pending Orders Summary:\n${pendingOrders
          .map((o) => {
            const ref = formatShortOrderRef(o.id);
            const title = sanitizeContextText(o.itemTitle, 'Market Listing');
            const amount = formatAmount(o);
            const status = sanitizeContextText(o.status, 'pending');
            return `  - Order #${ref} | Item: "${title}" | Amount: ${amount} | Status: ${status}`;
          })
          .join('\n')}`
      : '• Pending Orders Summary: None';

  return `
[REAL-TIME MERCHANT STORE TELEMETRY & CONTEXT]
• Completed Sales Revenue: ${formatCurrencyBreakdown(sellerStats.revenueByCurrency, 'salesRevenue')}
• Today's Sales Revenue: ${formatCurrencyBreakdown(sellerStats.revenueByCurrency, 'todaySalesRevenue')}
• Active Listings Count: ${sellerStats.activeListingCount}
• Low Stock Inventory Items (${lowStockItems.length}): ${lowStockLine}
• Order Pipeline Status: ${sellerStats.pendingOrderCount} Pending Fulfillment, ${sellerStats.completedOrderCount} Completed Orders
• Shoppable Video Clips Sales: ${sellerStats.clipOrdersCount} completed orders (${formatCurrencyBreakdown(sellerStats.clipRevenueByCurrency)})
${pendingOrdersBlock}
`.trim();
}

/**
 * Builds the `globalInstruction` string passed to `chatWithPersona`.
 * Only attaches minimized store context when the active persona is the canonical
 * `proton-store-manager` ID. All other system and custom personas receive only
 * the user's optional global AI instruction.
 */
export function buildPersonaGlobalInstruction(params: {
  persona: Pick<Persona, 'id'> | null | undefined;
  sellerStats: UnifiedSellerStats;
  customGlobalInstruction?: string;
  formatOrderAmount?: (order: Order) => string;
}): string {
  const parts: string[] = [];

  if (isStoreManagerPersona(params.persona)) {
    parts.push(
      buildStoreManagerContext(params.sellerStats, {
        formatOrderAmount: params.formatOrderAmount,
      })
    );
  }

  const trimmedGlobal =
    typeof params.customGlobalInstruction === 'string'
      ? params.customGlobalInstruction.trim()
      : '';
  if (trimmedGlobal) {
    parts.push(trimmedGlobal);
  }

  return parts.join('\n\n');
}
