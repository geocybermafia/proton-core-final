import { useMemo } from 'react';
import { useSeller } from '../contexts/SellerContext';
import { computeSellerStats, UnifiedSellerStats } from '../lib/sellerStats';

export type SellerStats = UnifiedSellerStats;

/**
 * Unified seller statistics hook backed by the single authoritative `computeSellerStats` engine.
 */
export function useSellerStats(): SellerStats {
  const { sellerListings, sellerOrders, loading, error } = useSeller();

  return useMemo(
    () =>
      computeSellerStats({
        sellerListings,
        sellerOrders,
        loading,
        error,
      }),
    [sellerListings, sellerOrders, loading, error]
  );
}
