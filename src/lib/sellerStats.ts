import { Listing, Order } from '../types';

export interface CurrencyRevenueSummary {
  currency: string;
  salesRevenue: number;
  platformFeeEstimate: number;
  taxReserveEstimate: number;
  todaySalesRevenue: number;
  monthlySalesRevenue: number;
  orderCount: number;
}

export interface UnifiedSellerStats {
  activeListings: Listing[];
  inactiveListings: Listing[];
  draftListings: Listing[];
  activeListingCount: number;
  lowStockItems: { id: string; title: string; quantity: number }[];
  lowStockItemsCount: number;
  pendingOrders: Order[];
  completedOrders: Order[];
  pendingOrderCount: number;
  completedOrderCount: number;
  recentOrders: Order[];
  revenueByCurrency: Record<string, CurrencyRevenueSummary>;
  currencySummaries: CurrencyRevenueSummary[];
  averageOrderValueByCurrency: Record<string, number>;
  clipOrdersCount: number;
  clipRevenueByCurrency: Record<string, number>;
  loading: boolean;
  error: string | null;
}

export const PLATFORM_FEE_ESTIMATE_RATE = 0.05;
export const TAX_RESERVE_ESTIMATE_RATE = 0.18;

const roundCurrency = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
};

/**
 * Safely normalizes Firestore Timestamps (live or serialized), JavaScript Dates,
 * numeric epoch milliseconds, and ISO date strings into Unix epoch milliseconds.
 */
export function getOrderTimestamp(createdAt: unknown): number {
  if (!createdAt) return 0;
  if (typeof createdAt === 'number') {
    return Number.isFinite(createdAt) ? createdAt : 0;
  }
  if (createdAt instanceof Date) {
    const ms = createdAt.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof createdAt === 'object') {
    const candidate = createdAt as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof candidate.toMillis === 'function') {
      const ms = candidate.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof candidate.toDate === 'function') {
      const d = candidate.toDate();
      const ms = d instanceof Date ? d.getTime() : NaN;
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof candidate.seconds === 'number' && Number.isFinite(candidate.seconds)) {
      const nanos =
        typeof candidate.nanoseconds === 'number' && Number.isFinite(candidate.nanoseconds)
          ? candidate.nanoseconds
          : 0;
      return candidate.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
    return 0;
  }
  if (typeof createdAt === 'string') {
    const parsed = new Date(createdAt).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function normalizeOrderCurrency(currency?: string | null): string {
  const normalized = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  return normalized || 'USD';
}

export function getOrderAmount(order: Order | null | undefined): number {
  if (!order) return 0;
  const raw = order.grossAmount ?? order.amount ?? (order as any).price ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export interface ComputeSellerStatsInput {
  sellerListings: Listing[];
  sellerOrders: Order[];
  loading?: boolean;
  error?: string | null;
  now?: Date;
}

/**
 * Single authoritative financial & operational seller metrics computation.
 *
 * Rules enforced:
 * - Only orders with `status === 'completed'` count toward Sales Revenue.
 * - Orders are deduplicated by `id` so no order is ever counted twice.
 * - Ledger records (`market_ledger`) are NOT treated as proof of sales revenue.
 * - Currencies (USD, GEL, EUR, etc.) are aggregated strictly separately and never summed together.
 * - Platform Fee Estimate (5%) and Tax Reserve Estimate (18%) are informational estimates only.
 */
export function computeSellerStats({
  sellerListings,
  sellerOrders,
  loading = false,
  error = null,
  now = new Date(),
}: ComputeSellerStatsInput): UnifiedSellerStats {
  const safeListings = Array.isArray(sellerListings) ? sellerListings.filter(Boolean) : [];
  const rawOrders = Array.isArray(sellerOrders) ? sellerOrders.filter(Boolean) : [];

  // Deduplicate orders by ID to guarantee the same order cannot be counted twice
  const seenOrderIds = new Set<string>();
  const uniqueOrders: Order[] = [];
  for (const order of rawOrders) {
    if (!order.id) continue;
    if (seenOrderIds.has(order.id)) continue;
    seenOrderIds.add(order.id);
    uniqueOrders.push(order);
  }

  // Listings segmentation
  const activeListings = safeListings.filter(
    l => (l.status === 'active' || !l.status) && !l.isSold
  );
  const inactiveListings = safeListings.filter(
    l => l.status === 'sold' || l.isSold === true
  );
  const draftListings = safeListings.filter(
    l => (l as any).status === 'draft'
  );

  const lowStockItems = activeListings
    .filter(l => (l.stock !== undefined && l.stock <= 3) || (l.quantity !== undefined && l.quantity <= 3) || l.status === 'low_stock')
    .map(l => ({
      id: l.id,
      title: l.title || l.titleGe || 'Listing Item',
      quantity: l.stock ?? l.quantity ?? 1,
    }));

  // Orders segmentation
  const pendingOrders = uniqueOrders.filter(
    o => o.status === 'pending' || o.status === 'booked' || o.status === 'processing' || o.status === 'in_progress'
  );
  const completedOrders = uniqueOrders.filter(o => o.status === 'completed');

  const recentOrders = [...uniqueOrders]
    .sort((a, b) => getOrderTimestamp(b.createdAt) - getOrderTimestamp(a.createdAt))
    .slice(0, 10);

  // Date boundaries
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  // Separate per-currency revenue aggregation strictly from completed orders
  const revenueByCurrency: Record<string, CurrencyRevenueSummary> = {};
  for (const order of completedOrders) {
    const currency = normalizeOrderCurrency(order.currency);
    const amount = getOrderAmount(order);
    const ts = getOrderTimestamp(order.createdAt);

    if (!revenueByCurrency[currency]) {
      revenueByCurrency[currency] = {
        currency,
        salesRevenue: 0,
        platformFeeEstimate: 0,
        taxReserveEstimate: 0,
        todaySalesRevenue: 0,
        monthlySalesRevenue: 0,
        orderCount: 0,
      };
    }

    const bucket = revenueByCurrency[currency];
    bucket.salesRevenue = roundCurrency(bucket.salesRevenue + amount);
    bucket.orderCount += 1;

    if (ts >= startOfToday) {
      bucket.todaySalesRevenue = roundCurrency(bucket.todaySalesRevenue + amount);
    }
    if (ts >= startOfMonth) {
      bucket.monthlySalesRevenue = roundCurrency(bucket.monthlySalesRevenue + amount);
    }
  }

  const averageOrderValueByCurrency: Record<string, number> = {};
  for (const bucket of Object.values(revenueByCurrency)) {
    bucket.platformFeeEstimate = roundCurrency(bucket.salesRevenue * PLATFORM_FEE_ESTIMATE_RATE);
    bucket.taxReserveEstimate = roundCurrency(bucket.salesRevenue * TAX_RESERVE_ESTIMATE_RATE);
    averageOrderValueByCurrency[bucket.currency] =
      bucket.orderCount > 0 ? roundCurrency(bucket.salesRevenue / bucket.orderCount) : 0;
  }

  const currencySummaries = Object.values(revenueByCurrency).sort((a, b) =>
    a.currency.localeCompare(b.currency)
  );

  const clipCompletedOrders = completedOrders.filter(o => o.source === 'clip');
  const clipRevenueByCurrency: Record<string, number> = {};
  for (const order of clipCompletedOrders) {
    const currency = normalizeOrderCurrency(order.currency);
    const amount = getOrderAmount(order);
    clipRevenueByCurrency[currency] = roundCurrency((clipRevenueByCurrency[currency] || 0) + amount);
  }

  return {
    activeListings,
    inactiveListings,
    draftListings,
    activeListingCount: activeListings.length,
    lowStockItems,
    lowStockItemsCount: lowStockItems.length,
    pendingOrders,
    completedOrders,
    pendingOrderCount: pendingOrders.length,
    completedOrderCount: completedOrders.length,
    recentOrders,
    revenueByCurrency,
    currencySummaries,
    averageOrderValueByCurrency,
    clipOrdersCount: clipCompletedOrders.length,
    clipRevenueByCurrency,
    loading,
    error,
  };
}

export function formatCurrencyBreakdown(
  byCurrency: Record<string, number | CurrencyRevenueSummary>,
  field: 'salesRevenue' | 'todaySalesRevenue' = 'salesRevenue'
): string {
  const entries = Object.entries(byCurrency);
  if (entries.length === 0) return '0 USD';
  return entries
    .map(([currency, val]) => {
      const amount = typeof val === 'number' ? val : val[field];
      const formatted = amount % 1 === 0
        ? amount.toLocaleString()
        : amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${formatted} ${currency}`;
    })
    .join(' · ');
}

export function formatOrderAmountWithCurrency(
  order: { amount?: unknown; grossAmount?: unknown; price?: unknown; currency?: string | null } | null | undefined
): string {
  const amount = getOrderAmount(order as Order);
  const formatted = amount % 1 === 0
    ? amount.toLocaleString('en-US')
    : amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rawCurrency = typeof order?.currency === 'string' ? order.currency.trim().toUpperCase() : '';
  return rawCurrency ? `${formatted} ${rawCurrency}` : formatted;
}
