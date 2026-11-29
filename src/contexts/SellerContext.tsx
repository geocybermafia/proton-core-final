import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { db } from '../firebase';
import { useAuth } from './AuthContext';
import { 
  collection, 
  doc, 
  query, 
  where, 
  onSnapshot, 
  runTransaction,
  setDoc, 
  limit,
  serverTimestamp 
} from 'firebase/firestore';
import { Listing, Order } from '../types';
import { LedgerItem } from './MarketHubContext';
import { uploadProductImage, validateListingImageUrl } from '../lib/storageUtils';
import { executeSecureTransaction } from '../services/cloudFunctionsService';
import {
  isRealListing,
  inferListingType
} from '../components/market-hub/MarketConstants';
import {
  completeDigitalAssetOrderInTransaction,
  isValidOrderStatusTransition,
  placeVerifiedOrderInTransaction
} from '../lib/marketOrderRules';
import {
  CreateListingApiPayload,
  MarketListingApiError,
  generateClientListingId,
  isValidClientListingId,
  submitListingViaApi
} from '../lib/marketListingApi';
import {
  isZeroOrEmptyPriceAllowed,
  validateAndNormalizeListingPrice
} from '../lib/listingPricing';
export { isRealListing };

export interface CreateListingPayload extends CreateListingApiPayload {}

export interface CreateOrderPayload {
  listingId: string;
  sellerId: string;
  buyerId?: string;
  amount: number;
  currency?: string;
  itemTitle: string;
  orderType?: 'service' | 'product' | string;
  buyerInstructions?: string;
  source?: string;
  clipId?: string;
  shippingDetails?: any;
}

export interface SellerContextType {
  allListings: Listing[];
  sellerListings: Listing[];
  sellerOrders: Order[];
  buyerOrders: Order[];
  ledgerItems: LedgerItem[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  addLedgerItem?: (item: Omit<LedgerItem, 'id' | 'total'>) => Promise<void>;
  updateLedgerItem?: (id: string, updates: Partial<LedgerItem>) => Promise<void>;
  deleteLedgerItem?: (id: string) => Promise<void>;
  createDraftListing: (payload: CreateListingPayload) => Promise<Listing>;
  publishListing: (payload: CreateListingPayload) => Promise<Listing>;
  createOrder: (payload: CreateOrderPayload) => Promise<Order>;
  updateOrderStatus?: (orderId: string, status: string) => Promise<void>;
}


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

const defaultSampleOrders: Order[] = [];

const getOrderTimestamp = (createdAt: any): number => {
  if (!createdAt) return 0;
  if (typeof createdAt === 'number') return createdAt;
  if (typeof createdAt.toMillis === 'function') return createdAt.toMillis();
  if (typeof createdAt.toDate === 'function') return createdAt.toDate().getTime();
  if (typeof createdAt.seconds === 'number') return createdAt.seconds * 1000;
  const parsed = new Date(createdAt).getTime();
  return isNaN(parsed) ? 0 : parsed;
};

const generateTxId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `TX-${crypto.randomUUID()}`;
  }
  return `TX-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 9)}`;
};

/**
 * Validates order status transitions strictly against business rules and Firestore rules.
 * Digital Asset transitions: pending | booked -> completed | cancelled | refunded
 * Physical transitions:      pending -> processing -> shipped -> completed
 * Service transitions:       booked -> in_progress -> completed
 */
const isValidStatusTransition = (
  currentStatus: string,
  newStatus: string,
  isSeller: boolean,
  isBuyer: boolean,
  orderType?: string | null
): boolean => isValidOrderStatusTransition(currentStatus, newStatus, isSeller, isBuyer, orderType);

const SellerContext = createContext<SellerContextType | undefined>(undefined);

export const SellerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [allListings, setAllListings] = useState<Listing[]>([]);
  const [sellerOrders, setSellerOrders] = useState<Order[]>(defaultSampleOrders);
  const [buyerOrders, setBuyerOrders] = useState<Order[]>([]);
  const [ledgerItems, setLedgerItems] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Development-only in-memory simulation for Opportunity testing (zero Firestore writes)
  const [devSimulateOpportunity, setDevSimulateOpportunity] = useState<boolean>(false);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const handleSimToggle = (e: Event) => {
      const customEvent = e as CustomEvent<{ enabled: boolean }>;
      setDevSimulateOpportunity(Boolean(customEvent.detail?.enabled));
    };
    window.addEventListener('proton-debug-simulate-opportunity', handleSimToggle);
    return () => window.removeEventListener('proton-debug-simulate-opportunity', handleSimToggle);
  }, []);

  // 1. Real-time Scoped Seller Listings Listener
  useEffect(() => {
    if (!user) {
      setAllListings([]);
      return;
    }

    let active = true;

    try {
      const qSellerListings = query(
        collection(db, 'listings'),
        where('sellerId', '==', user.uid),
        limit(50)
      );
      const unsubListings = onSnapshot(qSellerListings, (snapshot) => {
        if (!active) return;
        const data = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as Listing[];
        setAllListings(data.filter(isRealListing));
      }, (err) => {
        console.warn("[SellerContext] Listings subscription warning:", err);
      });

      return () => {
        active = false;
        unsubListings();
      };
    } catch (e: any) {
      console.warn("[SellerContext] Listings query error:", e);
    }
  }, [user?.uid]);

  // 2. Real-time Orders Listener (Seller & Buyer) from Firestore /orders
  useEffect(() => {
    if (!user) {
      setSellerOrders(defaultSampleOrders);
      setBuyerOrders([]);
      return;
    }

    let active = true;

    try {
      const qSellerOrders = query(
        collection(db, 'orders'),
        where('sellerId', '==', user.uid)
      );
      const unsubSellerOrders = onSnapshot(qSellerOrders, (snapshot) => {
        if (!active) return;
        const data = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as Order[];
        data.sort((a, b) => getOrderTimestamp(b.createdAt) - getOrderTimestamp(a.createdAt));
        setSellerOrders(data.length > 0 ? data : defaultSampleOrders);
      }, (err) => {
        console.warn("[SellerContext] Firestore seller orders subscription warning:", err);
      });

      const qBuyerOrders = query(
        collection(db, 'orders'),
        where('buyerId', '==', user.uid)
      );
      const unsubBuyerOrders = onSnapshot(qBuyerOrders, (snapshot) => {
        if (!active) return;
        const data = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as Order[];
        data.sort((a, b) => getOrderTimestamp(b.createdAt) - getOrderTimestamp(a.createdAt));
        setBuyerOrders(data);
      }, (err) => {
        console.warn("[SellerContext] Firestore buyer orders subscription warning:", err);
      });

      return () => {
        active = false;
        unsubSellerOrders();
        unsubBuyerOrders();
      };
    } catch (e: any) {
      console.warn("[SellerContext] Orders query initialization error:", e);
    }
  }, [user?.uid]);

  // 3. Real-time Ledger Listener (Read-only subscription)
  useEffect(() => {
    let active = true;

    if (!user) {
      setLedgerItems([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const userRef = doc(db, 'users', user.uid);
    const ledgerCollection = collection(userRef, 'market_ledger');

    const unsubLedger = onSnapshot(ledgerCollection, (snapshot) => {
      if (!active) return;

      if (snapshot.empty) {
        if (active) setLedgerItems([]);
      } else {
        const items: LedgerItem[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as LedgerItem;
          if (isRealLedgerItem(data)) {
            items.push(data);
          }
        });
        items.sort((a, b) => b.id.localeCompare(a.id));
        if (active) setLedgerItems(items);
      }
      if (active) setLoading(false);
    }, (err) => {
      if (!active) return;
      console.warn("[SellerContext] Ledger sync warning:", err);
      setLedgerItems([]);
      setLoading(false);
    });

    return () => {
      active = false;
      unsubLedger();
    };
  }, [user]);

  // 4. Derive seller listings
  const sellerListings = useMemo(() => {
    if (!user) return [];
    const baseListings = allListings.filter(l => l.sellerId === user.uid);
    if (import.meta.env.DEV && devSimulateOpportunity && user?.uid) {
      const simulatedListing: Listing = {
        id: "debug-opportunity-low-stock-1",
        title: "Debug Artisan Product",
        titleGe: "დეველოპერის სატესტო პროდუქტი",
        description: "Simulated artisan product for developer testing.",
        price: 25,
        currency: "USD",
        sellerId: user.uid,
        sellerName: user.displayName || user.email?.split('@')[0] || "Debug Merchant",
        category: "Artisan Crafts",
        location: "Tbilisi, Georgia",
        country: "Georgia",
        city: "Tbilisi",
        status: "active",
        isSold: false,
        stock: 1,
        quantity: 1,
        createdAt: Date.now() - 7200000
      };
      return [...baseListings, simulatedListing];
    }
    return baseListings;
  }, [allListings, user, devSimulateOpportunity]);

  // Derive seller orders with optional development-only simulation
  const effectiveSellerOrders = useMemo(() => {
    if (import.meta.env.DEV && devSimulateOpportunity && user?.uid) {
      const simulatedOrder: Order = {
        id: "debug-opportunity-order-1",
        listingId: "debug-opportunity-low-stock-1",
        sellerId: user.uid,
        buyerId: "debug-test-buyer",
        amount: 25,
        currency: "USD",
        itemTitle: "Debug Artisan Product",
        status: "pending",
        createdAt: Date.now() - 3600000 // 1 hour ago (within 72h window)
      };
      return [...sellerOrders, simulatedOrder];
    }
    return sellerOrders;
  }, [sellerOrders, devSimulateOpportunity, user?.uid]);

  /**
   * Financial ledger entry creation.
   * Only allowed when it genuinely represents a supported financial transaction type (PAYOUT or DEPOSIT)
   * handled via the secure Cloud Function `executeSecureTransaction`.
   * Direct client-side writes to Firestore `users/{uid}/market_ledger` are strictly removed.
   */
  const addLedgerItem = useCallback(async (item: Omit<LedgerItem, 'id' | 'total'>) => {
    const id = generateTxId();
    const total = (item.value || 0) * (item.volume || 1);
    const newItem: LedgerItem = { ...item, id, total };

    const previous = ledgerItems;
    setLedgerItems(prev => [newItem, ...prev]);

    if (user) {
      try {
        await executeSecureTransaction({
          buyerId: user.uid,
          sellerId: user.uid,
          amount: Math.max(0.01, total || item.value || 1),
          itemTitle: item.description || 'Merchant Ledger Entry',
          type: item.type === 'outbound' ? 'PAYOUT' : 'DEPOSIT'
        });
      } catch (err) {
        console.error("[SellerContext] Failed to execute secure financial transaction via Cloud Functions:", err);
        setLedgerItems(previous);
        setError(err instanceof Error ? err.message : 'Financial transaction failed');
        throw err;
      }
    }
  }, [user, ledgerItems]);

  /**
   * Ledger items are immutable on the client; direct client writes are prohibited by Firestore rules.
   */
  const updateLedgerItem = useCallback(async (id: string, _updates: Partial<LedgerItem>) => {
    console.warn(`[SellerContext] Ledger item '${id}' cannot be modified. Financial ledger records are immutable and read-only on the client.`);
    throw new Error('Ledger records are immutable and cannot be updated directly from the client.');
  }, []);

  /**
   * Ledger items cannot be deleted directly from the client; direct client writes are prohibited by Firestore rules.
   */
  const deleteLedgerItem = useCallback(async (id: string) => {
    console.warn(`[SellerContext] Ledger item '${id}' cannot be deleted. Financial ledger records are immutable and read-only on the client.`);
    throw new Error('Ledger records are immutable and cannot be deleted directly from the client.');
  }, []);

  /**
   * Creates a draft listing.
   * If status === 'draft' OR price <= 0:
   *  - Does NOT call Firestore setDoc()
   *  - Keeps the draft only in local React state
   *  - Does NOT introduce IndexedDB/localStorage
   *  - Returns the local draft object
   */
  const createDraftListing = useCallback(async (payload: CreateListingPayload): Promise<Listing> => {
    const newId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `lst-${crypto.randomUUID()}`
      : `lst-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    let processedImages: string[] = [];
    if (payload.images && payload.images.length > 0) {
      processedImages = await Promise.all(
        payload.images.map(async (img) => {
          if (typeof img === 'string' && img.startsWith('data:')) {
            try {
              return await uploadProductImage(user?.uid || 'guest-seller', img, newId);
            } catch (err) {
              console.warn("[SellerContext] Product image upload to Storage failed, falling back:", err);
              return img;
            }
          }
          return img;
        })
      );
    }

    if (user?.uid) {
      for (const img of processedImages) {
        if (typeof img === 'string' && img.trim()) {
          const check = validateListingImageUrl(img, user.uid);
          if (!check.isAllowed) {
            const err = new Error(
              check.reason === 'ownership_mismatch'
                ? 'Using images belonging to other users is not permitted'
                : 'Invalid or unauthorized image URL'
            );
            console.error('[SellerContext] Draft listing image validation error:', err);
            setError(err.message);
            throw err;
          }
        }
      }
    }

    const status = payload.status || 'draft';
    const draftCategory = payload.category || 'Digital Assets';
    const draftNegotiable = Boolean(payload.isNegotiable);
    const draftPriceResult = validateAndNormalizeListingPrice({
      rawPrice: payload.price,
      category: draftCategory,
      isNegotiable: draftNegotiable,
    });
    const price = draftPriceResult.valid ? draftPriceResult.price : 0;
    const priceUnspecified = draftPriceResult.valid
      ? (price > 0
          ? false
          : typeof payload.priceUnspecified === 'boolean'
          ? payload.priceUnspecified
          : draftPriceResult.priceUnspecified)
      : true;

    const localListing: Listing = {
      id: newId,
      title: payload.title || 'Untitled Listing Draft',
      titleGe: payload.titleGe,
      titleEn: payload.titleEn,
      primaryLanguage: payload.primaryLanguage,
      description: payload.description || '',
      descriptionGe: payload.descriptionGe,
      price,
      priceUnspecified,
      currency: payload.currency || 'USD',
      sellerId: user?.uid || 'guest-seller',
      sellerName: payload.sellerName || user?.displayName || user?.email || 'Proton Merchant',
      images: processedImages,
      image: payload.image || processedImages[0] || '',
      category: draftCategory,
      location: payload.location || '',
      country: payload.country || '',
      city: payload.city || '',
      lat: typeof payload.lat === 'number' ? payload.lat : undefined,
      lng: typeof payload.lng === 'number' ? payload.lng : undefined,
      condition: payload.condition,
      isNegotiable: payload.isNegotiable,
      isRemote: payload.isRemote,
      attributes: payload.attributes,
      serviceDuration: payload.serviceDuration,
      serviceTerms: payload.serviceTerms,
      tags: payload.tags,
      createdAt: Date.now(),
      status: status as any,
      isSold: false,
      listingType: inferListingType(payload.category, payload.listingType)
    };

    const allowZeroOrEmpty = isZeroOrEmptyPriceAllowed({
      category: draftCategory,
      isNegotiable: draftNegotiable,
    });

    // If status is 'draft' or price fails validation: Keep draft purely in local React state without calling API
    if (status === 'draft' || !draftPriceResult.valid || (!allowZeroOrEmpty && price <= 0)) {
      setAllListings(prev => [localListing, ...prev.filter(l => l.id !== localListing.id)]);
      return localListing;
    }

    // If active and price passes validation, delegate to publishListing
    return publishListing(payload);
  }, [user]);

  /**
   * Publishes an active listing via the authenticated server API (`POST /api/market/listings`).
   * Requires:
   *  - authenticated user (valid Firebase ID Token)
   *  - status === 'active'
   *  - valid price (> 0 for standard listings, >= 0 or empty for Jobs, Collaboration, or isNegotiable)
   * Server authoritatively enforces sellerId and Controlled Freshness Protection (`createdAt`).
   */
  const publishListing = useCallback(async (payload: CreateListingPayload): Promise<Listing> => {
    if (!user) {
      const err = new MarketListingApiError(
        401,
        'Authentication required to publish a listing',
        'auth/unauthenticated'
      );
      console.error("[SellerContext] Publish listing error:", err);
      setError(err.message);
      throw err;
    }

    const categoryForPrice = payload.category?.trim() || 'Digital Assets';
    const isNegotiableForPrice = Boolean(payload.isNegotiable);
    const priceValidation = validateAndNormalizeListingPrice({
      rawPrice: payload.price,
      category: categoryForPrice,
      isNegotiable: isNegotiableForPrice,
    });
    if (!priceValidation.valid) {
      const err = new MarketListingApiError(
        400,
        priceValidation.reason === 'negative'
          ? 'Listing price cannot be negative'
          : priceValidation.reason === 'invalid_format'
          ? 'Listing price must be a valid number'
          : 'Listing price must be strictly positive unless negotiable or in Jobs/Collaboration',
        'listings/invalid-price'
      );
      console.error("[SellerContext] Publish listing error:", err);
      setError(err.message);
      throw err;
    }
    const price = priceValidation.price;
    const priceUnspecified =
      price > 0
        ? false
        : typeof payload.priceUnspecified === 'boolean'
        ? payload.priceUnspecified
        : priceValidation.priceUnspecified;

    const targetId = isValidClientListingId(payload.id)
      ? payload.id.trim()
      : generateClientListingId();

    const rawImages = Array.isArray(payload.images)
      ? payload.images
      : (typeof payload.image === 'string' && payload.image.trim() ? [payload.image.trim()] : []);

    let processedImages: string[] = [];
    if (rawImages.length > 0) {
      processedImages = await Promise.all(
        rawImages.map(async (img) => {
          if (typeof img === 'string' && img.startsWith('data:')) {
            return await uploadProductImage(user.uid, img, targetId);
          }
          return img;
        })
      );
    }

    for (const img of processedImages) {
      if (typeof img === 'string' && img.trim()) {
        const check = validateListingImageUrl(img, user.uid);
        if (!check.isAllowed) {
          const code =
            check.reason === 'ownership_mismatch'
              ? 'listings/image-ownership-mismatch'
              : check.reason === 'not_a_listing_path'
              ? 'listings/invalid-image-path'
              : 'listings/invalid-image-url';
          const statusCode = check.reason === 'ownership_mismatch' ? 403 : 400;
          const err = new MarketListingApiError(
            statusCode,
            check.reason === 'ownership_mismatch'
              ? 'Using images belonging to other users is not permitted'
              : 'Invalid or unauthorized image URL',
            code
          );
          console.error('[SellerContext] Publish listing image validation error:', err);
          setError(err.message);
          throw err;
        }
      }
    }

    const title = (payload.title || payload.titleGe || payload.titleEn || '').trim() || 'Untitled Listing';
    const category = payload.category?.trim() || 'Digital Assets';
    const description = (payload.description ?? '').trim();
    const primaryImage = (typeof payload.image === 'string' && payload.image.trim())
      ? payload.image.trim()
      : (processedImages[0] || '');
    const listingType = inferListingType(category, payload.listingType);
    const currency = (payload.currency || 'USD').trim().toUpperCase();
    const isRemote = Boolean(payload.isRemote);

    const rawCountry = typeof payload.country === 'string' ? payload.country.trim() : '';
    const rawCity = typeof payload.city === 'string' ? payload.city.trim() : '';
    const rawLocation = typeof payload.location === 'string' ? payload.location.trim() : '';
    const hasRealCity = Boolean(rawCity && rawCity.toLowerCase() !== 'online');

    let country = rawCountry;
    let city = rawCity;
    let location = rawLocation;

    if (isRemote) {
      if (!hasRealCity) {
        country = rawCountry && rawCountry.toUpperCase() !== 'GLOBAL' ? rawCountry : 'GLOBAL';
        city = 'Online';
        location = rawLocation || 'Online / Remote';
      } else {
        country = rawCountry || 'GLOBAL';
        city = rawCity;
        location = rawLocation || `${rawCity}, ${country}`;
      }
    } else if (!location) {
      location = rawCity && rawCountry ? `${rawCity}, ${rawCountry}` : (rawCity || rawCountry || '');
    }

    const sellerName =
      (typeof payload.sellerName === 'string' && payload.sellerName.trim()) ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Proton Merchant';

    try {
      const created = await submitListingViaApi({
        payload: {
          id: targetId,
          title,
          titleGe: payload.titleGe ?? '',
          titleEn: payload.titleEn ?? '',
          primaryLanguage: payload.primaryLanguage,
          description,
          descriptionGe: payload.descriptionGe ?? description,
          price,
          priceUnspecified,
          currency,
          sellerName,
          image: primaryImage,
          images: processedImages,
          category,
          location,
          country,
          city,
          lat: payload.lat ?? null,
          lng: payload.lng ?? null,
          condition: payload.condition ?? '',
          isNegotiable: Boolean(payload.isNegotiable),
          listingType,
          isRemote,
          attributes: payload.attributes ?? {},
          serviceDuration: payload.serviceDuration ?? '',
          serviceTerms: payload.serviceTerms ?? '',
          tags: payload.tags,
        },
        getIdToken: (forceRefresh) => user.getIdToken(forceRefresh),
      });

      const confirmedListing: Listing = {
        ...created,
        id: created.id || targetId,
        sellerId: created.sellerId || user.uid,
        status: created.status || 'active',
        isSold: created.isSold ?? false,
        listingType: created.listingType || listingType,
      };

      setError(null);
      setAllListings(prev => [confirmedListing, ...prev.filter(l => l.id !== confirmedListing.id)]);
      return confirmedListing;
    } catch (err: any) {
      console.error("[SellerContext] Secure publish listing failed:", err);
      setError(err instanceof Error ? err.message : 'Failed to publish listing securely');
      throw err;
    }
  }, [user]);

  /**
   * Creates an order securely.
   * Verifies listing directly from Firestore:
   *  - Derives authoritative amount from listing.price
   *  - Derives authoritative sellerId from listing.sellerId
   *  - Derives authoritative buyerId from authenticated user.uid
   *  - Uses serverTimestamp() for Firestore document
   *  - Removes client-side ledger writes
   */
  const createOrder = useCallback(async (payload: CreateOrderPayload): Promise<Order> => {
    if (!user) {
      const err = new Error('Authentication required to create an order');
      console.error("[SellerContext] Create order error:", err);
      setError(err.message);
      throw err;
    }

    if (!payload.listingId) {
      const err = new Error('Listing ID is required to create an order');
      console.error("[SellerContext] Create order error:", err);
      setError(err.message);
      throw err;
    }

    const listingRef = doc(db, 'listings', payload.listingId);
    const newId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `ord-${crypto.randomUUID()}`
      : `ord-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const newOrderRef = doc(db, 'orders', newId);

    try {
      const txResult = await runTransaction(db, async (transaction) => {
        return placeVerifiedOrderInTransaction({
          tx: transaction,
          listingRef,
          newOrderRef,
          orderId: newId,
          listingId: payload.listingId,
          buyerId: user.uid,
          fallbackTitle: payload.itemTitle || 'Marketplace Item',
          buyerInstructions: (payload.buyerInstructions || '').substring(0, 500),
          shippingDetails: payload.shippingDetails || null,
          fallbackBuyerName: user.displayName || null,
          createdAt: serverTimestamp()
        });
      });

      const newOrder: Order = {
        id: newId,
        listingId: payload.listingId,
        buyerId: user.uid,
        sellerId: txResult.orderData.sellerId,
        amount: txResult.orderData.amount,
        currency: txResult.orderData.currency,
        itemTitle: txResult.orderData.itemTitle,
        status: txResult.validation.initialOrderStatus,
        orderType: txResult.validation.orderType,
        buyerInstructions: txResult.orderData.buyerInstructions,
        createdAt: Date.now(),
        source: payload.source,
        clipId: payload.clipId
      };

      setSellerOrders(prev => [newOrder, ...prev.filter(o => o.id !== newId)]);
      setBuyerOrders(prev => [newOrder, ...prev.filter(o => o.id !== newId)]);
      if (txResult.lockUpdate) {
        const appliedLock = txResult.lockUpdate;
        setAllListings(prev => prev.map(item => (
          item.id === payload.listingId ? { ...item, ...appliedLock } : item
        )));
      }
      return newOrder;
    } catch (err: any) {
      console.error("[SellerContext] Firestore create order failed:", err);
      setError(err instanceof Error ? err.message : 'Failed to create order in Firestore');
      throw err;
    }
  }, [user]);

  /**
   * Updates order status with strict transition validation, atomic digital asset finalization, and state rollback.
   */
  const updateOrderStatus = useCallback(async (orderId: string, status: string) => {
    if (!user) {
      const err = new Error('Authentication required to update order status.');
      console.error("[SellerContext] Update order status error:", err);
      throw err;
    }

    const existingOrder = sellerOrders.find(o => o.id === orderId) || buyerOrders.find(o => o.id === orderId);
    if (!existingOrder) {
      const err = new Error(`Order ${orderId} not found`);
      console.error("[SellerContext] Update order status error:", err);
      throw err;
    }

    const currentStatus = existingOrder.status;
    const isSeller = user.uid === existingOrder.sellerId;
    const isBuyer = user.uid === existingOrder.buyerId;

    if (!isValidStatusTransition(currentStatus, status, isSeller, isBuyer, existingOrder.orderType)) {
      const err = new Error(
        `Invalid status transition from '${currentStatus}' to '${status}' for role ${isSeller ? 'seller' : isBuyer ? 'buyer' : 'unauthorized'}`
      );
      console.error("[SellerContext] Order transition rejected:", err);
      throw err;
    }

    // Save previous state for rollback on error
    const prevSellerOrders = sellerOrders;
    const prevBuyerOrders = buyerOrders;
    const prevAllListings = allListings;

    // Optimistically update local state without altering financial fields
    setSellerOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: status as any } : o));
    setBuyerOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: status as any } : o));

    try {
      if (existingOrder.orderType === 'project' && status === 'completed') {
        const { listingId, soldUpdate } = await runTransaction(db, async (transaction) => {
          return completeDigitalAssetOrderInTransaction({
            tx: transaction,
            orderRef: doc(db, 'orders', orderId),
            getListingRef: (id: string) => doc(db, 'listings', id),
            orderId,
            callerUid: user.uid
          });
        });

        setAllListings(prev => prev.map(item => (
          item.id === listingId ? { ...item, ...soldUpdate } : item
        )));
      } else {
        const docRef = doc(db, 'orders', orderId);
        await setDoc(docRef, { status }, { merge: true });
      }
    } catch (err: any) {
      console.error("[SellerContext] Firestore order status update failed, rolling back:", err);
      setSellerOrders(prevSellerOrders);
      setBuyerOrders(prevBuyerOrders);
      setAllListings(prevAllListings);
      setError(err instanceof Error ? err.message : 'Failed to update order status');
      throw err;
    }
  }, [user, sellerOrders, buyerOrders, allListings]);

  const refresh = useCallback(async () => {
    // Re-trigger signals handled via active onSnapshot listeners
  }, []);

  const value = useMemo(() => ({
    allListings,
    sellerListings,
    sellerOrders: effectiveSellerOrders,
    buyerOrders,
    ledgerItems,
    loading,
    error,
    refresh,
    addLedgerItem,
    updateLedgerItem,
    deleteLedgerItem,
    createDraftListing,
    publishListing,
    createOrder,
    updateOrderStatus
  }), [
    allListings,
    sellerListings,
    effectiveSellerOrders,
    buyerOrders,
    ledgerItems,
    loading,
    error,
    refresh,
    addLedgerItem,
    updateLedgerItem,
    deleteLedgerItem,
    createDraftListing,
    publishListing,
    createOrder,
    updateOrderStatus
  ]);

  return (
    <SellerContext.Provider value={value}>
      {children}
    </SellerContext.Provider>
  );
};

export const useSeller = () => {
  const context = useContext(SellerContext);
  if (context === undefined) {
    throw new Error('useSeller must be used within a SellerProvider');
  }
  return context;
};

export interface SellerStats {
  grossRevenue: number;
  totalPlatformFees: number;
  totalNetRevenue: number;
  taxEstimate: number;
  todayRevenue: number;
  walletBalance: number;
  activeListingCount: number;
  lowStockItems: { id: string; title: string; quantity: number }[];
  pendingOrderCount: number;
  completedOrderCount: number;
  pendingOrders: Order[];
  clipOrdersCount: number;
  clipGrossRevenue: number;
}

export const useSellerStats = (): SellerStats => {
  const { sellerListings, sellerOrders, ledgerItems } = useSeller();

  return useMemo(() => {
    const safeOrders = Array.isArray(sellerOrders) ? sellerOrders : [];
    const safeListings = Array.isArray(sellerListings) ? sellerListings : [];
    const safeLedger = Array.isArray(ledgerItems) ? ledgerItems : [];

    const completedOrders = safeOrders.filter(o => o && (o.status === 'completed' || o.status === 'shipped' || o.status === 'delivered'));
    const pendingOrders = safeOrders.filter(o => o && (o.status === 'pending' || o.status === 'booked'));

    const ordersGross = completedOrders.reduce((sum, o) => sum + (o?.grossAmount ?? o?.amount ?? 0), 0);
    const ordersFees = completedOrders.reduce((sum, o) => sum + (o?.platformFee ?? Math.round((o?.amount || 0) * 0.05 * 100) / 100), 0);

    const ledgerInbound = safeLedger.filter(l => l && l.type === 'inbound' && l.status === 'completed');
    const ledgerGross = ledgerInbound.reduce((sum, l) => sum + (l?.grossAmount ?? l?.total ?? ((l?.value || 0) * (l?.volume || 1))), 0);
    const ledgerFees = ledgerInbound.reduce((sum, l) => sum + (l?.platformFee ?? Math.round(((l?.total || l?.value || 0)) * 0.05 * 100) / 100), 0);

    const grossRevenue = ordersGross + ledgerGross;
    const totalPlatformFees = ordersFees + ledgerFees;
    const totalNetRevenue = grossRevenue - totalPlatformFees;
    const taxEstimate = Math.round(totalNetRevenue * 0.18 * 100) / 100;

    const now = Date.now();
    const oneDayAgo = now - 24 * 60 * 60 * 1000;
    const todayRevenue = completedOrders
      .filter(o => {
        const rawTime = o?.createdAt;
        const timeNum = typeof rawTime === 'number' ? rawTime : (rawTime ? new Date(rawTime).getTime() || 0 : 0);
        return timeNum >= oneDayAgo;
      })
      .reduce((sum, o) => sum + (o?.grossAmount ?? o?.amount ?? 0), 0);

    const outboundLedger = safeLedger
      .filter(l => l && l.type === 'outbound' && l.status === 'completed')
      .reduce((sum, l) => sum + (l?.total || ((l?.value || 0) * (l?.volume || 1))), 0);
    const walletBalance = Math.max(0, totalNetRevenue - outboundLedger);

    const activeListings = safeListings.filter(l => l && (l.status === 'active' || !l.status));
    const activeListingCount = activeListings.length;

    const lowStockItems = safeListings
      .filter(l => l && ((l.stock !== undefined && l.stock <= 3) || (l.quantity !== undefined && l.quantity <= 3) || l.status === 'low_stock'))
      .map(l => ({
        id: l.id,
        title: l.title || l.titleGe || 'Listing Item',
        quantity: l.stock ?? l.quantity ?? 1
      }));

    const clipOrders = safeOrders.filter(o => o && o.source === 'clip');
    const clipOrdersCount = clipOrders.length;
    const clipGrossRevenue = clipOrders.reduce((sum, o) => sum + (o?.amount || 0), 0);

    return {
      grossRevenue,
      totalPlatformFees,
      totalNetRevenue,
      taxEstimate,
      todayRevenue,
      walletBalance,
      activeListingCount,
      lowStockItems,
      pendingOrderCount: pendingOrders.length,
      completedOrderCount: completedOrders.length,
      pendingOrders,
      clipOrdersCount,
      clipGrossRevenue
    };
  }, [sellerListings, sellerOrders, ledgerItems]);
};
