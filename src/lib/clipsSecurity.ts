import { Clip, MarketplaceItem } from '../types';

export const MAX_CLIP_CAPTION_LEN = 500;
export const MAX_CLIP_COMMENT_LEN = 1000;
export const MAX_CLIP_SOUND_LEN = 200;
export const MAX_CLIP_CREATOR_NAME_LEN = 200;
export const MAX_CLIP_URL_LEN = 2000;
export const MAX_CLIP_THUMBNAIL_LEN = 500000;
export const MAX_CLIP_BATCH_DELETES = 450;

export type ClipSecurityErrorCode =
  | 'UNAUTHENTICATED'
  | 'INVALID_ID'
  | 'INVALID_INPUT'
  | 'CLIP_NOT_FOUND'
  | 'COMMENT_NOT_FOUND'
  | 'FORBIDDEN_CLIP_EDIT'
  | 'FORBIDDEN_CLIP_DELETE'
  | 'FORBIDDEN_COMMENT_DELETE'
  | 'COUNTER_UNDERFLOW';

export class ClipSecurityError extends Error {
  readonly code: ClipSecurityErrorCode;
  readonly messageKa: string;

  constructor(code: ClipSecurityErrorCode, messageEn: string, messageKa: string) {
    super(messageEn);
    this.name = 'ClipSecurityError';
    this.code = code;
    this.messageKa = messageKa;
  }
}

export interface DocumentSnapshotLike {
  exists: boolean | (() => boolean);
  data: () => Record<string, any> | undefined;
}

export interface ClipTransactionLike {
  get: (ref: any) => Promise<DocumentSnapshotLike>;
  set: (ref: any, data: Record<string, any>) => any;
  update: (ref: any, patch: Record<string, any>) => any;
  delete: (ref: any) => any;
}

export interface ClipBatchLike {
  delete: (ref: any) => any;
}

function snapExists(snap: DocumentSnapshotLike | null | undefined): boolean {
  if (!snap) return false;
  return typeof snap.exists === 'function' ? Boolean(snap.exists()) : Boolean(snap.exists);
}

export function isValidFirestoreDocId(id: string | null | undefined): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function normalizeNonNegativeInt(value: unknown): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  return 0;
}

export function isSafeHttpUrl(url: unknown, maxLen = MAX_CLIP_URL_LEN): url is string {
  return (
    typeof url === 'string' &&
    url.length >= 1 &&
    url.length <= maxLen &&
    /^https?:\/\/.+/.test(url)
  );
}

export function isSafeClipImageOrEmpty(url: unknown, maxLen = MAX_CLIP_URL_LEN): string {
  if (typeof url !== 'string' || !url) return '';
  if (url.length > maxLen) return '';
  if (/^https?:\/\/.+/.test(url)) return url;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) return url;
  return '';
}

export function validateClipCaption(caption: unknown): string {
  if (typeof caption !== 'string') {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      'Clip caption must be a string.',
      'კლიპის აღწერა უნდა იყოს ტექსტი.'
    );
  }
  const trimmed = caption.trim();
  if (trimmed.length > MAX_CLIP_CAPTION_LEN) {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      `Caption must be ${MAX_CLIP_CAPTION_LEN} characters or fewer.`,
      `აღწერა არ უნდა აღემატებოდეს ${MAX_CLIP_CAPTION_LEN} სიმბოლოს.`
    );
  }
  return trimmed;
}

export function validateClipCommentText(text: unknown): string {
  if (typeof text !== 'string') {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      'Comment text must be a string.',
      'კომენტარი უნდა იყოს ტექსტი.'
    );
  }
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      'Comment cannot be empty.',
      'კომენტარი ცარიელი ვერ იქნება.'
    );
  }
  if (trimmed.length > MAX_CLIP_COMMENT_LEN) {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      `Comment must be ${MAX_CLIP_COMMENT_LEN} characters or fewer.`,
      `კომენტარი არ უნდა აღემატებოდეს ${MAX_CLIP_COMMENT_LEN} სიმბოლოს.`
    );
  }
  return trimmed;
}

export function validateClipTrimBounds(
  trimStart: number,
  trimEnd: number,
  maxDuration = 3600
): { trimStart: number; trimEnd: number } {
  if (
    !Number.isFinite(trimStart) ||
    !Number.isFinite(trimEnd) ||
    trimStart < 0 ||
    trimEnd <= 0 ||
    trimStart > maxDuration ||
    trimEnd > maxDuration ||
    trimEnd < trimStart
  ) {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      'Invalid video trim bounds.',
      'ვიდეოს მოჭრის დროის მონაკვეთი არასწორია.'
    );
  }
  return {
    trimStart: Number(trimStart.toFixed(2)),
    trimEnd: Number(trimEnd.toFixed(2)),
  };
}

export interface ToggleClipLikeTxParams {
  tx: ClipTransactionLike;
  clipRef: any;
  likeRef: any;
  clipId: string;
  userId: string | null | undefined;
  createdAt: any;
}

export async function toggleClipLikeInTransaction({
  tx,
  clipRef,
  likeRef,
  clipId,
  userId,
  createdAt,
}: ToggleClipLikeTxParams): Promise<{ liked: boolean; likesCount: number }> {
  if (!userId || !isValidFirestoreDocId(userId)) {
    throw new ClipSecurityError(
      'UNAUTHENTICATED',
      'Authentication is required to like a clip.',
      'კლიპის მოსაწონებლად საჭიროა ავტორიზაცია.'
    );
  }
  if (!isValidFirestoreDocId(clipId)) {
    throw new ClipSecurityError(
      'INVALID_ID',
      'Invalid clip identifier.',
      'კლიპის იდენტიფიკატორი არასწორია.'
    );
  }

  const [clipSnap, likeSnap] = await Promise.all([tx.get(clipRef), tx.get(likeRef)]);
  if (!snapExists(clipSnap)) {
    throw new ClipSecurityError(
      'CLIP_NOT_FOUND',
      'Clip no longer exists.',
      'კლიპი ბაზაში ვერ მოიძებნა.'
    );
  }

  const clipData = clipSnap.data() || {};
  const currentLikesCount = normalizeNonNegativeInt(clipData.likesCount);
  const alreadyLiked = snapExists(likeSnap);

  if (alreadyLiked) {
    if (currentLikesCount < 1) {
      throw new ClipSecurityError(
        'COUNTER_UNDERFLOW',
        'Clip likesCount cannot be decremented below zero.',
        'მოწონებების რაოდენობა ვერ იქნება უარყოფითი.'
      );
    }
    const nextCount = currentLikesCount - 1;
    tx.delete(likeRef);
    tx.update(clipRef, { likesCount: nextCount });
    return { liked: false, likesCount: nextCount };
  }

  const nextCount = currentLikesCount + 1;
  tx.set(likeRef, {
    userId,
    clipId,
    createdAt,
  });
  tx.update(clipRef, { likesCount: nextCount });
  return { liked: true, likesCount: nextCount };
}

export interface AddClipCommentTxParams {
  tx: ClipTransactionLike;
  clipRef: any;
  commentRef: any;
  clipId: string;
  commentId: string;
  userId: string | null | undefined;
  userName?: string | null;
  userAvatar?: string | null;
  text: string;
  createdAt: any;
}

export async function addClipCommentInTransaction({
  tx,
  clipRef,
  commentRef,
  clipId,
  commentId,
  userId,
  userName,
  userAvatar,
  text,
  createdAt,
}: AddClipCommentTxParams): Promise<{
  commentId: string;
  commentsCount: number;
  commentData: Record<string, any>;
}> {
  if (!userId || !isValidFirestoreDocId(userId)) {
    throw new ClipSecurityError(
      'UNAUTHENTICATED',
      'Authentication is required to post a comment.',
      'კომენტარის დასატოვებლად საჭიროა ავტორიზაცია.'
    );
  }
  if (!isValidFirestoreDocId(clipId) || !isValidFirestoreDocId(commentId)) {
    throw new ClipSecurityError(
      'INVALID_ID',
      'Invalid clip or comment identifier.',
      'კლიპის ან კომენტარის იდენტიფიკატორი არასწორია.'
    );
  }

  const cleanText = validateClipCommentText(text);
  const safeUserName =
    typeof userName === 'string' && userName.trim().length > 0
      ? userName.trim().slice(0, MAX_CLIP_CREATOR_NAME_LEN)
      : 'Proton User';
  const safeUserAvatar = isSafeClipImageOrEmpty(userAvatar, MAX_CLIP_URL_LEN);

  const clipSnap = await tx.get(clipRef);
  if (!snapExists(clipSnap)) {
    throw new ClipSecurityError(
      'CLIP_NOT_FOUND',
      'Clip no longer exists.',
      'კლიპი ბაზაში ვერ მოიძებნა.'
    );
  }

  const clipData = clipSnap.data() || {};
  const nextCommentsCount = normalizeNonNegativeInt(clipData.commentsCount) + 1;

  const commentData = {
    clipId,
    userId,
    userName: safeUserName,
    userAvatar: safeUserAvatar,
    text: cleanText,
    createdAt,
  };

  tx.set(commentRef, commentData);
  tx.update(clipRef, {
    commentsCount: nextCommentsCount,
    lastCommentOpId: commentId,
  });

  return {
    commentId,
    commentsCount: nextCommentsCount,
    commentData,
  };
}

export interface DeleteClipCommentTxParams {
  tx: ClipTransactionLike;
  clipRef: any;
  commentRef: any;
  clipId: string;
  commentId: string;
  callerUid: string | null | undefined;
}

export async function deleteClipCommentInTransaction({
  tx,
  clipRef,
  commentRef,
  clipId,
  commentId,
  callerUid,
}: DeleteClipCommentTxParams): Promise<{ commentId: string; commentsCount: number }> {
  if (!callerUid || !isValidFirestoreDocId(callerUid)) {
    throw new ClipSecurityError(
      'UNAUTHENTICATED',
      'Authentication is required to delete a comment.',
      'კომენტარის წასაშლელად საჭიროა ავტორიზაცია.'
    );
  }
  if (!isValidFirestoreDocId(clipId) || !isValidFirestoreDocId(commentId)) {
    throw new ClipSecurityError(
      'INVALID_ID',
      'Invalid clip or comment identifier.',
      'კლიპის ან კომენტარის იდენტიფიკატორი არასწორია.'
    );
  }

  const [clipSnap, commentSnap] = await Promise.all([tx.get(clipRef), tx.get(commentRef)]);
  if (!snapExists(clipSnap)) {
    throw new ClipSecurityError(
      'CLIP_NOT_FOUND',
      'Clip no longer exists.',
      'კლიპი ბაზაში ვერ მოიძებნა.'
    );
  }
  if (!snapExists(commentSnap)) {
    throw new ClipSecurityError(
      'COMMENT_NOT_FOUND',
      'Comment no longer exists.',
      'კომენტარი ვერ მოიძებნა.'
    );
  }

  const clipData = clipSnap.data() || {};
  const commentData = commentSnap.data() || {};

  if (commentData.userId !== callerUid && clipData.creatorId !== callerUid) {
    throw new ClipSecurityError(
      'FORBIDDEN_COMMENT_DELETE',
      'You can only delete your own comments or comments on your own clips.',
      'თქვენ შეგიძლიათ წაშალოთ მხოლოდ საკუთარი კომენტარი ან თქვენს კლიპზე დაწერილი კომენტარი.'
    );
  }

  const currentCount = normalizeNonNegativeInt(clipData.commentsCount);
  if (currentCount < 1) {
    throw new ClipSecurityError(
      'COUNTER_UNDERFLOW',
      'Clip commentsCount cannot be decremented below zero.',
      'კომენტარების რაოდენობა ვერ იქნება უარყოფითი.'
    );
  }

  const nextCount = currentCount - 1;
  tx.delete(commentRef);
  tx.update(clipRef, {
    commentsCount: nextCount,
    lastCommentOpId: commentId,
  });

  return { commentId, commentsCount: nextCount };
}

export interface DeleteClipBatchParams {
  batch: ClipBatchLike;
  clipRef: any;
  commentRefs: any[];
  clipCreatorId: string;
  callerUid: string | null | undefined;
}

export function deleteClipAndCommentsInBatch({
  batch,
  clipRef,
  commentRefs,
  clipCreatorId,
  callerUid,
}: DeleteClipBatchParams): { deletedCommentCount: number; hasOverflowComments: boolean } {
  if (!callerUid || !isValidFirestoreDocId(callerUid)) {
    throw new ClipSecurityError(
      'UNAUTHENTICATED',
      'Authentication is required to delete a clip.',
      'კლიპის წასაშლელად საჭიროა ავტორიზაცია.'
    );
  }
  if (callerUid !== clipCreatorId) {
    throw new ClipSecurityError(
      'FORBIDDEN_CLIP_DELETE',
      'You can only delete your own clips.',
      'თქვენ არ გაქვთ ამ კლიპის წაშლის უფლება.'
    );
  }

  const boundedComments = commentRefs.slice(0, MAX_CLIP_BATCH_DELETES);
  for (const cRef of boundedComments) {
    batch.delete(cRef);
  }
  batch.delete(clipRef);

  return {
    deletedCommentCount: boundedComments.length,
    hasOverflowComments: commentRefs.length > MAX_CLIP_BATCH_DELETES,
  };
}

export interface BuildClipCreateInput {
  videoUrl: string;
  caption: string;
  soundName?: string | null;
  creatorId: string;
  creatorName?: string | null;
  creatorAvatar?: string | null;
  thumbnailUrl?: string | null;
  duration?: number | null;
  taggedListing?: MarketplaceItem | null;
  createdAt: any;
}

export function buildVerifiedClipCreatePayload(input: BuildClipCreateInput): Record<string, any> {
  if (!isValidFirestoreDocId(input.creatorId)) {
    throw new ClipSecurityError(
      'UNAUTHENTICATED',
      'Valid authenticated creatorId is required.',
      'კლიპის გამოსაქვეყნებლად საჭიროა ავტორიზაცია.'
    );
  }
  if (!isSafeHttpUrl(input.videoUrl, MAX_CLIP_URL_LEN)) {
    throw new ClipSecurityError(
      'INVALID_INPUT',
      'Clip videoUrl must be a valid HTTP(S) URL.',
      'ვიდეოს ბმული არასწორია.'
    );
  }

  const cleanCaption = validateClipCaption(input.caption);
  const safeCreatorName =
    typeof input.creatorName === 'string' && input.creatorName.trim().length > 0
      ? input.creatorName.trim().slice(0, MAX_CLIP_CREATOR_NAME_LEN)
      : 'Proton Creator';
  const safeSoundName =
    typeof input.soundName === 'string'
      ? input.soundName.trim().slice(0, MAX_CLIP_SOUND_LEN)
      : '';
  const safeCreatorAvatar = isSafeClipImageOrEmpty(input.creatorAvatar, MAX_CLIP_URL_LEN);
  const safeThumbnail = isSafeClipImageOrEmpty(input.thumbnailUrl, MAX_CLIP_THUMBNAIL_LEN);
  const safeDuration =
    typeof input.duration === 'number' && Number.isFinite(input.duration) && input.duration >= 0
      ? Math.min(3600, Math.round(input.duration))
      : 15;

  const payload: Record<string, any> = {
    videoUrl: input.videoUrl,
    caption: cleanCaption,
    soundName: safeSoundName,
    creatorId: input.creatorId,
    creatorName: safeCreatorName,
    creatorAvatar: safeCreatorAvatar,
    thumbnailUrl: safeThumbnail,
    duration: safeDuration,
    likesCount: 0,
    likes: [],
    commentsCount: 0,
    createdAt: input.createdAt,
  };

  if (input.taggedListing && isValidFirestoreDocId(input.taggedListing.id)) {
    const item = input.taggedListing;
    const rawImg = item.images?.[0] || item.image || '';
    payload.productId = item.id;
    payload.productInfo = {
      id: item.id,
      title: String(item.title || 'Product').slice(0, 200),
      price: typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0 ? item.price : 0,
      image: isSafeClipImageOrEmpty(rawImg, MAX_CLIP_URL_LEN),
      category: String(item.category || 'Product').slice(0, 100),
    };
  }

  return payload;
}

export function assertCanEditClip(clip: Pick<Clip, 'creatorId'>, callerUid: string | null | undefined): void {
  if (!callerUid || !isValidFirestoreDocId(callerUid)) {
    throw new ClipSecurityError(
      'UNAUTHENTICATED',
      'Authentication required to modify this clip.',
      'კლიპის რედაქტირებისთვის საჭიროა ავტორიზაცია.'
    );
  }
  if (clip.creatorId !== callerUid) {
    throw new ClipSecurityError(
      'FORBIDDEN_CLIP_EDIT',
      'Only the clip creator can modify this clip.',
      'კლიპის რედაქტირება შეუძლია მხოლოდ მის ავტორს.'
    );
  }
}
