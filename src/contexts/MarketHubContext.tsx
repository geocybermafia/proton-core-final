import React, { createContext, useContext, useMemo, useCallback } from 'react';

export interface LedgerItem {
  id: string;
  date: string;
  description: string;
  category: string;
  type: 'inbound' | 'outbound';
  value: number;
  volume: number;
  total: number;
  status: 'active' | 'completed' | 'pending';
  operator: string;
  grossAmount?: number;
  platformFee?: number;
  netAmount?: number;
  orderId?: string;
}

interface MarketHubContextType {
  ledgerItems: LedgerItem[];
  loading: boolean;
  addLedgerItem: (item: Omit<LedgerItem, 'id' | 'total'>) => Promise<void>;
  updateLedgerItem: (id: string, updates: Partial<LedgerItem>) => Promise<void>;
  deleteLedgerItem: (id: string) => Promise<void>;
  generateSampleLedger: () => void;
}

export { isRealListing } from '../components/market-hub/MarketConstants';

export const isRealLedgerItem = (item: LedgerItem | null | undefined): boolean => {
  if (!item || !item.id) return false;
  const id = String(item.id).toLowerCase();
  if (
    id.startsWith('demo') ||
    id.startsWith('seed') ||
    id.startsWith('mock') ||
    id.startsWith('sample') ||
    id.startsWith('test') ||
    /^(tx_)?0*([1-9]|[1-9][0-9])$/i.test(id) ||
    id === 'tx-1' || id === 'tx-2' || id === 'tx-3' || id === 'tx-4' || id === 'tx-5' ||
    id === 'tx_001' || id === 'tx_002' || id === 'tx_003' || id === 'tx_004' ||
    (item as any).isDemo === true ||
    (item as any).isSeed === true ||
    (item as any).isMock === true
  ) {
    return false;
  }
  const desc = (item.description || '').toLowerCase();
  const cat = (item.category || '').toLowerCase();
  if (
    desc.includes('sample') || desc.includes('demo') || desc.includes('seed data') ||
    cat.includes('sample') || cat.includes('demo')
  ) {
    return false;
  }
  return true;
};

const EMPTY_LEDGER: LedgerItem[] = [];
const MarketHubContext = createContext<MarketHubContextType | undefined>(undefined);

/**
 * Legacy compatibility provider.
 *
 * Phase 1 Security Cleanup:
 * - Duplicate Firestore `onSnapshot` listener on `users/{uid}/market_ledger` removed (owned solely by `SellerContext`).
 * - Forbidden client `deleteDoc` calls and `localStorage` financial fallbacks removed.
 * - Client-side financial mutation methods reject safely.
 */
export const MarketHubProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rejectMutation = useCallback(async () => {
    throw new Error('Financial ledger records are read-only on the client.');
  }, []);

  const generateSampleLedger = useCallback(() => {
    // Disabled: do not inject simulated financial data.
  }, []);

  const value = useMemo<MarketHubContextType>(() => ({
    ledgerItems: EMPTY_LEDGER,
    loading: false,
    addLedgerItem: rejectMutation,
    updateLedgerItem: rejectMutation,
    deleteLedgerItem: rejectMutation,
    generateSampleLedger,
  }), [rejectMutation, generateSampleLedger]);

  return (
    <MarketHubContext.Provider value={value}>
      {children}
    </MarketHubContext.Provider>
  );
};

export const useMarketHub = () => {
  const context = useContext(MarketHubContext);
  if (context === undefined) {
    throw new Error('useMarketHub must be used within a MarketHubProvider');
  }
  return context;
};
