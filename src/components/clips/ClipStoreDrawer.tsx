import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Tag, 
  X, 
  Check, 
  ShoppingBag, 
  Sparkles, 
  ShieldCheck,
  Send,
  CheckCircle2, 
  Minus,
  Plus
} from 'lucide-react';
import { Clip, MarketplaceItem, Order } from '../../types';
import { cn } from '../../lib/utils';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ClipStoreDrawerProps {
  // Tagging State
  taggingClip: Clip | null;
  taggingProductId: string;
  isSavingTag: boolean;
  sellerListings: MarketplaceItem[];
  allListings: MarketplaceItem[];
  listings: MarketplaceItem[];
  isLoadingListings?: boolean;
  getClipVideoUrl: (clip: Clip) => string;
  onCloseTagging: () => void;
  onSelectTagProductId: (id: string) => void;
  onSaveTagProduct: () => void;

  // Checkout State
  checkoutClip: Clip | null;
  checkoutQuantity: number;
  maxOrderQuantity?: number;
  availableStock?: number;
  checkoutDeliveryNotes: string;
  checkoutShippingDetails: {
    recipientName: string;
    phone: string;
    city: string;
    address: string;
    notes: string;
  };
  checkoutPaymentMethod: 'proton_pay' | 'card' | 'crypto';
  isCheckingOut: boolean;
  checkoutSuccessOrder: Order | null;
  language: 'en' | 'ka';
  onCloseCheckout: () => void;
  onChangeQuantity: (updater: (prev: number) => number) => void;
  onChangeDeliveryNotes: (notes: string) => void;
  onChangeCheckoutShippingDetails: (details: { recipientName: string; phone: string; city: string; address: string; notes: string }) => void;
  onChangePaymentMethod: (method: 'proton_pay' | 'card' | 'crypto') => void;
  onSubmitCheckout: () => void;
  onContinueWatchingAfterCheckout: () => void;
}

export function ClipStoreDrawer({
  taggingClip,
  taggingProductId,
  isSavingTag,
  sellerListings,
  allListings,
  listings,
  isLoadingListings = false,
  getClipVideoUrl,
  onCloseTagging,
  onSelectTagProductId,
  onSaveTagProduct,
  checkoutClip,
  checkoutQuantity,
  maxOrderQuantity = 10,
  availableStock,
  checkoutDeliveryNotes,
  checkoutShippingDetails,
  isCheckingOut,
  checkoutSuccessOrder,
  language,
  onCloseCheckout,
  onChangeQuantity,
  onChangeDeliveryNotes,
  onChangeCheckoutShippingDetails,
  onSubmitCheckout,
  onContinueWatchingAfterCheckout,
}: ClipStoreDrawerProps) {
  const effectiveMaxQty = Math.max(0, Math.min(10, maxOrderQuantity));
  const isOutOfStock = availableStock !== undefined && availableStock <= 0;
  const taggingModalRef = useFocusTrap<HTMLDivElement>({
    isOpen: !!taggingClip,
    onClose: onCloseTagging,
  });

  const checkoutModalRef = useFocusTrap<HTMLDivElement>({
    isOpen: !!checkoutClip,
    onClose: onCloseCheckout,
  });

  const [failedImgUrls, setFailedImgUrls] = useState<Record<string, boolean>>({});
  const markImgFailed = (url?: string) => {
    if (!url) return;
    setFailedImgUrls(prev => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  return (
    <>
      {/* MERCHANT PRODUCT TAGGING MODAL */}
      <AnimatePresence>
        {taggingClip && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={language === 'ka' ? 'პროდუქტის მიბმა' : 'Tag Product'}>
            <motion.div
              ref={taggingModalRef}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg bg-zinc-950 border border-white/[0.12] rounded-3xl shadow-2xl p-5 overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.1]">
                <div className="flex items-center gap-2">
                  <Tag className="text-proton-accent" size={18} />
                  <h3 className="font-bold text-white text-sm">
                    {language === 'ka' ? 'პროდუქტის მიბმა კლიპზე' : 'Tag Product to Video Clip'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onCloseTagging}
                  aria-label={language === 'ka' ? 'დახურვა' : 'Close'}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/[0.08] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Clip preview banner */}
              <div className="my-3 p-3 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center gap-3">
                <div className="w-12 h-16 rounded-lg bg-black border border-white/[0.1] overflow-hidden flex-shrink-0 relative flex items-center justify-center">
                  {taggingClip.thumbnailUrl && !failedImgUrls[taggingClip.thumbnailUrl] ? (
                    <img
                      referrerPolicy="no-referrer"
                      src={taggingClip.thumbnailUrl}
                      onError={() => markImgFailed(taggingClip.thumbnailUrl)}
                      className="w-full h-full object-cover"
                      alt=""
                    />
                  ) : (
                    <video src={getClipVideoUrl(taggingClip)} muted playsInline className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white line-clamp-1">
                    {taggingClip.caption || 'Clip'}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    @{taggingClip.creatorName}
                  </p>
                </div>
              </div>

              {/* Products list selection */}
              <div className="flex-1 overflow-y-auto space-y-3 my-2 pr-1 custom-scrollbar">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {language === 'ka' ? 'აირჩიეთ პროდუქტი (თქვენი მარკეტიდან)' : 'Select Active Product'}
                </label>

                <button
                  type="button"
                  onClick={() => onSelectTagProductId('')}
                  className={cn(
                    "w-full min-h-[44px] p-3 rounded-xl border text-left text-xs font-semibold transition-colors flex items-center justify-between cursor-pointer",
                    taggingProductId === ''
                      ? "bg-proton-accent/15 border-proton-accent/50 text-white"
                      : "bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:bg-white/[0.08]"
                  )}
                >
                  <span>{language === 'ka' ? 'პროდუქტის ტეგის მოხსნა (არაფერი)' : 'No Product Tag (Remove Tag)'}</span>
                  {taggingProductId === '' && <Check size={14} className="text-proton-accent" />}
                </button>

                {/* Seller listings section */}
                {sellerListings.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[10px] font-semibold text-proton-accent uppercase tracking-wider block">
                      {language === 'ka' ? 'თქვენი პროდუქტები' : 'Your Merchant Listings'}
                    </span>
                    <div className="grid grid-cols-1 gap-2">
                      {sellerListings.map((item) => {
                        const isSelected = taggingProductId === item.id;
                        const imgSrc = item.images?.[0] || item.image;
                        return (
                          <div
                            key={item.id}
                            onClick={() => onSelectTagProductId(item.id)}
                            className={cn(
                              "p-3 rounded-xl border transition-colors flex items-center gap-3 cursor-pointer",
                              isSelected
                                ? "bg-proton-accent/15 border-proton-accent ring-1 ring-proton-accent/40"
                                : "bg-white/[0.03] border-white/[0.08] hover:border-white/[0.2]"
                            )}
                          >
                            <div className="w-10 h-10 rounded-lg bg-zinc-900 border border-white/[0.1] overflow-hidden flex-shrink-0 flex items-center justify-center">
                              {imgSrc && !failedImgUrls[imgSrc] ? (
                                <img
                                  referrerPolicy="no-referrer"
                                  src={imgSrc}
                                  onError={() => markImgFailed(imgSrc)}
                                  className="w-full h-full object-cover"
                                  alt=""
                                />
                              ) : (
                                <ShoppingBag className="text-proton-accent" size={16} />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="text-xs font-semibold text-white truncate">{item.title}</h4>
                              <div className="flex items-center gap-2 text-[10px] text-emerald-400 font-mono font-semibold">
                                <span>${item.price}</span>
                                <span className="text-zinc-400 font-sans">• {item.category || 'Product'}</span>
                              </div>
                            </div>
                            {isSelected && (
                              <div className="p-1 rounded-full bg-proton-accent text-proton-on-accent">
                                <Check size={12} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* All Marketplace Listings fallback */}
                <div className="space-y-2 pt-2">
                  <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block">
                    {language === 'ka' ? 'მარკეტფლეისის ყველა პროდუქტი' : 'All Marketplace Products'}
                  </span>
                  
                  {isLoadingListings ? (
                    <div className="space-y-2 py-1">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-white/10 shrink-0" />
                          <div className="flex-1 space-y-1.5">
                            <div className="h-3 bg-white/10 rounded-md w-3/4" />
                            <div className="h-2.5 bg-white/10 rounded-md w-1/4" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (allListings.length > 0 ? allListings : listings).length === 0 ? (
                    <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.06] text-center text-zinc-400 text-xs font-medium">
                      {language === 'ka' ? 'პროდუქტები ვერ მოიძებნა' : 'No marketplace products available'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 max-h-[160px] overflow-y-auto custom-scrollbar">
                      {(allListings.length > 0 ? allListings : listings).map((item) => {
                        const isSelected = taggingProductId === item.id;
                        const imgSrc = item.images?.[0] || item.image;
                        return (
                          <div
                            key={item.id}
                            onClick={() => onSelectTagProductId(item.id)}
                            className={cn(
                              "p-2.5 rounded-xl border transition-colors flex items-center gap-3 cursor-pointer",
                              isSelected
                                ? "bg-proton-accent/15 border-proton-accent"
                                : "bg-white/[0.04] border-white/[0.08] hover:bg-white/[0.08]"
                            )}
                          >
                            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-white/[0.1] overflow-hidden flex-shrink-0 flex items-center justify-center">
                              {imgSrc && !failedImgUrls[imgSrc] ? (
                                <img
                                  referrerPolicy="no-referrer"
                                  src={imgSrc}
                                  onError={() => markImgFailed(imgSrc)}
                                  className="w-full h-full object-cover"
                                  alt=""
                                />
                              ) : (
                                <ShoppingBag className="text-proton-accent" size={14} />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="text-xs font-semibold text-white truncate">{item.title}</h4>
                              <span className="text-[10px] text-emerald-400 font-mono font-semibold">${item.price}</span>
                            </div>
                            {isSelected && <Check size={12} className="text-proton-accent" />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal actions */}
              <div className="pt-3 border-t border-white/[0.1] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseTagging}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  {language === 'ka' ? 'გაუქმება' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isSavingTag}
                  onClick={onSaveTagProduct}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-proton-accent hover:bg-proton-accent-hover text-xs font-semibold text-proton-on-accent transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSavingTag ? (
                    <span>{language === 'ka' ? 'ინახება...' : 'Saving...'}</span>
                  ) : (
                    <>
                      <Tag size={13} />
                      <span>{language === 'ka' ? 'ტეგის შენახვა' : 'Save Product Tag'}</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* SHOPPABLE INSTANT CHECKOUT MODAL OVER VIDEO */}
      <AnimatePresence>
        {checkoutClip && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={language === 'ka' ? 'შეკვეთის გაფორმება' : 'Instant Checkout'}>
            <motion.div
              ref={checkoutModalRef}
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-md bg-zinc-950 border border-white/[0.12] rounded-3xl shadow-2xl p-6 relative overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Modal Close Button */}
              <button
                type="button"
                onClick={onCloseCheckout}
                aria-label={language === 'ka' ? 'დახურვა' : 'Close'}
                className="absolute top-3.5 right-3.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-zinc-200 hover:text-white transition-colors z-10 cursor-pointer"
              >
                <X size={18} />
              </button>

              {checkoutSuccessOrder ? (
                /* SUCCESS STATE VIEW */
                <div className="py-8 text-center space-y-4 my-auto">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 size={34} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-white">
                      {language === 'ka' ? 'მოთხოვნა გაგზავნილია!' : 'Order Request Submitted!'}
                    </h3>
                    <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
                      {language === 'ka' 
                        ? 'შეკვეთის მოთხოვნა წარმატებით გაეგზავნა გამყიდველს. გადახდისა და მიწოდების დეტალებზე დაუკავშირდით პირდაპირ ჩატში.' 
                        : 'Order request was sent to the seller. Please coordinate payment and delivery terms directly in chat.'}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-left space-y-2 font-mono text-xs text-zinc-300">
                    <div className="flex justify-between">
                      <span className="text-zinc-400">{language === 'ka' ? 'შეკვეთის ID:' : 'Order ID:'}</span>
                      <span className="text-proton-accent font-semibold">{checkoutSuccessOrder.id}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">{language === 'ka' ? 'პროდუქტი:' : 'Item:'}</span>
                      <span className="text-white truncate max-w-[180px]">{checkoutSuccessOrder.itemTitle}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">{language === 'ka' ? 'თანხა:' : 'Total Amount:'}</span>
                      <span className="text-emerald-400 font-semibold">${checkoutSuccessOrder.amount} USD</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">{language === 'ka' ? 'სტატუსი:' : 'Status:'}</span>
                      <span className="text-amber-400 font-semibold uppercase">{checkoutSuccessOrder.status || 'pending'}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onContinueWatchingAfterCheckout}
                    className="w-full min-h-[44px] py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors cursor-pointer"
                  >
                    {language === 'ka' ? 'ვიდეოების ყურების გაგრძელება' : 'Continue Watching Clips'}
                  </button>
                </div>
              ) : (
                /* CHECKOUT FORM VIEW */
                <div className="space-y-4 overflow-y-auto custom-scrollbar pr-1 my-1">
                  <div className="flex items-center gap-2 pr-10">
                    <span className="px-2.5 py-1 rounded-full bg-proton-accent/15 border border-proton-accent/35 text-[10px] font-semibold text-proton-accent uppercase tracking-wider flex items-center gap-1">
                      <Sparkles size={11} />
                      {language === 'ka' ? 'შეკვეთის მოთხოვნა' : 'Shoppable Clip Order'}
                    </span>
                  </div>

                  {/* Tagged Product Header Card */}
                  {checkoutClip.productInfo ? (
                    <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center gap-3">
                      <div className="w-14 h-14 rounded-xl bg-zinc-900 border border-white/[0.1] overflow-hidden flex-shrink-0 flex items-center justify-center">
                        {checkoutClip.productInfo.image && !failedImgUrls[checkoutClip.productInfo.image] ? (
                          <img
                            referrerPolicy="no-referrer"
                            src={checkoutClip.productInfo.image}
                            onError={() => markImgFailed(checkoutClip.productInfo?.image)}
                            className="w-full h-full object-cover"
                            alt=""
                          />
                        ) : (
                          <ShoppingBag size={22} className="text-proton-accent" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <h4 className="text-xs font-bold text-white truncate">
                          {checkoutClip.productInfo.title}
                        </h4>
                        <p className="text-[11px] text-zinc-400">
                          {language === 'ka' ? 'გამყიდველი:' : 'Seller:'} @{checkoutClip.creatorName}
                        </p>
                        <p className="text-sm font-mono font-bold text-emerald-400">
                          ${checkoutClip.productInfo.price} USD
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-center space-y-2">
                      <ShoppingBag size={28} className="mx-auto text-zinc-500" />
                      <p className="text-xs font-semibold text-zinc-300">
                        {language === 'ka' ? 'პროდუქტი აღარ არის ხელმისაწვდომი' : 'Product is no longer available'}
                      </p>
                    </div>
                  )}

                  {/* Quantity Selector */}
                  <div className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                    <div className="space-y-0.5">
                      <span className="text-xs font-semibold text-zinc-200 block">
                        {language === 'ka' ? 'რაოდენობა:' : 'Quantity:'}
                      </span>
                      <span className={cn("text-[10px] font-mono block", isOutOfStock ? "text-rose-400 font-semibold" : "text-zinc-400")}>
                        {isOutOfStock
                          ? (language === 'ka' ? 'მარაგი ამოწურულია' : 'Out of stock')
                          : availableStock !== undefined
                            ? (language === 'ka'
                              ? `მარაგშია: ${availableStock} (მაქს. ${effectiveMaxQty})`
                              : `In stock: ${availableStock} (max ${effectiveMaxQty})`)
                            : (language === 'ka' ? 'მაქსიმუმ 10 ერთეული' : 'Max 10 per order')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-zinc-900 p-1 rounded-xl border border-white/[0.1]">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        transition={{ type: "spring", stiffness: 500, damping: 25 }}
                        onClick={() => onChangeQuantity(q => Math.max(1, q - 1))}
                        disabled={checkoutQuantity <= 1 || isCheckingOut || isOutOfStock}
                        aria-label={language === 'ka' ? 'რაოდენობის შემცირება' : 'Decrease quantity'}
                        className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] text-white disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <Minus size={14} />
                      </motion.button>
                      <span className="text-xs font-mono font-bold text-white w-7 text-center select-none">
                        {isOutOfStock ? 0 : checkoutQuantity}
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        transition={{ type: "spring", stiffness: 500, damping: 25 }}
                        onClick={() => onChangeQuantity(q => Math.min(Math.max(1, effectiveMaxQty), q + 1))}
                        disabled={checkoutQuantity >= effectiveMaxQty || isCheckingOut || isOutOfStock}
                        aria-label={language === 'ka' ? 'რაოდენობის გაზრდა' : 'Increase quantity'}
                        className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] text-white disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <Plus size={14} />
                      </motion.button>
                    </div>
                  </div>

                  {/* Recipient & Delivery Details Inputs */}
                  <div className="space-y-2.5">
                    <label className="block text-[11px] font-semibold text-zinc-300">
                      {language === 'ka' ? 'მიმღების მიწოდების დეტალები:' : 'Delivery & Recipient Details:'}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={checkoutShippingDetails.recipientName}
                        onChange={(e) => onChangeCheckoutShippingDetails({ ...checkoutShippingDetails, recipientName: e.target.value })}
                        placeholder={language === 'ka' ? 'მიმღების სახელი' : 'Recipient Name'}
                        className="w-full bg-white/[0.05] border border-white/[0.1] focus:border-proton-accent/60 outline-none rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 transition-colors"
                      />
                      <input
                        type="text"
                        value={checkoutShippingDetails.phone}
                        onChange={(e) => onChangeCheckoutShippingDetails({ ...checkoutShippingDetails, phone: e.target.value })}
                        placeholder={language === 'ka' ? 'ტელეფონის ნომერი' : 'Phone Number'}
                        className="w-full bg-white/[0.05] border border-white/[0.1] focus:border-proton-accent/60 outline-none rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 transition-colors"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={checkoutShippingDetails.city}
                        onChange={(e) => onChangeCheckoutShippingDetails({ ...checkoutShippingDetails, city: e.target.value })}
                        placeholder={language === 'ka' ? 'ქალაქი / რეგიონი' : 'City / Region'}
                        className="w-full bg-white/[0.05] border border-white/[0.1] focus:border-proton-accent/60 outline-none rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 transition-colors"
                      />
                      <input
                        type="text"
                        value={checkoutShippingDetails.address}
                        onChange={(e) => onChangeCheckoutShippingDetails({ ...checkoutShippingDetails, address: e.target.value })}
                        placeholder={language === 'ka' ? 'ზუსტი მისამართი' : 'Delivery Address'}
                        className="w-full bg-white/[0.05] border border-white/[0.1] focus:border-proton-accent/60 outline-none rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 transition-colors"
                      />
                    </div>
                  </div>

                  {/* Delivery / Order notes */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-[11px] font-semibold text-zinc-300">
                        {language === 'ka' ? 'მიწოდების მისამართი ან საკონტაქტო შენიშვნა:' : 'Delivery Address / Contact Notes:'}
                      </label>
                      <span className={cn("text-[10px] font-mono", checkoutDeliveryNotes.length >= 280 ? "text-amber-400 font-bold" : "text-zinc-400")}>
                        {checkoutDeliveryNotes.length}/300
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={checkoutDeliveryNotes}
                      onChange={(e) => onChangeDeliveryNotes(e.target.value)}
                      placeholder={language === 'ka' ? 'მაგ: თბილისი, რუსთაველის #12, ტელ: 599 00 00 00' : 'e.g. Tbilisi, Rustaveli Ave #12, Tel: 599 00 00 00'}
                      className="w-full bg-white/[0.05] border border-white/[0.1] focus:border-proton-accent/60 outline-none rounded-xl p-3 text-xs text-white placeholder:text-zinc-500 transition-colors resize-none font-sans"
                    />
                  </div>

                  {/* Direct Agreement Notice */}
                  <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-1">
                    <p className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
                      <ShieldCheck size={12} className="text-proton-accent" />
                      {language === 'ka' ? 'პირდაპირი ანგარიშსწორება' : 'Direct Merchant Settlement'}
                    </p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      {language === 'ka'
                        ? 'Proton აკავშირებს მხარეებს. გადახდისა და მიწოდების პირობებზე მყიდველი და გამყიდველი პირდაპირ თანხმდებიან.'
                        : 'Proton connects buyers and sellers. Payment terms and fulfillment are arranged directly between parties.'}
                    </p>
                  </div>

                  {/* Order Pricing Summary */}
                  {checkoutClip.productInfo && (
                    <div className="p-3.5 rounded-2xl bg-zinc-900/80 border border-white/[0.08] space-y-1.5 text-xs font-mono">
                      <div className="flex justify-between text-zinc-400">
                        <span>{language === 'ka' ? 'რაოდენობა:' : 'Quantity:'}</span>
                        <span>{checkoutQuantity}x</span>
                      </div>
                      <div className="flex justify-between text-zinc-400">
                        <span>{language === 'ka' ? 'ერთეულის ფასი:' : 'Unit Price:'}</span>
                        <span>${checkoutClip.productInfo.price.toFixed(2)} USD</span>
                      </div>
                      <div className="h-[1px] bg-white/[0.1] my-1" />
                      <div className="flex justify-between text-white font-bold text-sm">
                        <span>{language === 'ka' ? 'სავარაუდო თანხა:' : 'Estimated Total:'}</span>
                        <span className="text-emerald-400">
                          ${(checkoutClip.productInfo.price * checkoutQuantity).toFixed(2)} USD
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Checkout Submit Button */}
                  <button
                    type="button"
                    disabled={isCheckingOut || isOutOfStock}
                    onClick={onSubmitCheckout}
                    className="w-full min-h-[44px] py-3.5 rounded-2xl bg-proton-accent hover:bg-proton-accent-hover text-proton-on-accent font-semibold text-xs tracking-wide transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {isCheckingOut ? (
                      <>
                        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        <span>{language === 'ka' ? 'იგზავნება...' : 'Sending Request...'}</span>
                      </>
                    ) : (
                      <>
                        <Send size={14} />
                        <span>{language === 'ka' ? 'შეკვეთის მოთხოვნის გაგზავნა' : 'Send Order Request'}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
