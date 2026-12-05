import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { PublicProfile } from '../types';
import {
  PublicHandleValidationError,
  PublicProfileWriteInput,
  sanitizePublicProfileInput,
  validatePublicHandle,
} from '../lib/publicProfile';

export const PUBLIC_PROFILES_COLLECTION = 'public_profiles';
export const USERNAMES_COLLECTION = 'usernames';

export interface HandleAvailabilityResult {
  available: boolean;
  normalized: string;
  reason?: PublicHandleValidationError | 'taken' | 'owned_by_self';
}

export interface PublicProfileListingSummary {
  id: string;
  sellerId: string;
  title: string;
  description?: string;
  price?: number;
  currency?: string;
  priceUnspecified?: boolean;
  isNegotiable?: boolean;
  category?: string;
  listingType?: string;
  status?: string;
  images?: string[];
  imageUrl?: string;
  location?: string;
  createdAt?: any;
}

export interface PublicProfileReviewSummary {
  id: string;
  sellerId: string;
  buyerId?: string;
  buyerName?: string;
  buyerAvatar?: string;
  orderId?: string;
  listingId?: string;
  listingTitle?: string;
  rating: number;
  comment?: string;
  createdAt?: any;
}

function getFirestoreErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as any).code === 'string') {
    return (err as any).code;
  }
  return '';
}

function toTimestampMillis(value: any): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Checks whether a handle is valid, non-reserved, and unclaimed in `usernames/{handle}`.
 */
export async function checkHandleAvailability(
  rawHandle: string,
  currentUid?: string | null
): Promise<HandleAvailabilityResult> {
  const validation = validatePublicHandle(rawHandle);
  if (!validation.valid) {
    return {
      available: false,
      normalized: validation.normalized,
      reason: validation.error,
    };
  }

  const snap = await getDoc(doc(db, USERNAMES_COLLECTION, validation.normalized));
  if (!snap.exists()) {
    return { available: true, normalized: validation.normalized };
  }

  const data = snap.data() as { uid?: string } | undefined;
  if (currentUid && data?.uid === currentUid) {
    return {
      available: true,
      normalized: validation.normalized,
      reason: 'owned_by_self',
    };
  }

  return {
    available: false,
    normalized: validation.normalized,
    reason: 'taken',
  };
}

/**
 * 2-step public resolution: `usernames/{handle}` -> `public_profiles/{uid}`.
 * Gracefully returns `null` when handle is invalid, missing, unpublished, or denied.
 */
export async function getPublicProfileByHandle(
  rawHandle: string
): Promise<PublicProfile | null> {
  const validation = validatePublicHandle(rawHandle);
  if (!validation.valid) {
    return null;
  }

  try {
    const usernameSnap = await getDoc(doc(db, USERNAMES_COLLECTION, validation.normalized));
    if (!usernameSnap.exists()) {
      return null;
    }

    const uid = (usernameSnap.data() as { uid?: unknown } | undefined)?.uid;
    if (typeof uid !== 'string' || !uid.trim()) {
      return null;
    }

    const profileSnap = await getDoc(doc(db, PUBLIC_PROFILES_COLLECTION, uid));
    if (!profileSnap.exists()) {
      return null;
    }

    const profile = profileSnap.data() as PublicProfile;
    if (!profile || profile.handle !== validation.normalized) {
      return null;
    }

    return { ...profile, uid: profileSnap.id };
  } catch (err) {
    const code = getFirestoreErrorCode(err);
    if (code === 'permission-denied') {
      // Expected for guests opening an unpublished profile handle
      return null;
    }
    throw err;
  }
}

/**
 * Reads the authenticated owner's own `public_profiles/{uid}` document.
 * Firestore rules allow `resource == null` for owners, so missing profile returns `null`.
 */
export async function getMyPublicProfile(uid: string): Promise<PublicProfile | null> {
  if (!uid || typeof uid !== 'string') return null;
  const snap = await getDoc(doc(db, PUBLIC_PROFILES_COLLECTION, uid));
  if (!snap.exists()) return null;
  return { ...(snap.data() as PublicProfile), uid: snap.id };
}

/**
 * Atomically creates or updates `public_profiles/{uid}` and keeps `usernames/{handle}`
 * strictly 1:1 synchronized inside a single Firestore transaction.
 * Does NOT touch `users/{uid}`.
 */
export async function saveMyPublicProfile(
  uid: string,
  rawInput: PublicProfileWriteInput
): Promise<PublicProfile> {
  if (!uid || typeof uid !== 'string') {
    throw new Error('Authentication required');
  }

  const sanitized = sanitizePublicProfileInput(rawInput);
  const profileRef = doc(db, PUBLIC_PROFILES_COLLECTION, uid);
  const targetHandleRef = doc(db, USERNAMES_COLLECTION, sanitized.handle);

  await runTransaction(db, async (tx) => {
    const existingProfileSnap = await tx.get(profileRef);
    const existingProfile = existingProfileSnap.exists()
      ? (existingProfileSnap.data() as PublicProfile)
      : null;

    const previousHandle = existingProfile?.handle || null;
    const isHandleChanging = previousHandle !== sanitized.handle;

    if (isHandleChanging) {
      const targetHandleSnap = await tx.get(targetHandleRef);
      if (targetHandleSnap.exists()) {
        const ownerUid = (targetHandleSnap.data() as { uid?: string } | undefined)?.uid;
        if (ownerUid !== uid) {
          const conflictErr = new Error('Handle is already taken');
          (conflictErr as any).code = 'already-exists';
          throw conflictErr;
        }
      }
    }

    const now = serverTimestamp();

    if (!existingProfile) {
      tx.set(targetHandleRef, {
        uid,
        createdAt: now,
        updatedAt: now,
      });
      tx.set(profileRef, {
        uid,
        ...sanitized,
        createdAt: now,
        updatedAt: now,
      });
      return;
    }

    if (isHandleChanging) {
      if (previousHandle) {
        tx.delete(doc(db, USERNAMES_COLLECTION, previousHandle));
      }
      tx.set(targetHandleRef, {
        uid,
        createdAt: now,
        updatedAt: now,
      });
    }

    tx.set(profileRef, {
      uid,
      ...sanitized,
      createdAt: existingProfile.createdAt,
      updatedAt: now,
    });
  });

  const saved = await getMyPublicProfile(uid);
  if (!saved) {
    return { uid, ...sanitized };
  }
  return saved;
}

/**
 * Atomically deletes `public_profiles/{uid}` and releases `usernames/{handle}`.
 * Does NOT touch `users/{uid}`.
 */
export async function deleteMyPublicProfile(uid: string): Promise<void> {
  if (!uid || typeof uid !== 'string') {
    throw new Error('Authentication required');
  }

  const profileRef = doc(db, PUBLIC_PROFILES_COLLECTION, uid);

  await runTransaction(db, async (tx) => {
    const profileSnap = await tx.get(profileRef);
    if (!profileSnap.exists()) return;

    const handle = (profileSnap.data() as Partial<PublicProfile> | undefined)?.handle;
    if (typeof handle === 'string' && handle.trim()) {
      tx.delete(doc(db, USERNAMES_COLLECTION, handle));
    }
    tx.delete(profileRef);
  });
}

/**
 * Fetches active listings for a public profile.
 * Uses composite index `(sellerId ASC, status ASC, createdAt DESC)` when available,
 * and falls back gracefully on `failed-precondition` until the index exists in Production.
 */
export async function fetchPublicProfileListings(
  sellerId: string,
  maxCount = 50
): Promise<PublicProfileListingSummary[]> {
  if (!sellerId) return [];
  const safeLimit = Math.max(1, Math.min(maxCount, 50));
  const listingsCol = collection(db, 'listings');

  try {
    const indexedQuery = query(
      listingsCol,
      where('sellerId', '==', sellerId),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(indexedQuery);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<PublicProfileListingSummary, 'id'>),
    }));
  } catch (err) {
    if (getFirestoreErrorCode(err) !== 'failed-precondition') {
      throw err;
    }

    const fallbackQuery = query(
      listingsCol,
      where('sellerId', '==', sellerId),
      limit(safeLimit)
    );
    const snap = await getDocs(fallbackQuery);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PublicProfileListingSummary, 'id'>),
      }))
      .filter((item) => !item.status || item.status === 'active')
      .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
  }
}

/**
 * Fetches seller reviews for a public profile.
 * Uses composite index `(sellerId ASC, createdAt DESC)` when available,
 * and falls back gracefully on `failed-precondition` until the index exists in Production.
 */
export async function fetchPublicProfileReviews(
  sellerId: string,
  maxCount = 50
): Promise<PublicProfileReviewSummary[]> {
  if (!sellerId) return [];
  const safeLimit = Math.max(1, Math.min(maxCount, 50));
  const reviewsCol = collection(db, 'seller_reviews');

  try {
    const indexedQuery = query(
      reviewsCol,
      where('sellerId', '==', sellerId),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(indexedQuery);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<PublicProfileReviewSummary, 'id'>),
    }));
  } catch (err) {
    if (getFirestoreErrorCode(err) !== 'failed-precondition') {
      throw err;
    }

    const fallbackQuery = query(
      reviewsCol,
      where('sellerId', '==', sellerId),
      limit(safeLimit)
    );
    const snap = await getDocs(fallbackQuery);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PublicProfileReviewSummary, 'id'>),
      }))
      .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
  }
}
