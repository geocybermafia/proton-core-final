import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  processMarketMessageNotification,
  processMarketMessageConversationUpdate,
  processMarketMessageCreated
} from '../functions/src/index';

// ============================================================================
// IN-MEMORY FIRESTORE TEST DOUBLE (for exercising real processMarketMessageNotification)
// Supports .collection(...).doc(...).get() and atomic .create() semantics
// ============================================================================

class FakeDocSnapshot {
  constructor(
    public readonly id: string,
    private readonly _data: Record<string, any> | undefined
  ) {}

  get exists(): boolean {
    return this._data !== undefined;
  }

  data(): Record<string, any> | undefined {
    return this._data ? { ...this._data } : undefined;
  }
}

class FakeDocRef {
  constructor(
    private readonly store: Map<string, Record<string, any>>,
    public readonly path: string,
    public readonly id: string
  ) {}

  async get(): Promise<FakeDocSnapshot> {
    return new FakeDocSnapshot(this.id, this.store.get(this.path));
  }

  async create(data: Record<string, any>): Promise<void> {
    if (this.store.has(this.path)) {
      const err: any = new Error(`6 ALREADY_EXISTS: Document already exists: ${this.path}`);
      err.code = 6;
      throw err;
    }
    this.store.set(this.path, structuredClone(data));
  }

  async set(data: Record<string, any>, options?: { merge?: boolean }): Promise<void> {
    if (options?.merge) {
      const existing = this.store.get(this.path) || {};
      this.store.set(this.path, { ...structuredClone(existing), ...structuredClone(data) });
    } else {
      this.store.set(this.path, structuredClone(data));
    }
  }

  collection(subName: string): FakeCollectionRef {
    return new FakeCollectionRef(this.store, `${this.path}/${subName}`);
  }
}

class FakeCollectionRef {
  constructor(
    private readonly store: Map<string, Record<string, any>>,
    private readonly basePath: string
  ) {}

  doc(id: string): FakeDocRef {
    return new FakeDocRef(this.store, `${this.basePath}/${id}`, id);
  }
}

class FakeFirestore {
  public readonly store = new Map<string, Record<string, any>>();

  seedListing(listingId: string, data: Record<string, any>): void {
    this.store.set(`listings/${listingId}`, structuredClone(data));
  }

  seedConversation(conversationId: string, data: Record<string, any>): void {
    this.store.set(`market_conversations/${conversationId}`, structuredClone(data));
  }

  seedOrder(orderId: string, data: Record<string, any>): void {
    this.store.set(`orders/${orderId}`, structuredClone(data));
  }

  collection(name: string): FakeCollectionRef {
    return new FakeCollectionRef(this.store, name);
  }

  async runTransaction<T>(updateFn: (tx: any) => Promise<T>): Promise<T> {
    const tx = {
      get: async (ref: FakeDocRef) => ref.get(),
      set: (ref: FakeDocRef, data: Record<string, any>, options?: { merge?: boolean }) => {
        if (options?.merge) {
          const existing = this.store.get(ref.path) || {};
          this.store.set(ref.path, { ...structuredClone(existing), ...structuredClone(data) });
        } else {
          this.store.set(ref.path, structuredClone(data));
        }
      },
      create: (ref: FakeDocRef, data: Record<string, any>) => {
        if (this.store.has(ref.path)) {
          const err: any = new Error(`6 ALREADY_EXISTS: Document already exists: ${ref.path}`);
          err.code = 6;
          throw err;
        }
        this.store.set(ref.path, structuredClone(data));
      }
    };
    return updateFn(tx);
  }

  getConversation(conversationId: string): Record<string, any> | undefined {
    const val = this.store.get(`market_conversations/${conversationId}`);
    return val ? structuredClone(val) : undefined;
  }

  getUnreadMessages(conversationId: string, recipientId: string): string[] {
    const prefix = `market_conversations/${conversationId}/unread/${recipientId}/messages/`;
    const ids: string[] = [];
    for (const path of this.store.keys()) {
      if (path.startsWith(prefix)) {
        ids.push(path.slice(prefix.length));
      }
    }
    return ids;
  }

  getUserNotifications(userId: string): Array<{ id: string; data: Record<string, any> }> {
    const prefix = `users/${userId}/notifications/`;
    const results: Array<{ id: string; data: Record<string, any> }> = [];
    for (const [path, data] of this.store.entries()) {
      if (path.startsWith(prefix)) {
        results.push({ id: path.slice(prefix.length), data });
      }
    }
    return results;
  }

  countAllNotifications(): number {
    let count = 0;
    for (const path of this.store.keys()) {
      if (/^users\/[^/]+\/notifications\/[^/]+$/.test(path)) {
        count += 1;
      }
    }
    return count;
  }
}

const silentLogger = {
  log: () => {},
  warn: () => {},
  error: () => {}
};

// ============================================================================
// FIRESTORE SECURITY RULES SIMULATOR FOR match /market_messages/{messageId}
// Mirrors firestore.rules `isTrustedMarketMessageSource` + `allow create` verbatim
// (including dual-branch verification for deleted listings via market_conversations / orders)
// ============================================================================

interface RuleListing {
  id: string;
  sellerId: string;
}

interface RuleConversation {
  listingId?: string;
  buyerId?: string;
  sellerId?: string;
  participants?: unknown;
}

interface RuleOrder {
  listingId?: string;
  buyerId?: string;
  sellerId?: string;
}

const ALLOWED_MARKET_MESSAGE_KEYS = new Set([
  'conversationId', 'listingId', 'listingTitle',
  'senderId', 'senderName', 'senderAvatar',
  'text', 'createdAt',
  'sellerId', 'buyerId', 'receiverId', 'participants',
  'orderId'
]);

const isValidId = (id: unknown): boolean => {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
};

function evaluateMarketMessageCreateRule(
  messageId: string,
  incoming: Record<string, any>,
  auth: { uid: string } | null,
  listingsDb: Map<string, RuleListing>,
  conversationsDb: Map<string, RuleConversation> = new Map(),
  ordersDb: Map<string, RuleOrder> = new Map()
): { allowed: boolean; reason?: string } {
  if (!auth) return { allowed: false, reason: 'UNAUTHENTICATED' };
  if (!isValidId(messageId)) return { allowed: false, reason: 'INVALID_MESSAGE_ID' };
  if (!incoming || typeof incoming !== 'object') return { allowed: false, reason: 'INVALID_PAYLOAD' };

  for (const key of Object.keys(incoming)) {
    if (!ALLOWED_MARKET_MESSAGE_KEYS.has(key)) {
      return { allowed: false, reason: 'UNEXPECTED_FIELD' };
    }
  }

  if (incoming.senderId !== auth.uid) return { allowed: false, reason: 'SENDER_ID_MISMATCH' };
  if (!Array.isArray(incoming.participants) || incoming.participants.length !== 2) {
    return { allowed: false, reason: 'INVALID_PARTICIPANTS_ARRAY' };
  }
  if (!incoming.participants.includes(auth.uid)) {
    return { allowed: false, reason: 'AUTH_NOT_IN_PARTICIPANTS' };
  }
  if (typeof incoming.buyerId !== 'string' || !isValidId(incoming.buyerId)) {
    return { allowed: false, reason: 'INVALID_BUYER_ID' };
  }
  if (typeof incoming.sellerId !== 'string' || !isValidId(incoming.sellerId)) {
    return { allowed: false, reason: 'INVALID_SELLER_ID' };
  }
  if (incoming.buyerId === incoming.sellerId) {
    return { allowed: false, reason: 'SELF_CHAT_FORBIDDEN' };
  }
  if (typeof incoming.listingId !== 'string' || !isValidId(incoming.listingId)) {
    return { allowed: false, reason: 'INVALID_LISTING_ID' };
  }
  if (!incoming.participants.includes(incoming.buyerId) || !incoming.participants.includes(incoming.sellerId)) {
    return { allowed: false, reason: 'PARTICIPANTS_MISMATCH' };
  }
  if (typeof incoming.conversationId !== 'string' || incoming.conversationId !== `${incoming.listingId}_${incoming.buyerId}`) {
    return { allowed: false, reason: 'CONVERSATION_ID_MISMATCH' };
  }
  const expectedReceiver = auth.uid === incoming.sellerId ? incoming.buyerId : incoming.sellerId;
  if (incoming.receiverId !== expectedReceiver) {
    return { allowed: false, reason: 'RECEIVER_ID_MISMATCH' };
  }
  if (typeof incoming.text !== 'string' || incoming.text.length === 0 || incoming.text.length > 2000) {
    return { allowed: false, reason: 'INVALID_TEXT' };
  }
  if ('listingTitle' in incoming && (typeof incoming.listingTitle !== 'string' || incoming.listingTitle.length > 300)) {
    return { allowed: false, reason: 'INVALID_LISTING_TITLE' };
  }
  if ('orderId' in incoming && (typeof incoming.orderId !== 'string' || !isValidId(incoming.orderId))) {
    return { allowed: false, reason: 'INVALID_ORDER_ID' };
  }
  if ('senderAvatar' in incoming && (typeof incoming.senderAvatar !== 'string' || incoming.senderAvatar.length > 2000)) {
    return { allowed: false, reason: 'INVALID_SENDER_AVATAR' };
  }
  if ('senderName' in incoming && (typeof incoming.senderName !== 'string' || incoming.senderName.length > 200)) {
    return { allowed: false, reason: 'INVALID_SENDER_NAME' };
  }

  // Dual-branch trusted-source check (mirrors firestore.rules `isTrustedMarketMessageSource`)
  const listing = listingsDb.get(incoming.listingId);
  if (listing) {
    if (listing.sellerId !== incoming.sellerId) {
      return { allowed: false, reason: 'FORGED_SELLER_ID' };
    }
    return { allowed: true };
  }

  const conv = conversationsDb.get(incoming.conversationId);
  if (conv) {
    const convListing = typeof conv.listingId === 'string' ? conv.listingId : '';
    const convBuyer = typeof conv.buyerId === 'string' ? conv.buyerId : '';
    const convSeller = typeof conv.sellerId === 'string' ? conv.sellerId : '';
    const participantsOk = !('participants' in conv) || (
      Array.isArray(conv.participants) &&
      conv.participants.length === 2 &&
      conv.participants.includes(incoming.buyerId) &&
      conv.participants.includes(incoming.sellerId)
    );
    if (
      convListing !== incoming.listingId ||
      convBuyer !== incoming.buyerId ||
      convSeller !== incoming.sellerId ||
      !participantsOk
    ) {
      return { allowed: false, reason: 'CONVERSATION_PARTICIPANT_MISMATCH' };
    }
    return { allowed: true };
  }

  if ('orderId' in incoming && typeof incoming.orderId === 'string' && isValidId(incoming.orderId)) {
    const order = ordersDb.get(incoming.orderId);
    if (order) {
      const orderListing = typeof order.listingId === 'string' ? order.listingId : '';
      const orderBuyer = typeof order.buyerId === 'string' ? order.buyerId : '';
      const orderSeller = typeof order.sellerId === 'string' ? order.sellerId : '';
      if (
        orderListing !== incoming.listingId ||
        orderBuyer !== incoming.buyerId ||
        orderSeller !== incoming.sellerId
      ) {
        return { allowed: false, reason: 'ORDER_MISMATCH' };
      }
      return { allowed: true };
    }
  }

  return { allowed: false, reason: 'LISTING_NOT_FOUND' };
}

// ============================================================================
// TEST SUITE: CHAT-AUD-01 TWO-WAY MARKET CHAT NOTIFICATIONS
// ============================================================================

describe('PROTON CHAT-AUD-01: Two-Way Market Chat Notifications (Unit & Logic)', () => {
  const buyerId = 'buyer_alice_001';
  const sellerId = 'seller_bob_002';
  const otherBuyerId = 'buyer_carol_003';
  const attackerId = 'attacker_mallory_999';
  const listingId = 'listing_cnc_100';

  const makeValidListingDb = () => {
    const db = new FakeFirestore();
    db.seedListing(listingId, {
      id: listingId,
      sellerId,
      sellerName: 'Bob Studio',
      title: 'CNC Spindle Kit',
      status: 'active'
    });
    return db;
  };

  it('1. Buyer -> Seller: creates exactly one notification for the real seller', async () => {
    const db = makeValidListingDb();
    const res = await processMarketMessageNotification({
      messageId: 'msg_b2s_001',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: buyerId,
        senderName: 'Alice',
        text: 'Hello, is this still available?',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId]
      },
      firestore: db,
      now: () => 1700000001000,
      logger: silentLogger
    });

    assert.equal(res.created, true);
    assert.equal(res.recipientId, sellerId);
    assert.equal(res.notificationId, 'market_msg_msg_b2s_001');

    const sellerNotifs = db.getUserNotifications(sellerId);
    const buyerNotifs = db.getUserNotifications(buyerId);
    assert.equal(sellerNotifs.length, 1);
    assert.equal(buyerNotifs.length, 0);
    assert.equal(sellerNotifs[0].id, 'market_msg_msg_b2s_001');
    assert.equal(sellerNotifs[0].data.type, 'market_message');
    assert.equal(sellerNotifs[0].data.category, 'market');
    assert.equal(sellerNotifs[0].data.read, false);
    assert.equal(sellerNotifs[0].data.conversationId, `${listingId}_${buyerId}`);
    assert.equal(sellerNotifs[0].data.sellerId, sellerId);
    assert.equal(sellerNotifs[0].data.buyerId, buyerId);
    assert.equal(sellerNotifs[0].data.listingId, listingId);
  });

  it('2. Seller -> Buyer: creates exactly one notification for the buyer when seller replies', async () => {
    const db = makeValidListingDb();
    const res = await processMarketMessageNotification({
      messageId: 'msg_s2b_002',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: sellerId,
        senderName: 'Bob Studio',
        text: 'Yes, ready to ship today!',
        sellerId,
        buyerId,
        receiverId: buyerId,
        participants: [buyerId, sellerId]
      },
      firestore: db,
      now: () => 1700000002000,
      logger: silentLogger
    });

    assert.equal(res.created, true);
    assert.equal(res.recipientId, buyerId);
    assert.equal(res.notificationId, 'market_msg_msg_s2b_002');

    const buyerNotifs = db.getUserNotifications(buyerId);
    const sellerNotifs = db.getUserNotifications(sellerId);
    assert.equal(buyerNotifs.length, 1);
    assert.equal(sellerNotifs.length, 0);
    assert.equal(buyerNotifs[0].id, 'market_msg_msg_s2b_002');
    assert.equal(buyerNotifs[0].data.conversationId, `${listingId}_${buyerId}`);
    assert.equal(buyerNotifs[0].data.metadata.senderId, sellerId);
    assert.equal(buyerNotifs[0].data.metadata.recipientId, buyerId);
  });

  it('3. Order-linked chat: preserves orderId and notifies both buyer -> seller and seller -> buyer', async () => {
    const db = makeValidListingDb();
    const orderId = 'ord_cnc_777';

    const buyerSend = await processMarketMessageNotification({
      messageId: 'msg_ord_1',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: buyerId,
        senderName: 'Alice',
        text: 'Can you share tracking number?',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId],
        orderId
      },
      firestore: db,
      now: () => 1700000003000,
      logger: silentLogger
    });

    const sellerReply = await processMarketMessageNotification({
      messageId: 'msg_ord_2',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: sellerId,
        senderName: 'Bob Studio',
        text: 'Tracking: TRK-9912',
        sellerId,
        buyerId,
        receiverId: buyerId,
        participants: [buyerId, sellerId],
        orderId
      },
      firestore: db,
      now: () => 1700000004000,
      logger: silentLogger
    });

    assert.equal(buyerSend.created, true);
    assert.equal(buyerSend.recipientId, sellerId);
    assert.equal(sellerReply.created, true);
    assert.equal(sellerReply.recipientId, buyerId);

    const sellerNotifs = db.getUserNotifications(sellerId);
    const buyerNotifs = db.getUserNotifications(buyerId);
    assert.equal(sellerNotifs[0].data.orderId, orderId);
    assert.equal(sellerNotifs[0].data.metadata.orderId, orderId);
    assert.equal(buyerNotifs[0].data.orderId, orderId);
    assert.equal(buyerNotifs[0].data.metadata.orderId, orderId);
  });

  it('4. Self-messaging: buyerId === sellerId never creates any notification', async () => {
    const db = makeValidListingDb();
    const res = await processMarketMessageNotification({
      messageId: 'msg_self_001',
      messageData: {
        conversationId: `${listingId}_${sellerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: sellerId,
        text: 'Talking to myself',
        sellerId,
        buyerId: sellerId,
        receiverId: sellerId,
        participants: [sellerId, sellerId]
      },
      firestore: db,
      logger: silentLogger
    });

    assert.equal(res.created, false);
    assert.equal(res.reason, 'self_messaging_forbidden');
    assert.equal(db.countAllNotifications(), 0);
  });

  it('5. Forged sellerId / non-existent listing: never creates any notification', async () => {
    const db = makeValidListingDb();

    // Forged sellerId mismatching listing.sellerId
    const forgedRes = await processMarketMessageNotification({
      messageId: 'msg_forged_seller',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: buyerId,
        text: 'Spoofing sellerId',
        sellerId: attackerId,
        buyerId,
        receiverId: attackerId,
        participants: [buyerId, attackerId]
      },
      firestore: db,
      logger: silentLogger
    });
    assert.equal(forgedRes.created, false);
    assert.equal(forgedRes.reason, 'seller_mismatch');

    // Non-existent listing
    const missingListingRes = await processMarketMessageNotification({
      messageId: 'msg_no_listing',
      messageData: {
        conversationId: `ghost_listing_${buyerId}`,
        listingId: 'ghost_listing',
        listingTitle: 'Ghost Item',
        senderId: buyerId,
        text: 'No listing exists',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId]
      },
      firestore: db,
      logger: silentLogger
    });
    assert.equal(missingListingRes.created, false);
    assert.equal(missingListingRes.reason, 'listing_not_found');
    assert.equal(db.countAllNotifications(), 0);
  });

  it('6. Missing, incomplete, or tampered participant/routing fields: creates zero notifications', async () => {
    const db = makeValidListingDb();

    const baseValid = {
      conversationId: `${listingId}_${buyerId}`,
      listingId,
      listingTitle: 'CNC Spindle Kit',
      senderId: buyerId,
      text: 'Test message',
      sellerId,
      buyerId,
      receiverId: sellerId,
      participants: [buyerId, sellerId]
    };

    const invalidCases: Array<{ label: string; data: any }> = [
      { label: 'null data', data: null },
      { label: 'missing sellerId', data: { ...baseValid, sellerId: '' } },
      { label: 'missing buyerId', data: { ...baseValid, buyerId: undefined } },
      { label: 'missing listingId', data: { ...baseValid, listingId: '' } },
      { label: 'missing senderId', data: { ...baseValid, senderId: '' } },
      { label: 'missing conversationId', data: { ...baseValid, conversationId: '' } },
      { label: 'forged conversationId', data: { ...baseValid, conversationId: `${listingId}_${otherBuyerId}` } },
      { label: 'sender not participant', data: { ...baseValid, senderId: attackerId } },
      { label: 'participants missing array', data: { ...baseValid, participants: undefined } },
      { label: 'participants includes stranger', data: { ...baseValid, participants: [buyerId, attackerId] } },
      { label: 'receiverId mismatch', data: { ...baseValid, receiverId: attackerId } }
    ];

    for (let i = 0; i < invalidCases.length; i += 1) {
      const c = invalidCases[i];
      const res = await processMarketMessageNotification({
        messageId: `msg_invalid_${i}`,
        messageData: c.data,
        firestore: db,
        logger: silentLogger
      });
      assert.equal(res.created, false, `Expected rejected for case: ${c.label}`);
    }

    assert.equal(db.countAllNotifications(), 0);
  });

  it('7. Idempotency: duplicate sequential or concurrent invocations produce only one notification', async () => {
    const db = makeValidListingDb();
    const payload = {
      conversationId: `${listingId}_${buyerId}`,
      listingId,
      listingTitle: 'CNC Spindle Kit',
      senderId: sellerId,
      text: 'Idempotent reply',
      sellerId,
      buyerId,
      receiverId: buyerId,
      participants: [buyerId, sellerId]
    };

    // Concurrent race simulation
    const [r1, r2] = await Promise.all([
      processMarketMessageNotification({
        messageId: 'msg_race_001',
        messageData: payload,
        firestore: db,
        now: () => 1700000005000,
        logger: silentLogger
      }),
      processMarketMessageNotification({
        messageId: 'msg_race_001',
        messageData: payload,
        firestore: db,
        now: () => 1700000005000,
        logger: silentLogger
      })
    ]);

    const createdCount = [r1, r2].filter((r) => r.created).length;
    assert.equal(createdCount, 1);

    // Sequential retry
    const r3 = await processMarketMessageNotification({
      messageId: 'msg_race_001',
      messageData: payload,
      firestore: db,
      now: () => 1700000006000,
      logger: silentLogger
    });
    assert.equal(r3.created, false);
    assert.equal(r3.reason, 'already_exists');

    assert.equal(db.getUserNotifications(buyerId).length, 1);
    assert.equal(db.countAllNotifications(), 1);
  });

  it('8. Conversation isolation: separate buyers on the same listing stay strictly isolated', async () => {
    const db = makeValidListingDb();

    // Seller replies to Buyer A
    await processMarketMessageNotification({
      messageId: 'msg_iso_a',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: sellerId,
        text: 'Reply for Alice',
        sellerId,
        buyerId,
        receiverId: buyerId,
        participants: [buyerId, sellerId]
      },
      firestore: db,
      logger: silentLogger
    });

    // Buyer B messages Seller
    await processMarketMessageNotification({
      messageId: 'msg_iso_b',
      messageData: {
        conversationId: `${listingId}_${otherBuyerId}`,
        listingId,
        listingTitle: 'CNC Spindle Kit',
        senderId: otherBuyerId,
        text: 'Question from Carol',
        sellerId,
        buyerId: otherBuyerId,
        receiverId: sellerId,
        participants: [otherBuyerId, sellerId]
      },
      firestore: db,
      logger: silentLogger
    });

    assert.equal(db.getUserNotifications(buyerId).length, 1);
    assert.equal(db.getUserNotifications(buyerId)[0].data.conversationId, `${listingId}_${buyerId}`);
    assert.equal(db.getUserNotifications(otherBuyerId).length, 0);
    assert.equal(db.getUserNotifications(sellerId).length, 1);
    assert.equal(db.getUserNotifications(sellerId)[0].data.conversationId, `${listingId}_${otherBuyerId}`);
  });

  it('9. Firestore Rules simulator: enforces auth, distinct participants, listing ownership, and denies forgery/self-chat', () => {
    const listingsDb = new Map<string, RuleListing>([
      [listingId, { id: listingId, sellerId }]
    ]);

    const validBuyerMsg = {
      conversationId: `${listingId}_${buyerId}`,
      listingId,
      listingTitle: 'CNC Spindle Kit',
      senderId: buyerId,
      senderName: 'Alice',
      senderAvatar: '',
      text: 'Hi Bob!',
      sellerId,
      buyerId,
      receiverId: sellerId,
      participants: [buyerId, sellerId]
    };

    const validSellerReply = {
      conversationId: `${listingId}_${buyerId}`,
      listingId,
      listingTitle: 'CNC Spindle Kit',
      senderId: sellerId,
      senderName: 'Bob Studio',
      senderAvatar: '',
      text: 'Hi Alice!',
      sellerId,
      buyerId,
      receiverId: buyerId,
      participants: [buyerId, sellerId],
      orderId: 'ord_123'
    };

    // Allowed legitimate buyer & seller writes
    assert.equal(evaluateMarketMessageCreateRule('msg_ok_1', validBuyerMsg, { uid: buyerId }, listingsDb).allowed, true);
    assert.equal(evaluateMarketMessageCreateRule('msg_ok_2', validSellerReply, { uid: sellerId }, listingsDb).allowed, true);

    // Denied: unauthenticated
    assert.equal(evaluateMarketMessageCreateRule('msg_noauth', validBuyerMsg, null, listingsDb).reason, 'UNAUTHENTICATED');

    // Denied: self-chat
    const selfChatMsg = {
      ...validBuyerMsg,
      senderId: sellerId,
      buyerId: sellerId,
      receiverId: sellerId,
      conversationId: `${listingId}_${sellerId}`,
      participants: [sellerId, sellerId]
    };
    assert.equal(evaluateMarketMessageCreateRule('msg_self', selfChatMsg, { uid: sellerId }, listingsDb).reason, 'SELF_CHAT_FORBIDDEN');

    // Denied: forged sellerId on existing listing
    const forgedSellerMsg = {
      ...validBuyerMsg,
      sellerId: attackerId,
      receiverId: attackerId,
      participants: [buyerId, attackerId]
    };
    assert.equal(evaluateMarketMessageCreateRule('msg_forge_seller', forgedSellerMsg, { uid: buyerId }, listingsDb).reason, 'FORGED_SELLER_ID');

    // Denied: outsider impersonation / injection
    const outsiderMsg = {
      ...validBuyerMsg,
      senderId: attackerId
    };
    assert.equal(evaluateMarketMessageCreateRule('msg_outsider', outsiderMsg, { uid: attackerId }, listingsDb).reason, 'AUTH_NOT_IN_PARTICIPANTS');

    // Denied: senderId spoofing another user
    assert.equal(evaluateMarketMessageCreateRule('msg_spoof', validBuyerMsg, { uid: sellerId }, listingsDb).reason, 'SENDER_ID_MISMATCH');

    // Denied: missing listing without conversation/order
    const noListingMsg = {
      ...validBuyerMsg,
      listingId: 'missing_999',
      conversationId: `missing_999_${buyerId}`
    };
    assert.equal(evaluateMarketMessageCreateRule('msg_nolist', noListingMsg, { uid: buyerId }, listingsDb).reason, 'LISTING_NOT_FOUND');

    // MH-03: Forged sellerId on existing listing MUST stay blocked even if stale conv/order exist
    const staleConvDb = new Map<string, RuleConversation>([
      [`${listingId}_${buyerId}`, { listingId, buyerId, sellerId: attackerId, participants: [buyerId, attackerId] }]
    ]);
    const staleOrderDb = new Map<string, RuleOrder>([
      ['ord_stale', { listingId, buyerId, sellerId: attackerId }]
    ]);
    assert.equal(
      evaluateMarketMessageCreateRule(
        'msg_forge_with_stale',
        { ...forgedSellerMsg, orderId: 'ord_stale' },
        { uid: buyerId },
        listingsDb,
        staleConvDb,
        staleOrderDb
      ).reason,
      'FORGED_SELLER_ID'
    );

    // MH-03: Deleted listing + trusted existing conversation -> ALLOWED
    const deletedListingId = 'deleted_listing_555';
    const deletedConvId = `${deletedListingId}_${buyerId}`;
    const convDb = new Map<string, RuleConversation>([
      [deletedConvId, { listingId: deletedListingId, buyerId, sellerId, participants: [buyerId, sellerId] }]
    ]);
    assert.equal(
      evaluateMarketMessageCreateRule(
        'msg_del_conv_ok',
        {
          ...validBuyerMsg,
          listingId: deletedListingId,
          conversationId: deletedConvId
        },
        { uid: buyerId },
        listingsDb,
        convDb
      ).allowed,
      true
    );

    // MH-03: Deleted listing + matching order (no existing conversation) -> ALLOWED
    const orderDb = new Map<string, RuleOrder>([
      ['ord_del_1', { listingId: deletedListingId, buyerId, sellerId }]
    ]);
    assert.equal(
      evaluateMarketMessageCreateRule(
        'msg_del_order_ok',
        {
          ...validBuyerMsg,
          listingId: deletedListingId,
          conversationId: deletedConvId,
          orderId: 'ord_del_1'
        },
        { uid: buyerId },
        listingsDb,
        new Map(),
        orderDb
      ).allowed,
      true
    );

    // MH-03: Deleted listing + conversation participant mismatch -> DENIED
    const badConvDb = new Map<string, RuleConversation>([
      [deletedConvId, { listingId: deletedListingId, buyerId, sellerId: otherBuyerId, participants: [buyerId, otherBuyerId] }]
    ]);
    assert.equal(
      evaluateMarketMessageCreateRule(
        'msg_del_conv_bad',
        {
          ...validBuyerMsg,
          listingId: deletedListingId,
          conversationId: deletedConvId
        },
        { uid: buyerId },
        listingsDb,
        badConvDb
      ).reason,
      'CONVERSATION_PARTICIPANT_MISMATCH'
    );

    // MH-03: Deleted listing + order participant/listing mismatch -> DENIED
    const badOrderDb = new Map<string, RuleOrder>([
      ['ord_del_bad', { listingId: 'other_listing', buyerId, sellerId }]
    ]);
    assert.equal(
      evaluateMarketMessageCreateRule(
        'msg_del_order_bad',
        {
          ...validBuyerMsg,
          listingId: deletedListingId,
          conversationId: deletedConvId,
          orderId: 'ord_del_bad'
        },
        { uid: buyerId },
        listingsDb,
        new Map(),
        badOrderDb
      ).reason,
      'ORDER_MISMATCH'
    );
  });

  it('10. MH-03 Dual-Branch Backend: deleted listing allows existing conversation & matching order, updates unread + preview + notification', async () => {
    const deletedListingId = 'deleted_cnc_200';
    const convId = `${deletedListingId}_${buyerId}`;

    // Scenario 3 & 8: deleted listing + trusted existing conversation -> updates conv preview, unread count & notification
    const dbConv = new FakeFirestore();
    dbConv.seedConversation(convId, {
      conversationId: convId,
      listingId: deletedListingId,
      listingTitle: 'Archived CNC Kit',
      orderId: null,
      buyerId,
      sellerId,
      buyerName: 'Alice',
      sellerName: 'Bob Studio',
      participants: [buyerId, sellerId],
      lastMessageId: 'msg_old_1',
      lastMessageText: 'Initial question',
      lastMessageAt: 1700000000000,
      lastSenderId: buyerId,
      buyerUnreadCount: 0,
      sellerUnreadCount: 0,
      buyerLastReadAt: null,
      sellerLastReadAt: null,
      buyerLastReadMessageId: null,
      sellerLastReadMessageId: null,
      updatedAt: 1700000000000
    });

    const convResult = await processMarketMessageCreated({
      messageId: 'msg_after_delete_1',
      messageData: {
        conversationId: convId,
        listingId: deletedListingId,
        senderId: sellerId,
        text: 'Still shipping tomorrow!',
        sellerId,
        buyerId,
        receiverId: buyerId,
        participants: [buyerId, sellerId],
        createdAt: 1700000010000
      },
      firestore: dbConv,
      now: () => 1700000010000,
      logger: silentLogger
    });

    assert.equal(convResult.conversation.updated, true);
    assert.equal(convResult.conversation.markedUnread, true);
    assert.equal(convResult.notification.created, true);
    assert.equal(convResult.notification.recipientId, buyerId);

    const updatedConv = dbConv.getConversation(convId)!;
    assert.equal(updatedConv.lastMessageId, 'msg_after_delete_1');
    assert.equal(updatedConv.lastMessageText, 'Still shipping tomorrow!');
    assert.equal(updatedConv.buyerUnreadCount, 1);
    assert.equal(updatedConv.sellerUnreadCount, 0);
    assert.deepEqual(dbConv.getUnreadMessages(convId, buyerId), ['msg_after_delete_1']);
    assert.equal(dbConv.getUserNotifications(buyerId).length, 1);
    assert.equal(dbConv.getUserNotifications(buyerId)[0].data.title, 'New Message: Archived CNC Kit');

    // Scenario 4: deleted listing + matching order (no conversation doc yet) -> creates conv summary, unread & notification
    const dbOrder = new FakeFirestore();
    dbOrder.seedOrder('ord_after_del_9', {
      listingId: deletedListingId,
      buyerId,
      sellerId,
      itemTitle: 'Purchased CNC Kit',
      amount: 100,
      currency: 'USD',
      status: 'processing'
    });

    const orderResult = await processMarketMessageCreated({
      messageId: 'msg_order_after_delete_1',
      messageData: {
        conversationId: convId,
        listingId: deletedListingId,
        orderId: 'ord_after_del_9',
        senderId: buyerId,
        text: 'Any tracking update?',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId],
        createdAt: 1700000020000
      },
      firestore: dbOrder,
      now: () => 1700000020000,
      logger: silentLogger
    });

    assert.equal(orderResult.conversation.updated, true);
    assert.equal(orderResult.conversation.markedUnread, true);
    assert.equal(orderResult.notification.created, true);
    assert.equal(orderResult.notification.recipientId, sellerId);
    assert.equal(dbOrder.getConversation(convId)?.sellerUnreadCount, 1);
    assert.equal(dbOrder.getConversation(convId)?.listingTitle, 'Purchased CNC Kit');
    assert.equal(dbOrder.getUserNotifications(sellerId).length, 1);
    assert.equal(dbOrder.getUserNotifications(sellerId)[0].data.orderId, 'ord_after_del_9');
  });

  it('11. MH-03 Dual-Branch Backend: blocks mismatched conversation, mismatched order, forged seller with stale conv, and logs warnings', async () => {
    const warnings: string[] = [];
    const capturingLogger = {
      log: () => {},
      warn: (msg: string) => { warnings.push(msg); },
      error: () => {}
    };

    const deletedListingId = 'deleted_cnc_300';
    const convId = `${deletedListingId}_${buyerId}`;

    // Scenario 6: conversation participant mismatch
    const dbBadConv = new FakeFirestore();
    dbBadConv.seedConversation(convId, {
      conversationId: convId,
      listingId: deletedListingId,
      buyerId,
      sellerId: otherBuyerId,
      participants: [buyerId, otherBuyerId],
      buyerUnreadCount: 0,
      sellerUnreadCount: 0,
      lastMessageText: 'Original preview'
    });
    const badConvRes = await processMarketMessageCreated({
      messageId: 'msg_bad_conv',
      messageData: {
        conversationId: convId,
        listingId: deletedListingId,
        senderId: buyerId,
        text: 'Spoofed seller',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId],
        createdAt: 1700000030000
      },
      firestore: dbBadConv,
      logger: capturingLogger
    });
    assert.equal(badConvRes.conversation.updated, false);
    assert.equal(badConvRes.conversation.reason, 'conversation_participant_mismatch');
    assert.equal(badConvRes.notification.created, false);
    assert.equal(badConvRes.notification.reason, 'conversation_participant_mismatch');
    assert.equal(dbBadConv.getConversation(convId)?.lastMessageText, 'Original preview');
    assert.equal(dbBadConv.getUnreadMessages(convId, sellerId).length, 0);
    assert.equal(dbBadConv.countAllNotifications(), 0);
    assert.ok(warnings.some((w) => w.includes('Conversation participant mismatch')));

    // Scenario 7: order participant/listing mismatch
    const dbBadOrder = new FakeFirestore();
    dbBadOrder.seedOrder('ord_mismatch', {
      listingId: 'different_listing',
      buyerId,
      sellerId
    });
    const badOrderRes = await processMarketMessageCreated({
      messageId: 'msg_bad_order',
      messageData: {
        conversationId: convId,
        listingId: deletedListingId,
        orderId: 'ord_mismatch',
        senderId: buyerId,
        text: 'Using wrong order',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId],
        createdAt: 1700000040000
      },
      firestore: dbBadOrder,
      logger: capturingLogger
    });
    assert.equal(badOrderRes.conversation.updated, false);
    assert.equal(badOrderRes.conversation.reason, 'order_mismatch');
    assert.equal(badOrderRes.notification.created, false);
    assert.equal(badOrderRes.notification.reason, 'order_mismatch');
    assert.equal(dbBadOrder.getConversation(convId), undefined);
    assert.equal(dbBadOrder.countAllNotifications(), 0);
    assert.ok(warnings.some((w) => w.includes('Order participant/listing mismatch')));

    // Scenario 2: Active listing exists + forged sellerId -> BLOCKED even with matching stale conv/order
    const dbActiveForged = makeValidListingDb();
    dbActiveForged.seedConversation(`${listingId}_${buyerId}`, {
      conversationId: `${listingId}_${buyerId}`,
      listingId,
      buyerId,
      sellerId: attackerId,
      participants: [buyerId, attackerId]
    });
    dbActiveForged.seedOrder('ord_stale_forged', {
      listingId,
      buyerId,
      sellerId: attackerId
    });
    const forgedActiveRes = await processMarketMessageCreated({
      messageId: 'msg_forged_active',
      messageData: {
        conversationId: `${listingId}_${buyerId}`,
        listingId,
        orderId: 'ord_stale_forged',
        senderId: buyerId,
        text: 'Trying to bypass active listing check',
        sellerId: attackerId,
        buyerId,
        receiverId: attackerId,
        participants: [buyerId, attackerId],
        createdAt: 1700000050000
      },
      firestore: dbActiveForged,
      logger: capturingLogger
    });
    assert.equal(forgedActiveRes.conversation.updated, false);
    assert.equal(forgedActiveRes.conversation.reason, 'seller_mismatch');
    assert.equal(forgedActiveRes.notification.created, false);
    assert.equal(forgedActiveRes.notification.reason, 'seller_mismatch');
    assert.equal(dbActiveForged.countAllNotifications(), 0);
    assert.ok(warnings.some((w) => w.includes('Forged or mismatched sellerId')));

    // Scenario 5: Neither active listing, conversation, nor order exists -> BLOCKED with diagnostic log
    const dbEmpty = new FakeFirestore();
    const missingRes = await processMarketMessageConversationUpdate({
      messageId: 'msg_ghost',
      messageData: {
        conversationId: `ghost_${buyerId}`,
        listingId: 'ghost',
        senderId: buyerId,
        text: 'Ghost message',
        sellerId,
        buyerId,
        receiverId: sellerId,
        participants: [buyerId, sellerId],
        createdAt: 1700000060000
      },
      firestore: dbEmpty,
      logger: capturingLogger
    });
    assert.equal(missingRes.updated, false);
    assert.equal(missingRes.reason, 'listing_not_found');
    assert.ok(warnings.some((w) => w.includes('Unverified message source')));
  });
});
