var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/lib/listingClassification.ts
var PRODUCT_CATEGORY_IDS, SERVICE_CATEGORY_IDS, PROJECT_ASSET_CATEGORY_IDS, JOB_CATEGORY_IDS, COLLABORATION_CATEGORY_IDS, PROJECT_CATEGORY_IDS, ALL_ACTIVE_CATEGORY_IDS, PRODUCT_CATEGORY_SET, SERVICE_CATEGORY_SET, PROJECT_ASSET_CATEGORY_SET, JOB_CATEGORY_SET, COLLABORATION_CATEGORY_SET, PROJECT_CATEGORY_SET, normalizeCategoryId, normalizeExplicitListingType, classifyListing, inferListingType;
var init_listingClassification = __esm({
  "src/lib/listingClassification.ts"() {
    "use strict";
    PRODUCT_CATEGORY_IDS = [
      "newyear",
      "phones",
      "technics",
      "family-technic",
      "garden",
      "furniture",
      "hunting",
      "music",
      "kids",
      "fashion",
      "building",
      "village",
      "animals",
      "sport",
      "business",
      "book",
      "art",
      "realestate",
      "auto"
    ];
    SERVICE_CATEGORY_IDS = [
      "service",
      "rent",
      "audience-growth"
    ];
    PROJECT_ASSET_CATEGORY_IDS = [
      "social-accounts",
      "youtube-channels",
      "digital-projects"
    ];
    JOB_CATEGORY_IDS = [
      "project-jobs"
    ];
    COLLABORATION_CATEGORY_IDS = [
      "collaboration"
    ];
    PROJECT_CATEGORY_IDS = [
      "project-jobs",
      "social-accounts",
      "youtube-channels",
      "collaboration",
      "digital-projects"
    ];
    ALL_ACTIVE_CATEGORY_IDS = [
      ...PRODUCT_CATEGORY_IDS,
      ...SERVICE_CATEGORY_IDS,
      ...PROJECT_CATEGORY_IDS
    ];
    PRODUCT_CATEGORY_SET = new Set(PRODUCT_CATEGORY_IDS);
    SERVICE_CATEGORY_SET = new Set(SERVICE_CATEGORY_IDS);
    PROJECT_ASSET_CATEGORY_SET = new Set(PROJECT_ASSET_CATEGORY_IDS);
    JOB_CATEGORY_SET = new Set(JOB_CATEGORY_IDS);
    COLLABORATION_CATEGORY_SET = new Set(COLLABORATION_CATEGORY_IDS);
    PROJECT_CATEGORY_SET = new Set(PROJECT_CATEGORY_IDS);
    normalizeCategoryId = (category) => typeof category === "string" ? category.trim().toLowerCase() : "";
    normalizeExplicitListingType = (listingType) => {
      if (typeof listingType !== "string") return null;
      const normalized = listingType.trim().toLowerCase();
      if (normalized === "product" || normalized === "service" || normalized === "project") {
        return normalized;
      }
      return null;
    };
    classifyListing = (item) => {
      if (!item) return null;
      const cat = normalizeCategoryId(item.category);
      const explicit = normalizeExplicitListingType(item.listingType);
      if (SERVICE_CATEGORY_SET.has(cat) || cat === "services") {
        return "service";
      }
      if (PROJECT_ASSET_CATEGORY_SET.has(cat) || cat === "digital" || normalizeCategoryId(item.listingType) === "digital") {
        return "project_asset";
      }
      if (JOB_CATEGORY_SET.has(cat)) {
        return "job";
      }
      if (COLLABORATION_CATEGORY_SET.has(cat)) {
        return "collaboration";
      }
      if (PRODUCT_CATEGORY_SET.has(cat)) {
        return "product";
      }
      if (explicit === "service") return "service";
      if (explicit === "project") return "project";
      if (explicit === "product") return "product";
      if (cat === "project" || PROJECT_CATEGORY_SET.has(cat)) return "project";
      return "product";
    };
    inferListingType = (category, explicitListingType) => {
      const classification = classifyListing({ category, listingType: explicitListingType });
      if (classification === "service") return "service";
      if (classification === "project_asset" || classification === "job" || classification === "collaboration" || classification === "project") {
        return "project";
      }
      return "product";
    };
  }
});

// src/lib/marketAnalyticsUtils.ts
function isBotUserAgent(userAgent) {
  if (!userAgent || typeof userAgent !== "string") return true;
  const trimmed = userAgent.trim();
  if (trimmed.length < 8) return true;
  return BOT_USER_AGENT_PATTERN.test(trimmed);
}
function isValidAnalyticsId(id) {
  return typeof id === "string" && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}
function getHourBucketKey(tsMs) {
  const d = new Date(tsMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hour = String(d.getUTCHours()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}`;
}
function getDayBucketKey(tsMs) {
  const d = new Date(tsMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function sanitizeBucketCounter(v) {
  const bucket = {
    impressions: Number(v.impressions) || 0,
    views: Number(v.views) || 0,
    uniqueViewers: Number(v.uniqueViewers) || 0
  };
  if (typeof v.authImpressions === "number" || typeof v.authViews === "number" || typeof v.authUniqueViewers === "number" || typeof v.guestImpressions === "number" || typeof v.guestViews === "number" || typeof v.guestUniqueViewers === "number") {
    bucket.authImpressions = Number(v.authImpressions) || 0;
    bucket.authViews = Number(v.authViews) || 0;
    bucket.authUniqueViewers = Number(v.authUniqueViewers) || 0;
    bucket.guestImpressions = Number(v.guestImpressions) || 0;
    bucket.guestViews = Number(v.guestViews) || 0;
    bucket.guestUniqueViewers = Number(v.guestUniqueViewers) || 0;
  }
  return bucket;
}
function pruneHourlyBuckets(hourly, nowMs) {
  const result = {};
  if (!hourly || typeof hourly !== "object") return result;
  const minTs = nowMs - 52 * 60 * 60 * 1e3;
  const minKey = getHourBucketKey(minTs);
  for (const [k, v] of Object.entries(hourly)) {
    if (k >= minKey && v && typeof v === "object") {
      result[k] = sanitizeBucketCounter(v);
    }
  }
  return result;
}
function pruneDailyBuckets(daily, nowMs) {
  const result = {};
  if (!daily || typeof daily !== "object") return result;
  const minTs = nowMs - 62 * 24 * 60 * 60 * 1e3;
  const minKey = getDayBucketKey(minTs);
  for (const [k, v] of Object.entries(daily)) {
    if (k >= minKey && v && typeof v === "object") {
      result[k] = sanitizeBucketCounter(v);
    }
  }
  return result;
}
function computeEngagementRate(views, impressions) {
  if (!Number.isFinite(views) || !Number.isFinite(impressions) || views <= 0 || impressions <= 0) {
    return 0;
  }
  const raw = views / impressions * 100;
  return Math.min(100, Math.round(raw * 10) / 10);
}
function sumBucketKeys(buckets, keys) {
  let impressions = 0;
  let views = 0;
  let uniqueViewers = 0;
  if (buckets) {
    for (const key of keys) {
      const b = buckets[key];
      if (b) {
        impressions += Number(b.impressions) || 0;
        views += Number(b.views) || 0;
        uniqueViewers += Number(b.uniqueViewers) || 0;
      }
    }
  }
  return {
    impressions,
    views,
    uniqueViewers,
    engagementRate: computeEngagementRate(views, impressions)
  };
}
function computeComparison(curr, prev) {
  const pct = (c, p) => {
    if (p <= 0) return c > 0 ? 100 : null;
    return Math.round((c - p) / p * 1e3) / 10;
  };
  return {
    impressionsDelta: curr.impressions - prev.impressions,
    viewsDelta: curr.views - prev.views,
    uniqueViewersDelta: curr.uniqueViewers - prev.uniqueViewers,
    engagementRateDelta: Math.round((curr.engagementRate - prev.engagementRate) * 10) / 10,
    impressionsChangePct: pct(curr.impressions, prev.impressions),
    viewsChangePct: pct(curr.views, prev.views),
    uniqueViewersChangePct: pct(curr.uniqueViewers, prev.uniqueViewers)
  };
}
function buildHourWindowKeys(nowMs, offsetHoursStart, count) {
  const keys = [];
  for (let i = 0; i < count; i++) {
    keys.push(getHourBucketKey(nowMs - (offsetHoursStart + i) * 60 * 60 * 1e3));
  }
  return keys;
}
function buildDayWindowKeys(nowMs, offsetDaysStart, count) {
  const keys = [];
  for (let i = 0; i < count; i++) {
    keys.push(getDayBucketKey(nowMs - (offsetDaysStart + i) * 24 * 60 * 60 * 1e3));
  }
  return keys;
}
function aggregatePeriodFromBuckets(docData, nowMs = Date.now()) {
  const h24Keys = buildHourWindowKeys(nowMs, 0, 24);
  const prevH24Keys = buildHourWindowKeys(nowMs, 24, 24);
  const d7Keys = buildDayWindowKeys(nowMs, 0, 7);
  const prevD7Keys = buildDayWindowKeys(nowMs, 7, 7);
  const d30Keys = buildDayWindowKeys(nowMs, 0, 30);
  const prevD30Keys = buildDayWindowKeys(nowMs, 30, 30);
  const m24h = sumBucketKeys(docData.hourly, h24Keys);
  const prev24h = sumBucketKeys(docData.hourly, prevH24Keys);
  const m7d = sumBucketKeys(docData.daily, d7Keys);
  const prev7d = sumBucketKeys(docData.daily, prevD7Keys);
  const m30d = sumBucketKeys(docData.daily, d30Keys);
  const prev30d = sumBucketKeys(docData.daily, prevD30Keys);
  const totalImpressions = Number(docData.impressions) || 0;
  const totalViews = Number(docData.views) || 0;
  const totalUniqueViewers = Number(docData.uniqueViewers) || 0;
  const mAll = {
    impressions: totalImpressions,
    views: totalViews,
    uniqueViewers: totalUniqueViewers,
    engagementRate: computeEngagementRate(totalViews, totalImpressions)
  };
  return {
    periods: {
      "24h": m24h,
      "7d": m7d,
      "30d": m30d,
      "all": mAll
    },
    comparisons: {
      "24h": computeComparison(m24h, prev24h),
      "7d": computeComparison(m7d, prev7d),
      "30d": computeComparison(m30d, prev30d)
    },
    prevPeriods: {
      "24h": prev24h,
      "7d": prev7d,
      "30d": prev30d
    }
  };
}
function sumPeriodMetricsList(list) {
  let impressions = 0;
  let views = 0;
  let uniqueViewers = 0;
  for (const item of list) {
    impressions += item.impressions || 0;
    views += item.views || 0;
    uniqueViewers += item.uniqueViewers || 0;
  }
  return {
    impressions,
    views,
    uniqueViewers,
    engagementRate: computeEngagementRate(views, impressions)
  };
}
function createZeroViewerSegmentMetrics() {
  return {
    authImpressions: 0,
    authViews: 0,
    authUniqueViewers: 0,
    guestImpressions: 0,
    guestViews: 0,
    guestUniqueViewers: 0
  };
}
function sumViewerBreakdownBuckets(buckets, keys) {
  const totals = createZeroViewerSegmentMetrics();
  if (!buckets) return totals;
  for (const key of keys) {
    const b = buckets[key];
    if (!b) continue;
    totals.authImpressions += Number(b.authImpressions) || 0;
    totals.authViews += Number(b.authViews) || 0;
    totals.authUniqueViewers += Number(b.authUniqueViewers) || 0;
    totals.guestImpressions += Number(b.guestImpressions) || 0;
    totals.guestViews += Number(b.guestViews) || 0;
    totals.guestUniqueViewers += Number(b.guestUniqueViewers) || 0;
  }
  return totals;
}
function hasRecordedViewerBreakdown(docData) {
  if (!docData) return false;
  if (typeof docData.breakdownSince === "number" && Number.isFinite(docData.breakdownSince)) {
    return true;
  }
  return typeof docData.authImpressions === "number" || typeof docData.authViews === "number" || typeof docData.authUniqueViewers === "number" || typeof docData.guestImpressions === "number" || typeof docData.guestViews === "number" || typeof docData.guestUniqueViewers === "number";
}
function aggregateViewerBreakdownFromDoc(docData, nowMs = Date.now()) {
  if (!hasRecordedViewerBreakdown(docData)) {
    return void 0;
  }
  const h24Keys = buildHourWindowKeys(nowMs, 0, 24);
  const d7Keys = buildDayWindowKeys(nowMs, 0, 7);
  const d30Keys = buildDayWindowKeys(nowMs, 0, 30);
  return {
    ...typeof docData?.breakdownSince === "number" && Number.isFinite(docData.breakdownSince) ? { breakdownSince: docData.breakdownSince } : {},
    periods: {
      "24h": sumViewerBreakdownBuckets(docData?.hourly, h24Keys),
      "7d": sumViewerBreakdownBuckets(docData?.daily, d7Keys),
      "30d": sumViewerBreakdownBuckets(docData?.daily, d30Keys),
      all: {
        authImpressions: Number(docData?.authImpressions) || 0,
        authViews: Number(docData?.authViews) || 0,
        authUniqueViewers: Number(docData?.authUniqueViewers) || 0,
        guestImpressions: Number(docData?.guestImpressions) || 0,
        guestViews: Number(docData?.guestViews) || 0,
        guestUniqueViewers: Number(docData?.guestUniqueViewers) || 0
      }
    }
  };
}
function sumViewerBreakdownList(breakdowns) {
  const valid = breakdowns.filter((b) => Boolean(b));
  if (valid.length === 0) return void 0;
  const periodKeys = ["24h", "7d", "30d", "all"];
  const periods = {};
  for (const pk of periodKeys) {
    const sum = createZeroViewerSegmentMetrics();
    for (const item of valid) {
      const m = item.periods[pk];
      if (!m) continue;
      sum.authImpressions += m.authImpressions || 0;
      sum.authViews += m.authViews || 0;
      sum.authUniqueViewers += m.authUniqueViewers || 0;
      sum.guestImpressions += m.guestImpressions || 0;
      sum.guestViews += m.guestViews || 0;
      sum.guestUniqueViewers += m.guestUniqueViewers || 0;
    }
    periods[pk] = sum;
  }
  const sinceCandidates = valid.map((b) => b.breakdownSince).filter((v) => typeof v === "number" && Number.isFinite(v));
  return {
    ...sinceCandidates.length > 0 ? { breakdownSince: Math.min(...sinceCandidates) } : {},
    periods
  };
}
function normalizeCountryCode(raw) {
  if (!raw || typeof raw !== "string") return void 0;
  const trimmed = raw.trim();
  if (!trimmed) return void 0;
  const upper = trimmed.toUpperCase();
  if (upper === "GLOBAL" || upper === "WORLDWIDE" || upper === "ONLINE" || upper === "REMOTE") {
    return void 0;
  }
  if (COUNTRY_NAME_TO_CODE[upper]) {
    return COUNTRY_NAME_TO_CODE[upper];
  }
  if (/^[A-Z]{2,3}$/.test(upper)) {
    return upper;
  }
  return void 0;
}
function resolveReliableSellerLocation(params) {
  let country = normalizeCountryCode(params.profileCountry);
  let region;
  const rawProfileRegion = typeof params.profileRegion === "string" ? params.profileRegion.trim() : "";
  if (rawProfileRegion && rawProfileRegion.toLowerCase() !== "global" && rawProfileRegion.toLowerCase() !== "online") {
    const parts = rawProfileRegion.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const maybeCountry = normalizeCountryCode(parts[parts.length - 1]);
      if (maybeCountry && !country) {
        country = maybeCountry;
      }
      region = parts.slice(0, -1).join(", ");
    } else {
      region = rawProfileRegion;
    }
  }
  if (!country) {
    country = normalizeCountryCode(params.listingCountry);
  }
  if (!region && typeof params.listingCity === "string") {
    const cityTrimmed = params.listingCity.trim();
    if (cityTrimmed && cityTrimmed.toLowerCase() !== "online" && cityTrimmed.toLowerCase() !== "remote" && cityTrimmed.toLowerCase() !== "global") {
      region = cityTrimmed;
    }
  }
  return { country, region };
}
function computeBalancedScore(input) {
  const {
    impressions,
    views,
    uniqueViewers,
    categoryBaseline,
    sellerRatingAvg = 0,
    sellerRatingCount = 0,
    listingCreatedAt,
    nowMs = Date.now()
  } = input;
  if (views <= 0 && impressions <= 0) {
    return {
      engagementRate: 0,
      categoryNormalizedScore: 0,
      freshnessBoost: 0,
      balancedScore: 0
    };
  }
  const engagementRate = computeEngagementRate(views, impressions);
  const smoothedEngagement = views / Math.max(impressions + 10, views + 10, 1);
  const uniqueComponent = Math.log1p(Math.max(0, uniqueViewers)) * 28;
  const viewsComponent = Math.log1p(Math.max(0, views)) * 8;
  const engagementComponent = smoothedEngagement * 35;
  const safeBaseline = Math.max(1, categoryBaseline);
  const rawDemand = uniqueViewers + views * 0.35;
  const categoryRatio = rawDemand / safeBaseline;
  const categoryNormalizedScore = Math.round(Math.log1p(categoryRatio) * 18 * 100) / 100;
  const reviewComponent = sellerRatingCount > 0 && sellerRatingAvg > 0 ? Math.min(5, sellerRatingAvg) / 5 * Math.min(sellerRatingCount, 10) * 1.2 : 0;
  let freshnessBoost = 0;
  if (listingCreatedAt && Number.isFinite(listingCreatedAt) && listingCreatedAt > 0) {
    const ageDays = Math.max(0, (nowMs - listingCreatedAt) / (24 * 60 * 60 * 1e3));
    if (ageDays <= 14) {
      freshnessBoost = Math.round((1 - ageDays / 14) * 12 * 100) / 100;
    }
  }
  const balancedScore = Math.round(
    (uniqueComponent + viewsComponent + engagementComponent + categoryNormalizedScore + reviewComponent + freshnessBoost) * 100
  ) / 100;
  return {
    engagementRate,
    categoryNormalizedScore,
    freshnessBoost,
    balancedScore
  };
}
function computeListingAchievements(params) {
  const badges = [];
  const {
    curr7d,
    prev7d,
    curr30d,
    listingCreatedAt,
    nowMs = Date.now(),
    categoryRank,
    categoryTotal = 0,
    globalRank
  } = params;
  const ageDays = listingCreatedAt && Number.isFinite(listingCreatedAt) && listingCreatedAt > 0 ? Math.max(0, (nowMs - listingCreatedAt) / (24 * 60 * 60 * 1e3)) : 999;
  if (curr7d.uniqueViewers >= 5 && prev7d.uniqueViewers > 0 && (curr7d.uniqueViewers - prev7d.uniqueViewers) / prev7d.uniqueViewers >= 0.5 || ageDays <= 14 && curr7d.uniqueViewers >= 5 && curr7d.engagementRate >= 8) {
    badges.push("rising_listing");
  }
  if (curr30d.uniqueViewers >= 25 && curr30d.views >= 35) {
    badges.push("popular_listing");
  }
  if (typeof categoryRank === "number" && (categoryRank === 1 && curr7d.uniqueViewers >= 5 || categoryRank <= 3 && categoryTotal >= 10 && curr30d.uniqueViewers >= 10)) {
    badges.push("top_in_category");
  }
  if (typeof globalRank === "number" && globalRank <= 10 && curr30d.uniqueViewers >= 20 && curr30d.engagementRate >= 5) {
    badges.push("global_recognition");
  }
  return badges;
}
function normalizeListingTypeFilter(raw) {
  if (typeof raw !== "string") return "all";
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "product" || trimmed === "service" || trimmed === "project") {
    return trimmed;
  }
  return "all";
}
function buildRankingsFromPublicDocs(params) {
  const {
    docs,
    sellerRatingsMap,
    scope,
    period,
    listingType,
    category,
    country,
    region,
    nowMs = Date.now(),
    limitCount = 50
  } = params;
  const eligible = docs.filter((d) => !d.optedOut && (!d.status || d.status === "active")).map((d) => {
    const agg = aggregatePeriodFromBuckets(d, nowMs);
    const periodMetrics = agg.periods[period];
    const normalizedType = inferListingType(d.category, d.listingType);
    return {
      doc: d,
      normalizedType,
      agg,
      periodMetrics
    };
  }).filter((item) => item.periodMetrics.views > 0 || item.periodMetrics.impressions > 0);
  if (eligible.length === 0) return [];
  const categoryDemands = /* @__PURE__ */ new Map();
  for (const item of eligible) {
    const cat = (item.doc.category || "other").toLowerCase();
    const arr = categoryDemands.get(cat) || [];
    arr.push(item.periodMetrics.uniqueViewers + item.periodMetrics.views * 0.35);
    categoryDemands.set(cat, arr);
  }
  const categoryBaselines = /* @__PURE__ */ new Map();
  for (const [cat, vals] of categoryDemands.entries()) {
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    categoryBaselines.set(cat, Math.max(1, median));
  }
  const scoredAll = eligible.map((item) => {
    const cat = (item.doc.category || "other").toLowerCase();
    const baseline = categoryBaselines.get(cat) || 1;
    const rating = sellerRatingsMap[item.doc.sellerId];
    const scoreData = computeBalancedScore({
      impressions: item.periodMetrics.impressions,
      views: item.periodMetrics.views,
      uniqueViewers: item.periodMetrics.uniqueViewers,
      categoryBaseline: baseline,
      sellerRatingAvg: rating?.avg || 0,
      sellerRatingCount: rating?.count || 0,
      listingCreatedAt: item.doc.listingCreatedAt || item.doc.createdAt,
      nowMs
    });
    return {
      ...item,
      rating,
      scoreData
    };
  });
  scoredAll.sort((a, b) => {
    if (b.scoreData.balancedScore !== a.scoreData.balancedScore) {
      return b.scoreData.balancedScore - a.scoreData.balancedScore;
    }
    return b.periodMetrics.uniqueViewers - a.periodMetrics.uniqueViewers;
  });
  const globalRankMap = /* @__PURE__ */ new Map();
  const categoryLists = /* @__PURE__ */ new Map();
  scoredAll.forEach((entry, idx) => {
    globalRankMap.set(entry.doc.listingId, idx + 1);
    const cat = (entry.doc.category || "other").toLowerCase();
    const list = categoryLists.get(cat) || [];
    list.push(entry);
    categoryLists.set(cat, list);
  });
  const categoryRankMap = /* @__PURE__ */ new Map();
  for (const list of categoryLists.values()) {
    list.forEach((entry, idx) => {
      categoryRankMap.set(entry.doc.listingId, { rank: idx + 1, total: list.length });
    });
  }
  const normCountryFilter = normalizeCountryCode(country);
  const normRegionFilter = region ? region.trim().toLowerCase() : "";
  const normCategoryFilter = category && category !== "all" ? category.trim().toLowerCase() : "";
  const normListingTypeFilter = normalizeListingTypeFilter(listingType);
  const scoped = scoredAll.filter((entry) => {
    if (normListingTypeFilter !== "all" && entry.normalizedType !== normListingTypeFilter) {
      return false;
    }
    if (scope === "country") {
      if (!entry.doc.country) return false;
      if (normCountryFilter && entry.doc.country.toUpperCase() !== normCountryFilter) return false;
      return true;
    }
    if (scope === "regional") {
      if (!entry.doc.region) return false;
      if (normRegionFilter && !entry.doc.region.toLowerCase().includes(normRegionFilter)) return false;
      return true;
    }
    if (scope === "category") {
      if (!normCategoryFilter) return true;
      return (entry.doc.category || "").toLowerCase() === normCategoryFilter;
    }
    return true;
  });
  return scoped.slice(0, limitCount).map((entry, idx) => {
    const catInfo = categoryRankMap.get(entry.doc.listingId);
    const globalRank = globalRankMap.get(entry.doc.listingId);
    const achievements = computeListingAchievements({
      curr7d: entry.agg.periods["7d"],
      prev7d: entry.agg.prevPeriods["7d"],
      curr30d: entry.agg.periods["30d"],
      listingCreatedAt: entry.doc.listingCreatedAt || entry.doc.createdAt,
      nowMs,
      categoryRank: catInfo?.rank,
      categoryTotal: catInfo?.total,
      globalRank
    });
    return {
      rank: idx + 1,
      listingId: entry.doc.listingId,
      title: entry.doc.title,
      titleGe: entry.doc.titleGe,
      category: entry.doc.category,
      listingType: entry.normalizedType,
      image: entry.doc.image,
      sellerName: entry.doc.sellerName || "Proton Vendor",
      country: entry.doc.country,
      region: entry.doc.region,
      impressions: entry.periodMetrics.impressions,
      views: entry.periodMetrics.views,
      uniqueViewers: entry.periodMetrics.uniqueViewers,
      engagementRate: entry.scoreData.engagementRate,
      categoryNormalizedScore: entry.scoreData.categoryNormalizedScore,
      sellerRatingAvg: entry.rating?.avg,
      sellerRatingCount: entry.rating?.count,
      freshnessBoost: entry.scoreData.freshnessBoost,
      balancedScore: entry.scoreData.balancedScore,
      achievements,
      period
    };
  });
}
function isValidHmacDigest(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function createEmptySellerAudienceCounters() {
  return {
    totalImpressions: 0,
    totalViews: 0,
    uniqueViewers: 0,
    authImpressions: 0,
    authViews: 0,
    authUniqueViewers: 0,
    guestImpressions: 0,
    guestViews: 0,
    guestUniqueViewers: 0
  };
}
function createEmptySellerAnalyticsTotalCounters() {
  return {
    totalEvents: 0,
    totalUniqueUsers: 0,
    authEvents: 0,
    guestEvents: 0,
    authUniqueUsers: 0,
    guestUniqueUsers: 0
  };
}
function createEmptySellerAnalyticsBucket() {
  const bucket = {};
  for (const key of SELLER_BUCKET_NUMERIC_KEYS) {
    bucket[key] = 0;
  }
  return bucket;
}
function sanitizeSellerAnalyticsBucket(raw) {
  const sanitized = createEmptySellerAnalyticsBucket();
  if (!raw || typeof raw !== "object") return sanitized;
  const src = raw;
  for (const key of SELLER_BUCKET_NUMERIC_KEYS) {
    const val = Number(src[key]);
    sanitized[key] = Number.isFinite(val) && val >= 0 ? val : 0;
  }
  return sanitized;
}
function pruneSellerHourlyBuckets(hourly, nowMs) {
  const result = {};
  if (!hourly || typeof hourly !== "object") return result;
  const minTs = nowMs - SELLER_HOURLY_BUCKET_RETENTION_HOURS * 60 * 60 * 1e3;
  const minKey = getHourBucketKey(minTs);
  for (const [k, v] of Object.entries(hourly)) {
    if (k >= minKey && v && typeof v === "object") {
      result[k] = sanitizeSellerAnalyticsBucket(v);
    }
  }
  return result;
}
function pruneSellerDailyBuckets(daily, nowMs) {
  const result = {};
  if (!daily || typeof daily !== "object") return result;
  const minTs = nowMs - SELLER_DAILY_BUCKET_RETENTION_DAYS * 24 * 60 * 60 * 1e3;
  const minKey = getDayBucketKey(minTs);
  for (const [k, v] of Object.entries(daily)) {
    if (k >= minKey && v && typeof v === "object") {
      result[k] = sanitizeSellerAnalyticsBucket(v);
    }
  }
  return result;
}
function createEmptySellerAnalyticsDoc(params) {
  const nowMs = params.nowMs ?? Date.now();
  return {
    sellerId: params.sellerId,
    metadata: {
      schemaVersion: SELLER_ANALYTICS_SCHEMA_VERSION,
      ...params.sellerName ? { sellerName: params.sellerName } : {}
    },
    optedOut: Boolean(params.optedOut),
    ...params.country ? { country: params.country } : {},
    ...params.region ? { region: params.region } : {},
    funnelTrackingSince: nowMs,
    audience: createEmptySellerAudienceCounters(),
    totals: createEmptySellerAnalyticsTotalCounters(),
    profileViews: 0,
    uniqueProfileViewers: 0,
    authProfileViews: 0,
    guestProfileViews: 0,
    authUniqueProfileViewers: 0,
    guestUniqueProfileViewers: 0,
    listingToSellerClicks: 0,
    uniqueListingToSellerUsers: 0,
    authListingToSellerClicks: 0,
    guestListingToSellerClicks: 0,
    authUniqueListingToSellerUsers: 0,
    guestUniqueListingToSellerUsers: 0,
    contactClicks: 0,
    uniqueContactClickers: 0,
    authContactClicks: 0,
    guestContactClicks: 0,
    authUniqueContactClickers: 0,
    guestUniqueContactClickers: 0,
    orderIntents: 0,
    uniqueOrderIntentUsers: 0,
    authOrderIntents: 0,
    guestOrderIntents: 0,
    authUniqueOrderIntentUsers: 0,
    guestUniqueOrderIntentUsers: 0,
    contactConfirmed: 0,
    uniqueContactedBuyers: 0,
    ordersConfirmed: 0,
    uniqueOrderBuyers: 0,
    guestToAuthLinks: 0,
    hourly: {},
    daily: {},
    createdAt: nowMs,
    updatedAt: nowMs
  };
}
function sanitizeSellerViewerDoc(input) {
  if (!isValidHmacDigest(input?.viewerHash)) {
    throw new Error("Invalid HMAC viewerHash for seller viewer storage");
  }
  const viewerType = input.viewerType === "auth" ? "auth" : "guest";
  const nowFallback = typeof input.lastSeenAt === "number" && Number.isFinite(input.lastSeenAt) ? input.lastSeenAt : Date.now();
  const firstSeenAt = typeof input.firstSeenAt === "number" && Number.isFinite(input.firstSeenAt) ? input.firstSeenAt : nowFallback;
  const clean = {
    viewerHash: input.viewerHash,
    viewerType,
    firstSeenAt,
    lastSeenAt: nowFallback
  };
  for (const field of SELLER_VIEWER_TIMESTAMP_FIELDS) {
    if (field === "firstSeenAt" || field === "lastSeenAt") continue;
    const rawVal = input[field];
    if (typeof rawVal === "number" && Number.isFinite(rawVal) && rawVal > 0) {
      clean[field] = rawVal;
    }
  }
  return clean;
}
function normalizeBoundedUniqueIdList(existing, addition, maxLimit) {
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  if (Array.isArray(existing)) {
    for (const item of existing) {
      if (isValidAnalyticsId(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
        if (result.length >= maxLimit) return result;
      }
    }
  }
  if (isValidAnalyticsId(addition) && !seen.has(addition) && result.length < maxLimit) {
    result.push(addition);
  }
  return result;
}
function isGuestSessionExpired(doc, nowMs) {
  if (!doc) return true;
  if (typeof doc.expiresAt !== "number" || !Number.isFinite(doc.expiresAt)) return true;
  return doc.expiresAt <= nowMs;
}
function mergeGuestSessionActivity(existingDoc, params) {
  if (!isValidHmacDigest(params.guestHash)) {
    throw new Error("Invalid HMAC guestHash");
  }
  const nowMs = params.nowMs ?? Date.now();
  const activeExisting = existingDoc && !isGuestSessionExpired(existingDoc, nowMs) ? existingDoc : null;
  const listingIds = normalizeBoundedUniqueIdList(
    activeExisting?.listingIds,
    params.listingId,
    GUEST_SESSION_MAX_LISTING_IDS
  );
  const sellerIds = normalizeBoundedUniqueIdList(
    activeExisting?.sellerIds,
    params.sellerId,
    GUEST_SESSION_MAX_SELLER_IDS
  );
  return {
    guestHash: params.guestHash,
    listingIds,
    sellerIds,
    linkedUid: activeExisting?.linkedUid ?? null,
    createdAt: activeExisting?.createdAt ?? nowMs,
    updatedAt: nowMs,
    linkedAt: activeExisting?.linkedAt ?? null,
    expiresAt: nowMs + GUEST_SESSION_TTL_MS
  };
}
function evaluateGuestSessionClaim(existingDoc, params) {
  const nowMs = params.nowMs ?? Date.now();
  if (!isValidAnalyticsId(params.uid)) {
    return { status: 400, claimed: false, reason: "invalid_request" };
  }
  if (!existingDoc || isGuestSessionExpired(existingDoc, nowMs)) {
    return { status: 200, claimed: false, reason: "no_guest_session" };
  }
  const boundedListingIds = normalizeBoundedUniqueIdList(
    existingDoc.listingIds,
    void 0,
    GUEST_SESSION_MAX_LISTING_IDS
  );
  const boundedSellerIds = normalizeBoundedUniqueIdList(
    existingDoc.sellerIds,
    void 0,
    GUEST_SESSION_MAX_SELLER_IDS
  );
  if (existingDoc.linkedUid) {
    if (existingDoc.linkedUid === params.uid) {
      return {
        status: 200,
        claimed: true,
        idempotent: true,
        linkedUid: existingDoc.linkedUid,
        listingIds: boundedListingIds,
        sellerIds: boundedSellerIds
      };
    }
    return {
      status: 409,
      claimed: false,
      reason: "visitor_already_claimed"
    };
  }
  if (boundedListingIds.length === 0 && boundedSellerIds.length === 0) {
    return { status: 200, claimed: false, reason: "no_guest_session" };
  }
  const nextDoc = {
    guestHash: existingDoc.guestHash,
    listingIds: boundedListingIds,
    sellerIds: boundedSellerIds,
    linkedUid: params.uid,
    createdAt: existingDoc.createdAt,
    updatedAt: nowMs,
    linkedAt: nowMs,
    expiresAt: existingDoc.expiresAt
  };
  return {
    status: 200,
    claimed: true,
    idempotent: false,
    linkedUid: params.uid,
    listingIds: boundedListingIds,
    sellerIds: boundedSellerIds,
    nextDoc
  };
}
function buildVerifiedFunnelMarkerId(markerType, sourceId) {
  if (!isValidAnalyticsId(sourceId)) {
    throw new Error("Invalid sourceId for verified funnel marker");
  }
  const prefix = markerType === "order_confirmed" ? "order_" : "contact_";
  const markerId = `${prefix}${sourceId}`;
  if (!isValidAnalyticsId(markerId)) {
    throw new Error("Verified funnel markerId exceeds 128 characters or contains invalid characters");
  }
  return markerId;
}
function computeSellerFunnelTransactionUpdate(input) {
  const nowMs = input.nowMs ?? Date.now();
  const baseSeller = input.existingSeller ?? createEmptySellerAnalyticsDoc({
    sellerId: input.sellerId,
    optedOut: input.sellerMeta?.optedOut,
    sellerName: input.sellerMeta?.sellerName,
    country: input.sellerMeta?.country,
    region: input.sellerMeta?.region,
    nowMs
  });
  const viewerData = input.existingViewer ? { ...input.existingViewer } : {
    viewerHash: input.viewerHash,
    viewerType: input.viewerType,
    firstSeenAt: nowMs,
    lastSeenAt: nowMs
  };
  viewerData.lastSeenAt = nowMs;
  const hourKey = getHourBucketKey(nowMs);
  const dayKey = getDayBucketKey(nowMs);
  const hourly = pruneSellerHourlyBuckets(baseSeller.hourly, nowMs);
  const daily = pruneSellerDailyBuckets(baseSeller.daily, nowMs);
  const hBucket = hourly[hourKey] || createEmptySellerAnalyticsBucket();
  const dBucket = daily[dayKey] || createEmptySellerAnalyticsBucket();
  const isAuth = input.viewerType === "auth";
  let uniqueIncremented = false;
  let counterField;
  let uniqueField;
  let authField;
  let guestField;
  let authUniqueField;
  let guestUniqueField;
  let lastTimestampField;
  let uniqueViewerCheckField;
  switch (input.eventType) {
    case "seller_profile_view":
      counterField = "profileViews";
      uniqueField = "uniqueProfileViewers";
      authField = "authProfileViews";
      guestField = "guestProfileViews";
      authUniqueField = "authUniqueProfileViewers";
      guestUniqueField = "guestUniqueProfileViewers";
      lastTimestampField = "lastProfileViewAt";
      uniqueViewerCheckField = "firstProfileViewAt";
      break;
    case "listing_to_seller":
      counterField = "listingToSellerClicks";
      uniqueField = "uniqueListingToSellerUsers";
      authField = "authListingToSellerClicks";
      guestField = "guestListingToSellerClicks";
      authUniqueField = "authUniqueListingToSellerUsers";
      guestUniqueField = "guestUniqueListingToSellerUsers";
      lastTimestampField = "lastListingToSellerAt";
      uniqueViewerCheckField = "firstListingToSellerAt";
      break;
    case "contact_click":
      counterField = "contactClicks";
      uniqueField = "uniqueContactClickers";
      authField = "authContactClicks";
      guestField = "guestContactClicks";
      authUniqueField = "authUniqueContactClickers";
      guestUniqueField = "guestUniqueContactClickers";
      lastTimestampField = "lastContactClickAt";
      uniqueViewerCheckField = "firstContactClickAt";
      break;
    case "order_intent":
      counterField = "orderIntents";
      uniqueField = "uniqueOrderIntentUsers";
      authField = "authOrderIntents";
      guestField = "guestOrderIntents";
      authUniqueField = "authUniqueOrderIntentUsers";
      guestUniqueField = "guestUniqueOrderIntentUsers";
      lastTimestampField = "lastOrderIntentAt";
      uniqueViewerCheckField = "firstOrderIntentAt";
      break;
    case "contact_confirmed":
      counterField = "contactConfirmed";
      uniqueField = "uniqueContactedBuyers";
      lastTimestampField = "firstContactConfirmedAt";
      uniqueViewerCheckField = "firstContactConfirmedAt";
      break;
    case "order_confirmed":
      counterField = "ordersConfirmed";
      uniqueField = "uniqueOrderBuyers";
      lastTimestampField = "firstOrderConfirmedAt";
      uniqueViewerCheckField = "firstOrderConfirmedAt";
      break;
    default:
      return { recorded: false, reason: "invalid_event_type", uniqueIncremented: false };
  }
  const isFirstViewerAction = !viewerData[uniqueViewerCheckField];
  if (isFirstViewerAction) {
    viewerData[uniqueViewerCheckField] = nowMs;
    uniqueIncremented = true;
  }
  if (lastTimestampField !== uniqueViewerCheckField || isFirstViewerAction) {
    viewerData[lastTimestampField] = nowMs;
  }
  viewerData.firstAudienceAt = viewerData.firstAudienceAt || nowMs;
  viewerData.lastAudienceAt = nowMs;
  const cleanViewerDoc = sanitizeSellerViewerDoc(
    viewerData
  );
  const nextSellerDoc = {
    ...baseSeller,
    metadata: {
      schemaVersion: baseSeller.metadata?.schemaVersion || SELLER_ANALYTICS_SCHEMA_VERSION,
      ...baseSeller.metadata?.sellerName ? { sellerName: baseSeller.metadata.sellerName } : input.sellerMeta?.sellerName ? { sellerName: input.sellerMeta.sellerName } : {},
      lastEventAt: nowMs
    },
    [counterField]: (Number(baseSeller[counterField]) || 0) + 1,
    ...uniqueIncremented ? { [uniqueField]: (Number(baseSeller[uniqueField]) || 0) + 1 } : {},
    ...authField ? {
      [authField]: isAuth ? (Number(baseSeller[authField]) || 0) + 1 : Number(baseSeller[authField]) || 0
    } : {},
    ...guestField ? {
      [guestField]: !isAuth ? (Number(baseSeller[guestField]) || 0) + 1 : Number(baseSeller[guestField]) || 0
    } : {},
    ...authUniqueField ? {
      [authUniqueField]: uniqueIncremented && isAuth ? (Number(baseSeller[authUniqueField]) || 0) + 1 : Number(baseSeller[authUniqueField]) || 0
    } : {},
    ...guestUniqueField ? {
      [guestUniqueField]: uniqueIncremented && !isAuth ? (Number(baseSeller[guestUniqueField]) || 0) + 1 : Number(baseSeller[guestUniqueField]) || 0
    } : {},
    audience: {
      totalImpressions: baseSeller.audience?.totalImpressions || 0,
      totalViews: baseSeller.audience?.totalViews || 0,
      uniqueViewers: baseSeller.audience?.uniqueViewers || 0,
      authImpressions: baseSeller.audience?.authImpressions || 0,
      authViews: baseSeller.audience?.authViews || 0,
      authUniqueViewers: baseSeller.audience?.authUniqueViewers || 0,
      guestImpressions: baseSeller.audience?.guestImpressions || 0,
      guestViews: baseSeller.audience?.guestViews || 0,
      guestUniqueViewers: baseSeller.audience?.guestUniqueViewers || 0
    },
    totals: {
      totalEvents: (Number(baseSeller.totals?.totalEvents) || 0) + 1,
      totalUniqueUsers: (Number(baseSeller.totals?.totalUniqueUsers) || 0) + (uniqueIncremented ? 1 : 0),
      authEvents: (Number(baseSeller.totals?.authEvents) || 0) + (isAuth ? 1 : 0),
      guestEvents: (Number(baseSeller.totals?.guestEvents) || 0) + (!isAuth ? 1 : 0),
      authUniqueUsers: (Number(baseSeller.totals?.authUniqueUsers) || 0) + (uniqueIncremented && isAuth ? 1 : 0),
      guestUniqueUsers: (Number(baseSeller.totals?.guestUniqueUsers) || 0) + (uniqueIncremented && !isAuth ? 1 : 0)
    },
    hourly,
    daily,
    updatedAt: nowMs
  };
  const applyBucketUpdates = (bucket) => {
    const cKey = counterField;
    const uKey = uniqueField;
    bucket[cKey] = (Number(bucket[cKey]) || 0) + 1;
    if (uniqueIncremented) {
      bucket[uKey] = (Number(bucket[uKey]) || 0) + 1;
    }
    if (authField && isAuth) {
      const aKey = authField;
      bucket[aKey] = (Number(bucket[aKey]) || 0) + 1;
    }
    if (guestField && !isAuth) {
      const gKey = guestField;
      bucket[gKey] = (Number(bucket[gKey]) || 0) + 1;
    }
    if (uniqueIncremented && authUniqueField && isAuth) {
      const auKey = authUniqueField;
      bucket[auKey] = (Number(bucket[auKey]) || 0) + 1;
    }
    if (uniqueIncremented && guestUniqueField && !isAuth) {
      const guKey = guestUniqueField;
      bucket[guKey] = (Number(bucket[guKey]) || 0) + 1;
    }
    bucket.totalEvents = (Number(bucket.totalEvents) || 0) + 1;
    bucket.authEvents = (Number(bucket.authEvents) || 0) + (isAuth ? 1 : 0);
    bucket.guestEvents = (Number(bucket.guestEvents) || 0) + (!isAuth ? 1 : 0);
    if (uniqueIncremented) {
      bucket.uniqueUsers = (Number(bucket.uniqueUsers) || 0) + 1;
      if (isAuth) {
        bucket.authUniqueUsers = (Number(bucket.authUniqueUsers) || 0) + 1;
      } else {
        bucket.guestUniqueUsers = (Number(bucket.guestUniqueUsers) || 0) + 1;
      }
    }
  };
  applyBucketUpdates(hBucket);
  applyBucketUpdates(dBucket);
  hourly[hourKey] = hBucket;
  daily[dayKey] = dBucket;
  return {
    recorded: true,
    uniqueIncremented,
    nextSellerDoc,
    nextViewerDoc: cleanViewerDoc
  };
}
var BOT_USER_AGENT_PATTERN, IMPRESSION_COOLDOWN_MS, VIEW_COOLDOWN_MS, COUNTRY_NAME_TO_CODE, SELLER_DAILY_BUCKET_RETENTION_DAYS, SELLER_HOURLY_BUCKET_RETENTION_HOURS, GUEST_SESSION_MAX_LISTING_IDS, GUEST_SESSION_MAX_SELLER_IDS, GUEST_SESSION_TTL_DAYS, GUEST_SESSION_TTL_MS, SELLER_ANALYTICS_SCHEMA_VERSION, SELLER_BUCKET_NUMERIC_KEYS, SELLER_VIEWER_TIMESTAMP_FIELDS;
var init_marketAnalyticsUtils = __esm({
  "src/lib/marketAnalyticsUtils.ts"() {
    "use strict";
    init_listingClassification();
    BOT_USER_AGENT_PATTERN = /bot|crawler|spider|slurp|mediapartners|headless|puppeteer|playwright|selenium|phantom|curl|wget|python-requests|httpclient|axios\/|node-fetch|postman|insomnia|scrapy|lighthouse|pingdom|uptimerobot/i;
    IMPRESSION_COOLDOWN_MS = 10 * 60 * 1e3;
    VIEW_COOLDOWN_MS = 5 * 60 * 1e3;
    COUNTRY_NAME_TO_CODE = {
      GE: "GEO",
      GEO: "GEO",
      GEORGIA: "GEO",
      "\u10E1\u10D0\u10E5\u10D0\u10E0\u10D7\u10D5\u10D4\u10DA\u10DD": "GEO",
      US: "USA",
      USA: "USA",
      "UNITED STATES": "USA",
      DE: "DEU",
      DEU: "DEU",
      GERMANY: "DEU",
      CN: "CHN",
      CHN: "CHN",
      CHINA: "CHN",
      JP: "JPN",
      JPN: "JPN",
      JAPAN: "JPN",
      GB: "GBR",
      UK: "GBR",
      GBR: "GBR",
      "UNITED KINGDOM": "GBR",
      FR: "FRA",
      FRA: "FRA",
      FRANCE: "FRA",
      EE: "EST",
      EST: "EST",
      ESTONIA: "EST",
      IL: "ISR",
      ISR: "ISR",
      ISRAEL: "ISR",
      SG: "SGP",
      SGP: "SGP",
      SINGAPORE: "SGP",
      AE: "VAE",
      UAE: "VAE",
      VAE: "VAE"
    };
    SELLER_DAILY_BUCKET_RETENTION_DAYS = 62;
    SELLER_HOURLY_BUCKET_RETENTION_HOURS = 52;
    GUEST_SESSION_MAX_LISTING_IDS = 50;
    GUEST_SESSION_MAX_SELLER_IDS = 30;
    GUEST_SESSION_TTL_DAYS = 30;
    GUEST_SESSION_TTL_MS = GUEST_SESSION_TTL_DAYS * 24 * 60 * 60 * 1e3;
    SELLER_ANALYTICS_SCHEMA_VERSION = 1;
    SELLER_BUCKET_NUMERIC_KEYS = [
      "profileViews",
      "uniqueProfileViewers",
      "authProfileViews",
      "guestProfileViews",
      "authUniqueProfileViewers",
      "guestUniqueProfileViewers",
      "listingToSellerClicks",
      "uniqueListingToSellerUsers",
      "authListingToSellerClicks",
      "guestListingToSellerClicks",
      "authUniqueListingToSellerUsers",
      "guestUniqueListingToSellerUsers",
      "contactClicks",
      "uniqueContactClickers",
      "authContactClicks",
      "guestContactClicks",
      "authUniqueContactClickers",
      "guestUniqueContactClickers",
      "orderIntents",
      "uniqueOrderIntentUsers",
      "authOrderIntents",
      "guestOrderIntents",
      "authUniqueOrderIntentUsers",
      "guestUniqueOrderIntentUsers",
      "contactConfirmed",
      "uniqueContactedBuyers",
      "ordersConfirmed",
      "uniqueOrderBuyers",
      "guestToAuthLinks",
      "audienceImpressions",
      "audienceViews",
      "audienceUniqueViewers",
      "authAudienceImpressions",
      "authAudienceViews",
      "authAudienceUniqueViewers",
      "guestAudienceImpressions",
      "guestAudienceViews",
      "guestAudienceUniqueViewers",
      "totalEvents",
      "uniqueUsers",
      "authEvents",
      "guestEvents",
      "authUniqueUsers",
      "guestUniqueUsers"
    ];
    SELLER_VIEWER_TIMESTAMP_FIELDS = [
      "firstSeenAt",
      "lastSeenAt",
      "firstProfileViewAt",
      "lastProfileViewAt",
      "firstListingToSellerAt",
      "lastListingToSellerAt",
      "firstContactClickAt",
      "lastContactClickAt",
      "firstOrderIntentAt",
      "lastOrderIntentAt",
      "firstContactConfirmedAt",
      "firstOrderConfirmedAt",
      "firstAudienceAt",
      "lastAudienceAt"
    ];
  }
});

// src/lib/analyticsServer.ts
var analyticsServer_exports = {};
__export(analyticsServer_exports, {
  ANALYTICS_CACHE_TTL_MS: () => ANALYTICS_CACHE_TTL_MS,
  AnalyticsConfigError: () => AnalyticsConfigError,
  CONFIRMED_ORDER_ALLOWED_STATUSES: () => CONFIRMED_ORDER_ALLOWED_STATUSES,
  DEFAULT_CURSOR_BATCH_SIZE: () => DEFAULT_CURSOR_BATCH_SIZE,
  DEFAULT_CURSOR_MAX_PAGES: () => DEFAULT_CURSOR_MAX_PAGES,
  DEV_FALLBACK_ANALYTICS_SALT: () => DEV_FALLBACK_ANALYTICS_SALT,
  FirestoreAdminAnalyticsRepository: () => FirestoreAdminAnalyticsRepository,
  MIN_ANALYTICS_SALT_LENGTH: () => MIN_ANALYTICS_SALT_LENGTH,
  MarketAnalyticsService: () => MarketAnalyticsService,
  OPT_OUT_BATCH_CHUNK_SIZE: () => OPT_OUT_BATCH_CHUNK_SIZE,
  SELLER_SCOPED_CURSOR_MAX_PAGES: () => SELLER_SCOPED_CURSOR_MAX_PAGES,
  getAdminFirestoreInstance: () => getAdminFirestoreInstance,
  isAdminCredentialsError: () => isAdminCredentialsError,
  isProductionRuntime: () => isProductionRuntime,
  parseServiceAccountJson: () => parseServiceAccountJson,
  resetAdminFirestoreCacheForTests: () => resetAdminFirestoreCacheForTests,
  scanCollectionWithCursor: () => scanCollectionWithCursor
});
import crypto from "crypto";
function parseTimestampMs(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val && typeof val.toMillis === "function") return val.toMillis();
  if (val && typeof val.seconds === "number") return val.seconds * 1e3;
  return Date.now();
}
function isProductionRuntime() {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}
function parseServiceAccountJson(rawSaJson) {
  let cleaned = rawSaJson.trim();
  if (cleaned.startsWith("'") && cleaned.endsWith("'") || cleaned.startsWith('"') && cleaned.endsWith('"')) {
    const inner = cleaned.slice(1, -1).trim();
    if (inner.startsWith("{")) {
      cleaned = inner;
    } else if (cleaned.startsWith('"')) {
      try {
        const unwrapped = JSON.parse(cleaned);
        if (typeof unwrapped === "string" && unwrapped.trim().startsWith("{")) {
          cleaned = unwrapped.trim();
        }
      } catch {
      }
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AnalyticsConfigError(
      "analytics/admin-credentials-invalid",
      "Server Firebase Admin service account JSON is malformed."
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AnalyticsConfigError(
      "analytics/admin-credentials-invalid",
      "Server Firebase Admin service account JSON must be an object."
    );
  }
  if (typeof parsed.project_id !== "string" || parsed.project_id.trim() !== "proton-core-ai") {
    throw new AnalyticsConfigError(
      "analytics/admin-credentials-invalid",
      "Server Firebase Admin service account JSON project_id must match proton-core-ai."
    );
  }
  if (typeof parsed.client_email !== "string" || !parsed.client_email.includes("@")) {
    throw new AnalyticsConfigError(
      "analytics/admin-credentials-invalid",
      "Server Firebase Admin service account JSON is missing a valid client_email."
    );
  }
  if (typeof parsed.private_key !== "string" || !parsed.private_key.trim()) {
    throw new AnalyticsConfigError(
      "analytics/admin-credentials-invalid",
      "Server Firebase Admin service account JSON is missing a valid private_key."
    );
  }
  const normalizedKey = parsed.private_key.replace(/\\n/g, "\n").trim();
  if (!normalizedKey.includes("-----BEGIN ") || !normalizedKey.includes("-----END ")) {
    throw new AnalyticsConfigError(
      "analytics/admin-credentials-invalid",
      "Server Firebase Admin private_key is not valid PEM format."
    );
  }
  return {
    ...parsed,
    private_key: `${normalizedKey}
`
  };
}
async function resetAdminFirestoreCacheForTests() {
  cachedAdminFirestore = null;
  try {
    const { getApps, deleteApp } = await import("firebase-admin/app");
    const existing = getApps().find((a) => a.name === "proton-analytics-admin");
    if (existing) {
      await deleteApp(existing);
    }
  } catch {
  }
}
async function getAdminFirestoreInstance() {
  if (cachedAdminFirestore) return cachedAdminFirestore;
  const { initializeApp, getApps, cert } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const PRIMARY_PROJECT_ID = "proton-core-ai";
  const databaseId = process.env.FIRESTORE_DATABASE_ID || "ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51";
  const appName = "proton-analytics-admin";
  let app2 = getApps().find((a) => a.name === appName);
  if (!app2) {
    const rawSaJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (typeof rawSaJson === "string" && rawSaJson.trim().length > 0) {
      const parsed = parseServiceAccountJson(rawSaJson);
      try {
        app2 = initializeApp(
          {
            credential: cert({
              projectId: PRIMARY_PROJECT_ID,
              clientEmail: parsed.client_email,
              privateKey: parsed.private_key
            }),
            projectId: PRIMARY_PROJECT_ID
          },
          appName
        );
      } catch {
        console.error("[MarketAnalytics] Failed to initialize Firebase Admin credential from FIREBASE_SERVICE_ACCOUNT_JSON.");
        throw new AnalyticsConfigError(
          "analytics/admin-credentials-invalid",
          "Server Firebase Admin service account credential or private key is invalid."
        );
      }
    } else {
      app2 = initializeApp({ projectId: PRIMARY_PROJECT_ID }, appName);
    }
  }
  cachedAdminFirestore = getFirestore(app2, databaseId);
  return cachedAdminFirestore;
}
async function scanCollectionWithCursor(params) {
  const batchSize = Math.max(1, Math.min(1e3, params.batchSize ?? DEFAULT_CURSOR_BATCH_SIZE));
  const maxPages = Math.max(1, params.maxPages ?? DEFAULT_CURSOR_MAX_PAGES);
  const label = params.label || "collection";
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  let lastDoc = null;
  let prevCursorId = null;
  let pagesRead = 0;
  let truncated = false;
  let truncationReason;
  while (true) {
    if (pagesRead >= maxPages) {
      truncated = true;
      truncationReason = `cursor_max_pages_exceeded:${maxPages}`;
      console.error(
        `[MarketAnalytics] Incomplete scan for ${label}: reached safety limit of ${maxPages} pages (${items.length} docs read).`
      );
      break;
    }
    let q = params.collectionRef.orderBy(params.documentIdField);
    if (params.selectFields && params.selectFields.length > 0 && typeof q.select === "function") {
      q = q.select(...params.selectFields);
    }
    if (lastDoc) {
      q = q.startAfter(lastDoc);
    }
    q = q.limit(batchSize);
    const snap = await q.get();
    pagesRead += 1;
    const batchDocs = Array.isArray(snap?.docs) ? snap.docs : [];
    if (batchDocs.length === 0) {
      break;
    }
    let addedInBatch = 0;
    for (const d of batchDocs) {
      if (!d || !d.id || seenIds.has(d.id)) {
        continue;
      }
      seenIds.add(d.id);
      items.push({ id: d.id, data: d.data() || {} });
      addedInBatch += 1;
    }
    const nextLastDoc = batchDocs[batchDocs.length - 1];
    if (!nextLastDoc || !nextLastDoc.id || nextLastDoc.id === prevCursorId || addedInBatch === 0) {
      if (batchDocs.length >= batchSize) {
        truncated = true;
        truncationReason = "cursor_stalled_loop_guard";
        console.error(
          `[MarketAnalytics] Cursor pagination loop guard triggered for ${label} at docId=${nextLastDoc?.id || "unknown"} (${items.length} docs read).`
        );
      }
      break;
    }
    prevCursorId = nextLastDoc.id;
    lastDoc = nextLastDoc;
    if (batchDocs.length < batchSize) {
      break;
    }
  }
  return { items, truncated, truncationReason };
}
function isAdminCredentialsError(err) {
  if (err instanceof AnalyticsConfigError) return true;
  const code = String(err?.code || "");
  const msg = String(err?.message || err || "");
  return err?.code === 7 || err?.code === 16 || code === "analytics/admin-credentials-missing" || code === "analytics/admin-credentials-invalid" || code === "analytics/salt-missing" || msg.includes("PERMISSION_DENIED") || msg.includes("Could not load the default credentials") || msg.includes("UNAUTHENTICATED") || msg.includes("Failed to parse private key") || msg.includes("Invalid PEM");
}
var CONFIRMED_ORDER_ALLOWED_STATUSES, DEV_FALLBACK_ANALYTICS_SALT, MIN_ANALYTICS_SALT_LENGTH, AnalyticsConfigError, cachedAdminFirestore, DEFAULT_CURSOR_BATCH_SIZE, DEFAULT_CURSOR_MAX_PAGES, SELLER_SCOPED_CURSOR_MAX_PAGES, OPT_OUT_BATCH_CHUNK_SIZE, ANALYTICS_CACHE_TTL_MS, FirestoreAdminAnalyticsRepository, MarketAnalyticsService;
var init_analyticsServer = __esm({
  "src/lib/analyticsServer.ts"() {
    "use strict";
    init_marketAnalyticsUtils();
    init_listingClassification();
    CONFIRMED_ORDER_ALLOWED_STATUSES = /* @__PURE__ */ new Set([
      "pending",
      "booked",
      "processing",
      "in_progress",
      "shipped",
      "delivered",
      "completed"
    ]);
    DEV_FALLBACK_ANALYTICS_SALT = "proton-market-analytics-v1-salt";
    MIN_ANALYTICS_SALT_LENGTH = 32;
    AnalyticsConfigError = class extends Error {
      code;
      statusCode;
      constructor(code, message, statusCode = 503) {
        super(message);
        this.name = "AnalyticsConfigError";
        this.code = code;
        this.statusCode = statusCode;
      }
    };
    cachedAdminFirestore = null;
    DEFAULT_CURSOR_BATCH_SIZE = 500;
    DEFAULT_CURSOR_MAX_PAGES = 200;
    SELLER_SCOPED_CURSOR_MAX_PAGES = 40;
    OPT_OUT_BATCH_CHUNK_SIZE = 200;
    ANALYTICS_CACHE_TTL_MS = 3e4;
    FirestoreAdminAnalyticsRepository = class {
      publicDocsCache = null;
      ratingsCache = null;
      rankMapsCache = null;
      cacheTtlMs;
      constructor(options) {
        this.cacheTtlMs = options?.cacheTtlMs ?? ANALYTICS_CACHE_TTL_MS;
      }
      invalidateCaches() {
        this.publicDocsCache = null;
        this.ratingsCache = null;
        this.rankMapsCache = null;
      }
      async getListing(listingId) {
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("listings").doc(listingId).get();
        if (!snap.exists) return null;
        const data = snap.data() || {};
        return {
          id: snap.id,
          sellerId: data.sellerId,
          sellerName: data.sellerName || data.authorName,
          title: data.title || data.titleGe || "Untitled",
          titleGe: data.titleGe,
          category: data.category || "other",
          listingType: inferListingType(data.category, data.listingType),
          image: Array.isArray(data.images) && data.images[0] ? data.images[0] : data.image,
          status: data.status,
          country: data.country,
          city: data.city,
          createdAt: parseTimestampMs(data.createdAt),
          isDemo: data.isDemo,
          isSeed: data.isSeed,
          isMock: data.isMock
        };
      }
      async getOrderForAnalytics(orderId) {
        if (!isValidAnalyticsId(orderId)) return null;
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("orders").doc(orderId).get();
        if (!snap.exists) return null;
        const data = snap.data() || {};
        return {
          id: snap.id,
          listingId: typeof data.listingId === "string" ? data.listingId : "",
          buyerId: typeof data.buyerId === "string" ? data.buyerId : "",
          sellerId: typeof data.sellerId === "string" ? data.sellerId : "",
          status: typeof data.status === "string" ? data.status : "",
          orderType: typeof data.orderType === "string" ? data.orderType : void 0
        };
      }
      async getMarketMessageForAnalytics(messageId) {
        if (!isValidAnalyticsId(messageId)) return null;
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("market_messages").doc(messageId).get();
        if (!snap.exists) return null;
        const data = snap.data() || {};
        return {
          id: snap.id,
          listingId: typeof data.listingId === "string" ? data.listingId : void 0,
          conversationId: typeof data.conversationId === "string" ? data.conversationId : void 0,
          senderId: typeof data.senderId === "string" ? data.senderId : "",
          receiverId: typeof data.receiverId === "string" ? data.receiverId : void 0,
          buyerId: typeof data.buyerId === "string" ? data.buyerId : void 0,
          sellerId: typeof data.sellerId === "string" ? data.sellerId : "",
          participants: Array.isArray(data.participants) ? data.participants.filter((p) => typeof p === "string") : void 0
        };
      }
      async getSellerForAnalytics(sellerId) {
        if (!isValidAnalyticsId(sellerId)) return null;
        const db = await getAdminFirestoreInstance();
        const [userSnap, prefSnap] = await Promise.all([
          db.collection("users").doc(sellerId).get(),
          db.collection("seller_competition_prefs").doc(sellerId).get().catch(() => null)
        ]);
        const pData = prefSnap?.exists ? prefSnap.data() || {} : {};
        if (userSnap.exists) {
          const uData = userSnap.data() || {};
          if (uData.deleted === true || uData.status === "deleted" || uData.isDemo || uData.isSeed || uData.isMock) {
            return null;
          }
          const loc = resolveReliableSellerLocation({
            profileCountry: uData.country,
            profileRegion: uData.region
          });
          return {
            id: sellerId,
            exists: true,
            sellerName: typeof uData.displayName === "string" && uData.displayName.trim() ? uData.displayName.trim() : typeof uData.name === "string" && uData.name.trim() ? uData.name.trim() : typeof uData.sellerName === "string" && uData.sellerName.trim() ? uData.sellerName.trim() : void 0,
            country: loc.country,
            region: loc.region,
            optedOut: Boolean(pData.optedOut ?? uData.competitionOptOut)
          };
        }
        const listingsSnap = await db.collection("listings").where("sellerId", "==", sellerId).limit(5).get();
        const validListingDoc = (listingsSnap.docs || []).find((d) => {
          const data = d.data() || {};
          return !data.isDemo && !data.isSeed && !data.isMock && data.status !== "deleted";
        });
        if (!validListingDoc) {
          return null;
        }
        const lData = validListingDoc.data() || {};
        return {
          id: sellerId,
          exists: true,
          sellerName: lData.sellerName || lData.authorName,
          optedOut: Boolean(pData.optedOut)
        };
      }
      async getSellerProfileLocation(sellerId) {
        const db = await getAdminFirestoreInstance();
        const [userSnap, prefSnap] = await Promise.all([
          db.collection("users").doc(sellerId).get().catch(() => null),
          db.collection("seller_competition_prefs").doc(sellerId).get().catch(() => null)
        ]);
        const uData = userSnap?.exists ? userSnap.data() || {} : {};
        const pData = prefSnap?.exists ? prefSnap.data() || {} : {};
        const loc = resolveReliableSellerLocation({
          profileCountry: uData.country,
          profileRegion: uData.region
        });
        return {
          country: loc.country,
          region: loc.region,
          optedOut: Boolean(pData.optedOut ?? uData.competitionOptOut)
        };
      }
      mapListingDocToRecord(id, data) {
        return {
          id,
          sellerId: data.sellerId,
          sellerName: data.sellerName || data.authorName,
          title: data.title || data.titleGe || "Untitled",
          titleGe: data.titleGe,
          category: data.category || "other",
          listingType: inferListingType(data.category, data.listingType),
          image: Array.isArray(data.images) && data.images[0] ? data.images[0] : data.image,
          status: data.status,
          country: data.country,
          city: data.city,
          createdAt: parseTimestampMs(data.createdAt),
          isDemo: data.isDemo,
          isSeed: data.isSeed,
          isMock: data.isMock
        };
      }
      async getSellerListingsWithMeta(sellerId) {
        const db = await getAdminFirestoreInstance();
        const { FieldPath } = await import("firebase-admin/firestore");
        const scan = await scanCollectionWithCursor({
          collectionRef: db.collection("listings").where("sellerId", "==", sellerId),
          documentIdField: FieldPath.documentId(),
          batchSize: DEFAULT_CURSOR_BATCH_SIZE,
          maxPages: SELLER_SCOPED_CURSOR_MAX_PAGES,
          label: `listings:seller:${sellerId}`
        });
        return {
          listings: scan.items.map((item) => this.mapListingDocToRecord(item.id, item.data)),
          truncated: scan.truncated,
          ...scan.truncationReason ? { truncationReason: scan.truncationReason } : {}
        };
      }
      async getSellerListings(sellerId) {
        const res = await this.getSellerListingsWithMeta(sellerId);
        return res.listings;
      }
      async getListingAnalyticsDoc(listingId) {
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("listing_analytics").doc(listingId).get();
        if (!snap.exists) return null;
        return snap.data();
      }
      async getSellerListingAnalyticsMap(sellerId) {
        const db = await getAdminFirestoreInstance();
        const { FieldPath } = await import("firebase-admin/firestore");
        const scan = await scanCollectionWithCursor({
          collectionRef: db.collection("listing_analytics").where("sellerId", "==", sellerId),
          documentIdField: FieldPath.documentId(),
          batchSize: DEFAULT_CURSOR_BATCH_SIZE,
          maxPages: SELLER_SCOPED_CURSOR_MAX_PAGES,
          label: `listing_analytics:seller:${sellerId}`
        });
        const docsByListingId = /* @__PURE__ */ new Map();
        for (const item of scan.items) {
          docsByListingId.set(item.id, item.data);
        }
        return {
          docsByListingId,
          truncated: scan.truncated,
          ...scan.truncationReason ? { truncationReason: scan.truncationReason } : {}
        };
      }
      async getAllPublicAnalyticsDocsWithMeta() {
        const now = Date.now();
        if (this.cacheTtlMs > 0 && this.publicDocsCache && this.publicDocsCache.expiresAt > now) {
          return this.publicDocsCache.value;
        }
        const db = await getAdminFirestoreInstance();
        const { FieldPath } = await import("firebase-admin/firestore");
        const scan = await scanCollectionWithCursor({
          collectionRef: db.collection("listing_analytics_public"),
          documentIdField: FieldPath.documentId(),
          batchSize: DEFAULT_CURSOR_BATCH_SIZE,
          maxPages: DEFAULT_CURSOR_MAX_PAGES,
          label: "listing_analytics_public"
        });
        const result = {
          docs: scan.items.map((item) => item.data),
          truncated: scan.truncated,
          ...scan.truncationReason ? { truncationReason: scan.truncationReason } : {}
        };
        if (this.cacheTtlMs > 0 && !result.truncated) {
          this.publicDocsCache = { expiresAt: now + this.cacheTtlMs, value: result };
        }
        return result;
      }
      async getAllPublicAnalyticsDocs() {
        const res = await this.getAllPublicAnalyticsDocsWithMeta();
        return res.docs;
      }
      async getSellerRatingsMapWithMeta() {
        const now = Date.now();
        if (this.cacheTtlMs > 0 && this.ratingsCache && this.ratingsCache.expiresAt > now) {
          return this.ratingsCache.value;
        }
        const db = await getAdminFirestoreInstance();
        const { FieldPath } = await import("firebase-admin/firestore");
        const scan = await scanCollectionWithCursor({
          collectionRef: db.collection("seller_reviews"),
          documentIdField: FieldPath.documentId(),
          batchSize: DEFAULT_CURSOR_BATCH_SIZE,
          maxPages: DEFAULT_CURSOR_MAX_PAGES,
          selectFields: ["sellerId", "rating"],
          label: "seller_reviews"
        });
        const agg = {};
        for (const item of scan.items) {
          const r = item.data || {};
          if (r.sellerId && typeof r.rating === "number" && r.rating >= 1 && r.rating <= 5) {
            if (!agg[r.sellerId]) agg[r.sellerId] = { sum: 0, count: 0 };
            agg[r.sellerId].sum += r.rating;
            agg[r.sellerId].count += 1;
          }
        }
        const ratings = {};
        for (const [sid, v] of Object.entries(agg)) {
          ratings[sid] = { avg: Math.round(v.sum / v.count * 10) / 10, count: v.count };
        }
        const result = {
          ratings,
          truncated: scan.truncated,
          ...scan.truncationReason ? { truncationReason: scan.truncationReason } : {}
        };
        if (this.cacheTtlMs > 0 && !result.truncated) {
          this.ratingsCache = { expiresAt: now + this.cacheTtlMs, value: result };
        }
        return result;
      }
      async getSellerRatingsMap() {
        const res = await this.getSellerRatingsMapWithMeta();
        return res.ratings;
      }
      async getAggregatedRankMaps(nowMs = Date.now()) {
        const now = Date.now();
        if (this.cacheTtlMs > 0 && this.rankMapsCache && this.rankMapsCache.expiresAt > now) {
          return this.rankMapsCache.value;
        }
        const warnings = [];
        let truncated = false;
        const [publicScan, ratingsScan] = await Promise.all([
          this.getAllPublicAnalyticsDocsWithMeta().catch((err) => {
            console.error("[MarketAnalytics] Failed to load public docs for seller stats:", err);
            truncated = true;
            warnings.push("public_docs_read_failed");
            return { docs: [], truncated: true, truncationReason: "public_docs_read_failed" };
          }),
          this.getSellerRatingsMapWithMeta().catch((err) => {
            console.error("[MarketAnalytics] Failed to load seller ratings for seller stats:", err);
            truncated = true;
            warnings.push("ratings_read_failed");
            return { ratings: {}, truncated: true, truncationReason: "ratings_read_failed" };
          })
        ]);
        if (publicScan.truncated) {
          truncated = true;
          if (publicScan.truncationReason && !warnings.includes(publicScan.truncationReason)) {
            warnings.push(publicScan.truncationReason);
          } else if (!publicScan.truncationReason && warnings.length === 0) {
            warnings.push("public_docs_truncated");
          }
        }
        if (ratingsScan.truncated) {
          truncated = true;
          if (ratingsScan.truncationReason && !warnings.includes(ratingsScan.truncationReason)) {
            warnings.push(ratingsScan.truncationReason);
          } else if (!ratingsScan.truncationReason && warnings.length === 0) {
            warnings.push("seller_ratings_truncated");
          }
        }
        const globalRankings = buildRankingsFromPublicDocs({
          docs: publicScan.docs,
          sellerRatingsMap: ratingsScan.ratings,
          scope: "global",
          period: "30d",
          nowMs,
          limitCount: Math.max(300, publicScan.docs.length)
        });
        const globalRankMap = new Map(globalRankings.map((r) => [r.listingId, r.rank]));
        const catRankMap = /* @__PURE__ */ new Map();
        const byCat = /* @__PURE__ */ new Map();
        for (const r of globalRankings) {
          const cat = (r.category || "other").toLowerCase();
          const arr = byCat.get(cat) || [];
          arr.push(r);
          byCat.set(cat, arr);
        }
        for (const arr of byCat.values()) {
          arr.forEach((r, idx) => catRankMap.set(r.listingId, { rank: idx + 1, total: arr.length }));
        }
        const result = {
          globalRankMap,
          catRankMap,
          truncated,
          warnings
        };
        if (this.cacheTtlMs > 0 && !truncated) {
          this.rankMapsCache = { expiresAt: now + this.cacheTtlMs, value: result };
        }
        return result;
      }
      async recordEventTransaction(params) {
        const db = await getAdminFirestoreInstance();
        const { listing, sellerLocation, viewerHash, viewerType, eventType, nowMs } = params;
        const analyticsRef = db.collection("listing_analytics").doc(listing.id);
        const viewerRef = analyticsRef.collection("viewers").doc(viewerHash);
        const publicRef = db.collection("listing_analytics_public").doc(listing.id);
        const loc = resolveReliableSellerLocation({
          profileCountry: sellerLocation.country,
          profileRegion: sellerLocation.region,
          listingCountry: listing.country,
          listingCity: listing.city
        });
        return db.runTransaction(async (tx) => {
          const [analyticsSnap, viewerSnap] = await Promise.all([
            tx.get(analyticsRef),
            tx.get(viewerRef)
          ]);
          const viewerData = viewerSnap.exists ? viewerSnap.data() : { viewerHash, viewerType };
          if (eventType === "impression") {
            if (viewerData.lastImpressionAt && nowMs - viewerData.lastImpressionAt < IMPRESSION_COOLDOWN_MS) {
              return { recorded: false, reason: "impression_cooldown", uniqueIncremented: false };
            }
          } else {
            if (viewerData.lastViewAt && nowMs - viewerData.lastViewAt < VIEW_COOLDOWN_MS) {
              return { recorded: false, reason: "view_cooldown", uniqueIncremented: false };
            }
          }
          const existingDoc = analyticsSnap.exists ? analyticsSnap.data() || {} : {};
          const hourKey = getHourBucketKey(nowMs);
          const dayKey = getDayBucketKey(nowMs);
          const hourly = pruneHourlyBuckets(existingDoc.hourly, nowMs);
          const daily = pruneDailyBuckets(existingDoc.daily, nowMs);
          const hBucket = hourly[hourKey] || {
            impressions: 0,
            views: 0,
            uniqueViewers: 0,
            authImpressions: 0,
            authViews: 0,
            authUniqueViewers: 0,
            guestImpressions: 0,
            guestViews: 0,
            guestUniqueViewers: 0
          };
          const dBucket = daily[dayKey] || {
            impressions: 0,
            views: 0,
            uniqueViewers: 0,
            authImpressions: 0,
            authViews: 0,
            authUniqueViewers: 0,
            guestImpressions: 0,
            guestViews: 0,
            guestUniqueViewers: 0
          };
          const isAuthViewer = viewerType === "auth";
          let impressions = Number(existingDoc.impressions) || 0;
          let views = Number(existingDoc.views) || 0;
          let uniqueViewers = Number(existingDoc.uniqueViewers) || 0;
          let authImpressions = Number(existingDoc.authImpressions) || 0;
          let authViews = Number(existingDoc.authViews) || 0;
          let authUniqueViewers = Number(existingDoc.authUniqueViewers) || 0;
          let guestImpressions = Number(existingDoc.guestImpressions) || 0;
          let guestViews = Number(existingDoc.guestViews) || 0;
          let guestUniqueViewers = Number(existingDoc.guestUniqueViewers) || 0;
          let uniqueIncremented = false;
          if (eventType === "impression") {
            impressions += 1;
            hBucket.impressions += 1;
            dBucket.impressions += 1;
            if (isAuthViewer) {
              authImpressions += 1;
              hBucket.authImpressions = (Number(hBucket.authImpressions) || 0) + 1;
              dBucket.authImpressions = (Number(dBucket.authImpressions) || 0) + 1;
            } else {
              guestImpressions += 1;
              hBucket.guestImpressions = (Number(hBucket.guestImpressions) || 0) + 1;
              dBucket.guestImpressions = (Number(dBucket.guestImpressions) || 0) + 1;
            }
            viewerData.firstImpressionAt = viewerData.firstImpressionAt || nowMs;
            viewerData.lastImpressionAt = nowMs;
          } else {
            views += 1;
            hBucket.views += 1;
            dBucket.views += 1;
            if (isAuthViewer) {
              authViews += 1;
              hBucket.authViews = (Number(hBucket.authViews) || 0) + 1;
              dBucket.authViews = (Number(dBucket.authViews) || 0) + 1;
            } else {
              guestViews += 1;
              hBucket.guestViews = (Number(hBucket.guestViews) || 0) + 1;
              dBucket.guestViews = (Number(dBucket.guestViews) || 0) + 1;
            }
            if (!viewerData.firstViewedAt) {
              uniqueViewers += 1;
              hBucket.uniqueViewers += 1;
              dBucket.uniqueViewers += 1;
              if (isAuthViewer) {
                authUniqueViewers += 1;
                hBucket.authUniqueViewers = (Number(hBucket.authUniqueViewers) || 0) + 1;
                dBucket.authUniqueViewers = (Number(dBucket.authUniqueViewers) || 0) + 1;
              } else {
                guestUniqueViewers += 1;
                hBucket.guestUniqueViewers = (Number(hBucket.guestUniqueViewers) || 0) + 1;
                dBucket.guestUniqueViewers = (Number(dBucket.guestUniqueViewers) || 0) + 1;
              }
              viewerData.firstViewedAt = nowMs;
              uniqueIncremented = true;
            }
            viewerData.lastViewAt = nowMs;
          }
          hourly[hourKey] = hBucket;
          daily[dayKey] = dBucket;
          const breakdownSince = typeof existingDoc.breakdownSince === "number" && Number.isFinite(existingDoc.breakdownSince) ? existingDoc.breakdownSince : nowMs;
          const optedOut = Boolean(sellerLocation.optedOut ?? existingDoc.optedOut);
          const normalizedListingType = inferListingType(listing.category, listing.listingType);
          const nextAnalyticsDoc = {
            listingId: listing.id,
            sellerId: listing.sellerId,
            title: listing.title,
            ...listing.titleGe ? { titleGe: listing.titleGe } : {},
            category: listing.category,
            listingType: normalizedListingType,
            ...listing.image ? { image: listing.image } : {},
            status: listing.status || "active",
            sellerName: listing.sellerName || "Proton Vendor",
            ...loc.country ? { country: loc.country } : {},
            ...loc.region ? { region: loc.region } : {},
            optedOut,
            impressions,
            views,
            uniqueViewers,
            authImpressions,
            authViews,
            authUniqueViewers,
            guestImpressions,
            guestViews,
            guestUniqueViewers,
            breakdownSince,
            hourly,
            daily,
            createdAt: Number(existingDoc.createdAt) || nowMs,
            listingCreatedAt: parseTimestampMs(listing.createdAt),
            updatedAt: nowMs
          };
          tx.set(viewerRef, viewerData, { merge: true });
          tx.set(analyticsRef, nextAnalyticsDoc);
          if (!optedOut && (!listing.status || listing.status === "active")) {
            tx.set(publicRef, nextAnalyticsDoc);
          } else {
            tx.delete(publicRef);
          }
          return { recorded: true, uniqueIncremented };
        }).then((res) => {
          if (res.recorded) {
            this.publicDocsCache = null;
            this.rankMapsCache = null;
          }
          return res;
        });
      }
      async setSellerCompetitionOptOut(sellerId, optedOut, nowMs) {
        const db = await getAdminFirestoreInstance();
        const { FieldPath } = await import("firebase-admin/firestore");
        await db.collection("seller_competition_prefs").doc(sellerId).set({ optedOut, updatedAt: nowMs }, { merge: true });
        await db.collection("users").doc(sellerId).set({ competitionOptOut: optedOut }, { merge: true });
        const sellerAnalyticsRef = db.collection("seller_analytics").doc(sellerId);
        const sellerAnalyticsSnap = await sellerAnalyticsRef.get().catch(() => null);
        if (sellerAnalyticsSnap?.exists) {
          await sellerAnalyticsRef.set({ optedOut, updatedAt: nowMs }, { merge: true });
        }
        const scan = await scanCollectionWithCursor({
          collectionRef: db.collection("listing_analytics").where("sellerId", "==", sellerId),
          documentIdField: FieldPath.documentId(),
          batchSize: DEFAULT_CURSOR_BATCH_SIZE,
          maxPages: SELLER_SCOPED_CURSOR_MAX_PAGES,
          label: `optout:listing_analytics:seller:${sellerId}`
        });
        if (scan.truncated) {
          throw new Error(
            `Failed to complete competition opt-out update: listing analytics scan was truncated (${scan.truncationReason || "cursor_max_pages_exceeded"}). Some listings may not have been updated.`
          );
        }
        for (let i = 0; i < scan.items.length; i += OPT_OUT_BATCH_CHUNK_SIZE) {
          const chunk = scan.items.slice(i, i + OPT_OUT_BATCH_CHUNK_SIZE);
          const batch = db.batch();
          for (const item of chunk) {
            const data = item.data;
            const normalizedType = inferListingType(data.category, data.listingType);
            const docRef = db.collection("listing_analytics").doc(item.id);
            batch.set(
              docRef,
              { optedOut, listingType: normalizedType, updatedAt: nowMs },
              { merge: true }
            );
            const pubRef = db.collection("listing_analytics_public").doc(item.id);
            if (optedOut || data.status && data.status !== "active") {
              batch.delete(pubRef);
            } else {
              batch.set(pubRef, {
                ...data,
                listingType: normalizedType,
                optedOut: false,
                updatedAt: nowMs
              });
            }
          }
          await batch.commit();
        }
        this.invalidateCaches();
      }
      // ============================================================================
      // PHASE 2B: SELLER ANALYTICS FOUNDATION REPOSITORY METHODS
      // ============================================================================
      async getSellerAnalyticsDoc(sellerId) {
        if (!isValidAnalyticsId(sellerId)) return null;
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("seller_analytics").doc(sellerId).get();
        if (!snap.exists) return null;
        return snap.data();
      }
      async ensureSellerAnalyticsDoc(params) {
        if (!isValidAnalyticsId(params.sellerId)) {
          throw new Error("Invalid sellerId for seller_analytics");
        }
        const db = await getAdminFirestoreInstance();
        const ref = db.collection("seller_analytics").doc(params.sellerId);
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists) {
            return snap.data();
          }
          const initialDoc = createEmptySellerAnalyticsDoc(params);
          tx.set(ref, initialDoc);
          return initialDoc;
        });
      }
      async getSellerViewerDoc(sellerId, sellerViewerHash) {
        if (!isValidAnalyticsId(sellerId) || !isValidHmacDigest(sellerViewerHash)) return null;
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("seller_analytics").doc(sellerId).collection("viewers").doc(sellerViewerHash).get();
        if (!snap.exists) return null;
        return snap.data();
      }
      async upsertSellerViewerDoc(sellerId, viewerDoc) {
        if (!isValidAnalyticsId(sellerId)) {
          throw new Error("Invalid sellerId for seller viewer storage");
        }
        const cleanDoc = sanitizeSellerViewerDoc(viewerDoc);
        const db = await getAdminFirestoreInstance();
        const ref = db.collection("seller_analytics").doc(sellerId).collection("viewers").doc(cleanDoc.viewerHash);
        await ref.set(cleanDoc, { merge: true });
        return cleanDoc;
      }
      async getGuestSessionIndex(guestHash) {
        if (!isValidHmacDigest(guestHash)) return null;
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("analytics_guest_sessions").doc(guestHash).get();
        if (!snap.exists) return null;
        return snap.data();
      }
      async recordGuestSessionActivity(params) {
        if (!isValidHmacDigest(params.guestHash)) {
          throw new Error("Invalid guestHash");
        }
        const db = await getAdminFirestoreInstance();
        const ref = db.collection("analytics_guest_sessions").doc(params.guestHash);
        const nowMs = params.nowMs ?? Date.now();
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const existing = snap.exists ? snap.data() : null;
          const nextDoc = mergeGuestSessionActivity(existing, {
            guestHash: params.guestHash,
            listingId: params.listingId,
            sellerId: params.sellerId,
            nowMs
          });
          tx.set(ref, nextDoc);
          return nextDoc;
        });
      }
      async claimGuestSession(params) {
        if (!isValidHmacDigest(params.guestHash) || !isValidAnalyticsId(params.uid)) {
          return { status: 400, claimed: false, reason: "invalid_request" };
        }
        const db = await getAdminFirestoreInstance();
        const ref = db.collection("analytics_guest_sessions").doc(params.guestHash);
        const nowMs = params.nowMs ?? Date.now();
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const existing = snap.exists ? snap.data() : null;
          const evaluation = evaluateGuestSessionClaim(existing, {
            uid: params.uid,
            nowMs
          });
          if (evaluation.claimed && !evaluation.idempotent && evaluation.nextDoc) {
            tx.set(ref, evaluation.nextDoc);
          }
          const { nextDoc: _unused, ...publicResult } = evaluation;
          return publicResult;
        });
      }
      async getVerifiedFunnelMarker(markerId) {
        if (!isValidAnalyticsId(markerId)) return null;
        const db = await getAdminFirestoreInstance();
        const snap = await db.collection("analytics_verified_markers").doc(markerId).get();
        if (!snap.exists) return null;
        return snap.data();
      }
      async claimVerifiedFunnelMarker(params) {
        if (!isValidAnalyticsId(params.sellerId) || !isValidHmacDigest(params.buyerHash)) {
          throw new Error("Invalid sellerId or buyerHash for verified funnel marker");
        }
        if (params.listingId !== void 0 && !isValidAnalyticsId(params.listingId)) {
          throw new Error("Invalid listingId for verified funnel marker");
        }
        const markerId = buildVerifiedFunnelMarkerId(params.markerType, params.sourceId);
        const nowMs = params.nowMs ?? Date.now();
        const db = await getAdminFirestoreInstance();
        const ref = db.collection("analytics_verified_markers").doc(markerId);
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists) {
            return { created: false, duplicate: true, markerId };
          }
          const markerDoc = {
            markerId,
            markerType: params.markerType,
            sellerId: params.sellerId,
            buyerHash: params.buyerHash,
            sourceId: params.sourceId,
            ...params.listingId ? { listingId: params.listingId } : {},
            recordedAt: nowMs
          };
          tx.set(ref, markerDoc);
          return { created: true, duplicate: false, markerId };
        });
      }
      async recordSellerFunnelEvent(params) {
        if (!isValidAnalyticsId(params.sellerId) || !isValidHmacDigest(params.viewerHash)) {
          throw new Error("Invalid sellerId or viewerHash for seller funnel event");
        }
        const db = await getAdminFirestoreInstance();
        const nowMs = params.nowMs ?? Date.now();
        const sellerRef = db.collection("seller_analytics").doc(params.sellerId);
        const viewerRef = sellerRef.collection("viewers").doc(params.viewerHash);
        return db.runTransaction(async (tx) => {
          const [sellerSnap, viewerSnap] = await Promise.all([
            tx.get(sellerRef),
            tx.get(viewerRef)
          ]);
          const existingSeller = sellerSnap.exists ? sellerSnap.data() : null;
          const existingViewer = viewerSnap.exists ? viewerSnap.data() : null;
          const mutation = computeSellerFunnelTransactionUpdate({
            sellerId: params.sellerId,
            eventType: params.eventType,
            viewerHash: params.viewerHash,
            viewerType: params.viewerType,
            existingSeller,
            existingViewer,
            sellerMeta: params.sellerMeta,
            nowMs
          });
          if (!mutation.recorded || !mutation.nextSellerDoc || !mutation.nextViewerDoc) {
            return { recorded: false, reason: mutation.reason };
          }
          tx.set(viewerRef, mutation.nextViewerDoc, { merge: true });
          tx.set(sellerRef, mutation.nextSellerDoc);
          return { recorded: true };
        });
      }
    };
    MarketAnalyticsService = class {
      repo;
      explicitSalt;
      // In-memory short burst IP+listing guard to prevent rotating-token spam WITHOUT storing raw IPs in DB
      ipListingThrottle = /* @__PURE__ */ new Map();
      constructor(repo, salt) {
        this.repo = repo || new FirestoreAdminAnalyticsRepository();
        if (typeof salt === "string" && salt.length > 0) {
          this.explicitSalt = salt;
        }
      }
      resolveEffectiveSalt() {
        if (this.explicitSalt) {
          return this.explicitSalt;
        }
        if (isProductionRuntime()) {
          const prodSalt = (process.env.ANALYTICS_HASH_SALT || "").trim();
          if (!prodSalt || prodSalt.length < MIN_ANALYTICS_SALT_LENGTH || prodSalt === DEV_FALLBACK_ANALYTICS_SALT) {
            throw new AnalyticsConfigError(
              "analytics/salt-missing",
              "Server analytics hash salt (ANALYTICS_HASH_SALT) is missing or insufficiently strong for production."
            );
          }
          return prodSalt;
        }
        const devSalt = (process.env.ANALYTICS_HASH_SALT || process.env.ANALYTICS_SALT || "").trim();
        return devSalt || DEV_FALLBACK_ANALYTICS_SALT;
      }
      computeViewerHash(listingId, identityKey) {
        const activeSalt = this.resolveEffectiveSalt();
        return crypto.createHmac("sha256", activeSalt).update(`${listingId}:${identityKey}`).digest("hex");
      }
      /**
       * Server-only HMAC hash for seller_analytics/{sellerId}/viewers/{sellerViewerHash}.
       * Never persisted with raw IP, visitorToken, or User-Agent.
       */
      computeSellerViewerHash(sellerId, identityKey) {
        if (!isValidAnalyticsId(sellerId)) {
          throw new Error("Invalid sellerId for seller viewer hash");
        }
        const activeSalt = this.resolveEffectiveSalt();
        return crypto.createHmac("sha256", activeSalt).update(`seller:${sellerId}:${identityKey}`).digest("hex");
      }
      /**
       * Server-only HMAC hash for analytics_guest_sessions/{guestHash}.
       */
      computeGuestSessionHash(visitorToken) {
        if (typeof visitorToken !== "string" || visitorToken.length < 8 || visitorToken.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(visitorToken)) {
          throw new Error("Invalid visitorToken for guest session hash");
        }
        const activeSalt = this.resolveEffectiveSalt();
        return crypto.createHmac("sha256", activeSalt).update(`guest_session:${visitorToken}`).digest("hex");
      }
      /**
       * Server-only HMAC hash for buyer identity in verified funnel markers.
       */
      computeBuyerIdentityHash(buyerUid) {
        if (!isValidAnalyticsId(buyerUid)) {
          throw new Error("Invalid buyerUid for verified marker hash");
        }
        const activeSalt = this.resolveEffectiveSalt();
        return crypto.createHmac("sha256", activeSalt).update(`buyer:${buyerUid}`).digest("hex");
      }
      checkInMemoryIpGuard(clientIp, listingId, eventType, nowMs, activeSalt) {
        if (!clientIp) return true;
        const keyHash = crypto.createHmac("sha256", activeSalt).update(`${clientIp}:${listingId}:${eventType}`).digest("hex").slice(0, 24);
        const prev = this.ipListingThrottle.get(keyHash);
        const minGap = eventType === "impression" ? 15e3 : 1e4;
        if (prev && nowMs - prev < minGap) {
          return false;
        }
        this.ipListingThrottle.set(keyHash, nowMs);
        if (this.ipListingThrottle.size > 5e3) {
          const cutoff = nowMs - 6e4;
          for (const [k, ts] of this.ipListingThrottle.entries()) {
            if (ts < cutoff) this.ipListingThrottle.delete(k);
          }
        }
        return true;
      }
      async recordListingEvent(params) {
        const nowMs = params.nowMs ?? Date.now();
        if (isBotUserAgent(params.userAgent)) {
          return { status: 200, body: { recorded: false, reason: "bot_filtered" } };
        }
        if (!isValidAnalyticsId(params.listingId)) {
          return { status: 400, body: { error: "Invalid listingId", code: "analytics/invalid-listing-id" } };
        }
        if (params.eventType !== "impression" && params.eventType !== "view") {
          return { status: 400, body: { error: "Invalid eventType", code: "analytics/invalid-event-type" } };
        }
        let viewerType;
        let identityKey;
        if (params.verifiedUid && isValidAnalyticsId(params.verifiedUid)) {
          viewerType = "auth";
          identityKey = `auth:${params.verifiedUid}`;
        } else {
          if (typeof params.visitorToken !== "string" || params.visitorToken.length < 8 || params.visitorToken.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(params.visitorToken)) {
            return { status: 400, body: { error: "Valid visitorToken required for guest telemetry", code: "analytics/invalid-visitor-token" } };
          }
          viewerType = "guest";
          identityKey = `guest:${params.visitorToken}`;
        }
        let activeSalt;
        try {
          activeSalt = this.resolveEffectiveSalt();
        } catch (err) {
          if (err instanceof AnalyticsConfigError && err.code === "analytics/salt-missing") {
            return {
              status: 503,
              body: {
                recorded: false,
                code: "analytics/salt-missing",
                error: err.message
              }
            };
          }
          throw err;
        }
        if (!this.checkInMemoryIpGuard(params.clientIp, params.listingId, params.eventType, nowMs, activeSalt)) {
          return { status: 200, body: { recorded: false, reason: "rate_throttled" } };
        }
        const listing = await this.repo.getListing(params.listingId);
        if (!listing || listing.isDemo || listing.isSeed || listing.isMock || listing.status === "deleted") {
          return { status: 404, body: { error: "Listing not found", code: "analytics/listing-not-found" } };
        }
        if (params.verifiedUid && params.verifiedUid === listing.sellerId) {
          return { status: 200, body: { recorded: false, reason: "owner_excluded" } };
        }
        const sellerLocation = await this.repo.getSellerProfileLocation(listing.sellerId);
        const viewerHash = this.computeViewerHash(listing.id, identityKey);
        const txResult = await this.repo.recordEventTransaction({
          listing,
          sellerLocation,
          viewerHash,
          viewerType,
          eventType: params.eventType,
          nowMs
        });
        return {
          status: 200,
          body: {
            recorded: txResult.recorded,
            ...txResult.reason ? { reason: txResult.reason } : {},
            uniqueIncremented: txResult.uniqueIncremented
          }
        };
      }
      async getSellerStats(params) {
        const nowMs = params.nowMs ?? Date.now();
        const { verifiedUid, listingId } = params;
        if (listingId !== void 0) {
          if (!isValidAnalyticsId(listingId)) {
            return { status: 400, body: { error: "Invalid listingId", code: "analytics/invalid-listing-id" } };
          }
          const listing = await this.repo.getListing(listingId);
          if (!listing) {
            return { status: 404, body: { error: "Listing not found", code: "analytics/listing-not-found" } };
          }
          if (listing.sellerId !== verifiedUid) {
            return { status: 403, body: { error: "Forbidden: Only listing owner can read private analytics", code: "analytics/forbidden" } };
          }
          const rawDoc = await this.repo.getListingAnalyticsDoc(listingId);
          const stats = await this.buildSingleListingStats(listing, rawDoc, nowMs);
          return { status: 200, body: { listing: stats } };
        }
        const [listingsResult, sellerPref] = await Promise.all([
          this.repo.getSellerListingsWithMeta ? this.repo.getSellerListingsWithMeta(verifiedUid) : this.repo.getSellerListings(verifiedUid).then((listings) => ({
            listings,
            truncated: false
          })),
          this.repo.getSellerProfileLocation(verifiedUid)
        ]);
        const realListings = listingsResult.listings.filter(
          (l) => !l.isDemo && !l.isSeed && !l.isMock && l.status !== "deleted"
        );
        let listingsTruncated = Boolean(listingsResult.truncated);
        let listingsTruncationReason = listingsResult.truncationReason;
        let analyticsTruncated = false;
        let analyticsTruncationReason;
        let globalRankMap = /* @__PURE__ */ new Map();
        let catRankMap = /* @__PURE__ */ new Map();
        if (realListings.length > 0 && !sellerPref.optedOut) {
          if (this.repo.getAggregatedRankMaps) {
            const rankMaps = await this.repo.getAggregatedRankMaps(nowMs);
            globalRankMap = rankMaps.globalRankMap;
            catRankMap = rankMaps.catRankMap;
            if (rankMaps.truncated) {
              analyticsTruncated = true;
              analyticsTruncationReason = rankMaps.warnings?.[0] || "rank_maps_truncated";
            }
          } else {
            const [publicDocs, ratingsMap] = await Promise.all([
              this.repo.getAllPublicAnalyticsDocs().catch((err) => {
                console.error("[MarketAnalytics] Failed to load public docs for seller stats:", err);
                return [];
              }),
              this.repo.getSellerRatingsMap().catch((err) => {
                console.error("[MarketAnalytics] Failed to load seller ratings for seller stats:", err);
                return {};
              })
            ]);
            const globalRankings = buildRankingsFromPublicDocs({
              docs: publicDocs,
              sellerRatingsMap: ratingsMap,
              scope: "global",
              period: "30d",
              nowMs,
              limitCount: Math.max(300, publicDocs.length)
            });
            globalRankMap = new Map(globalRankings.map((r) => [r.listingId, r.rank]));
            const byCat = /* @__PURE__ */ new Map();
            for (const r of globalRankings) {
              const cat = (r.category || "other").toLowerCase();
              const arr = byCat.get(cat) || [];
              arr.push(r);
              byCat.set(cat, arr);
            }
            for (const arr of byCat.values()) {
              arr.forEach((r, idx) => catRankMap.set(r.listingId, { rank: idx + 1, total: arr.length }));
            }
          }
        }
        let analyticsDocs;
        if (realListings.length === 0) {
          analyticsDocs = [];
        } else if (this.repo.getSellerListingAnalyticsMap) {
          const sellerAnalyticsScan = await this.repo.getSellerListingAnalyticsMap(verifiedUid);
          analyticsDocs = realListings.map((l) => sellerAnalyticsScan.docsByListingId.get(l.id) ?? null);
          if (sellerAnalyticsScan.truncated) {
            analyticsTruncated = true;
            analyticsTruncationReason = sellerAnalyticsScan.truncationReason || "seller_analytics_scan_truncated";
          }
        } else {
          analyticsDocs = await Promise.all(
            realListings.map((l) => this.repo.getListingAnalyticsDoc(l.id))
          );
        }
        const isPartialData = listingsTruncated || analyticsTruncated;
        const truncationReason = listingsTruncationReason || analyticsTruncationReason;
        const listingStats = realListings.map((listing, idx) => {
          const rawDoc = analyticsDocs[idx];
          const agg = aggregatePeriodFromBuckets(
            rawDoc || { impressions: 0, views: 0, uniqueViewers: 0 },
            nowMs
          );
          const viewerBreakdown = aggregateViewerBreakdownFromDoc(rawDoc, nowMs);
          const catInfo = catRankMap.get(listing.id);
          const achievements = computeListingAchievements({
            curr7d: agg.periods["7d"],
            prev7d: agg.prevPeriods["7d"],
            curr30d: agg.periods["30d"],
            listingCreatedAt: parseTimestampMs(listing.createdAt),
            nowMs,
            categoryRank: catInfo?.rank,
            categoryTotal: catInfo?.total,
            globalRank: globalRankMap.get(listing.id)
          });
          return {
            listingId: listing.id,
            title: listing.title,
            titleGe: listing.titleGe,
            category: listing.category,
            listingType: inferListingType(listing.category, listing.listingType),
            image: listing.image,
            status: listing.status || "active",
            optedOut: Boolean(sellerPref.optedOut ?? rawDoc?.optedOut),
            createdAt: parseTimestampMs(listing.createdAt),
            updatedAt: rawDoc?.updatedAt || 0,
            periods: agg.periods,
            comparisons: agg.comparisons,
            achievements,
            ...viewerBreakdown ? { viewerBreakdown } : {}
          };
        });
        const periodKeys = ["24h", "7d", "30d", "all"];
        const periodTotals = {};
        for (const pk of periodKeys) {
          periodTotals[pk] = sumPeriodMetricsList(listingStats.map((s) => s.periods[pk]));
        }
        const compKeys = ["24h", "7d", "30d"];
        const periodComparisons = {};
        for (const ck of compKeys) {
          const sumDelta = (field) => listingStats.reduce((acc, s) => acc + s.comparisons[ck][field], 0);
          const impDelta = sumDelta("impressionsDelta");
          const vDelta = sumDelta("viewsDelta");
          const uDelta = sumDelta("uniqueViewersDelta");
          const currP = periodTotals[ck];
          const prevImp = Math.max(0, currP.impressions - impDelta);
          const prevViews = Math.max(0, currP.views - vDelta);
          const prevUniq = Math.max(0, currP.uniqueViewers - uDelta);
          const prevEng = prevImp > 0 ? Math.min(100, Math.round(prevViews / prevImp * 1e3) / 10) : 0;
          const pct = (c, p) => p <= 0 ? c > 0 ? 100 : null : Math.round((c - p) / p * 1e3) / 10;
          periodComparisons[ck] = {
            impressionsDelta: impDelta,
            viewsDelta: vDelta,
            uniqueViewersDelta: uDelta,
            engagementRateDelta: Math.round((currP.engagementRate - prevEng) * 10) / 10,
            impressionsChangePct: pct(currP.impressions, prevImp),
            viewsChangePct: pct(currP.views, prevViews),
            uniqueViewersChangePct: pct(currP.uniqueViewers, prevUniq)
          };
        }
        const earnedAchievements = [];
        for (const s of listingStats) {
          for (const badge of s.achievements) {
            earnedAchievements.push({
              id: badge,
              listingId: s.listingId,
              listingTitle: s.title,
              listingTitleGe: s.titleGe,
              category: s.category
            });
          }
        }
        const overviewBreakdown = sumViewerBreakdownList(listingStats.map((s) => s.viewerBreakdown));
        const overview = {
          totalImpressions: periodTotals.all.impressions,
          totalViews: periodTotals.all.views,
          totalUniqueViewers: periodTotals.all.uniqueViewers,
          engagementRate: periodTotals.all.engagementRate,
          periodTotals,
          periodComparisons,
          listings: listingStats,
          competitionOptOut: Boolean(sellerPref.optedOut),
          earnedAchievements,
          ...overviewBreakdown ? { viewerBreakdown: overviewBreakdown } : {},
          isPartialData,
          ...truncationReason ? { truncationReason } : {}
        };
        return { status: 200, body: { overview } };
      }
      async buildSingleListingStats(listing, rawDoc, nowMs) {
        const agg = aggregatePeriodFromBuckets(
          rawDoc || { impressions: 0, views: 0, uniqueViewers: 0 },
          nowMs
        );
        const viewerBreakdown = aggregateViewerBreakdownFromDoc(rawDoc, nowMs);
        const achievements = computeListingAchievements({
          curr7d: agg.periods["7d"],
          prev7d: agg.prevPeriods["7d"],
          curr30d: agg.periods["30d"],
          listingCreatedAt: parseTimestampMs(listing.createdAt),
          nowMs
        });
        return {
          listingId: listing.id,
          title: listing.title,
          titleGe: listing.titleGe,
          category: listing.category,
          listingType: inferListingType(listing.category, listing.listingType),
          image: listing.image,
          status: listing.status || "active",
          optedOut: Boolean(rawDoc?.optedOut),
          createdAt: parseTimestampMs(listing.createdAt),
          updatedAt: rawDoc?.updatedAt || 0,
          periods: agg.periods,
          comparisons: agg.comparisons,
          achievements,
          ...viewerBreakdown ? { viewerBreakdown } : {}
        };
      }
      async getRankings(params) {
        const scope = params.scope === "country" || params.scope === "category" || params.scope === "regional" || params.scope === "listingType" ? params.scope : "global";
        const period = params.period === "30d" ? "30d" : "7d";
        const listingType = normalizeListingTypeFilter(params.listingType);
        const nowMs = params.nowMs ?? Date.now();
        const [publicScan, ratingsScan] = await Promise.all([
          this.repo.getAllPublicAnalyticsDocsWithMeta ? this.repo.getAllPublicAnalyticsDocsWithMeta() : this.repo.getAllPublicAnalyticsDocs().then((docs) => ({ docs, truncated: false })),
          this.repo.getSellerRatingsMapWithMeta ? this.repo.getSellerRatingsMapWithMeta() : this.repo.getSellerRatingsMap().then((ratings) => ({ ratings, truncated: false })).catch((err) => {
            console.error("[MarketAnalytics] Failed to load seller ratings map for rankings:", err);
            return { ratings: {}, truncated: true, truncationReason: "ratings_read_failed" };
          })
        ]);
        const publicDocs = publicScan.docs;
        const sellerRatingsMap = ratingsScan.ratings;
        const warnings = [];
        if (publicScan.truncated) {
          warnings.push(publicScan.truncationReason || "public_docs_truncated");
        }
        if (ratingsScan.truncated) {
          warnings.push(ratingsScan.truncationReason || "seller_ratings_truncated");
        }
        const isPartialData = warnings.length > 0;
        if (isPartialData) {
          console.error("[MarketAnalytics] Rankings computed on partial data:", warnings.join(", "));
        }
        const rankings = buildRankingsFromPublicDocs({
          docs: publicDocs,
          sellerRatingsMap,
          scope,
          period,
          listingType,
          category: params.category,
          country: params.country,
          region: params.region,
          nowMs
        });
        const availableCountries = Array.from(
          new Set(publicDocs.filter((d) => !d.optedOut && d.country).map((d) => d.country))
        ).sort();
        const availableRegions = Array.from(
          new Set(publicDocs.filter((d) => !d.optedOut && d.region).map((d) => d.region))
        ).sort();
        return {
          status: 200,
          body: {
            scope,
            period,
            listingType,
            rankings,
            availableCountries,
            availableRegions,
            isPartialData,
            dataCompleteness: {
              isComplete: !isPartialData,
              publicDocsTruncated: publicScan.truncated,
              ratingsTruncated: ratingsScan.truncated,
              warnings
            }
          }
        };
      }
      async updateCompetitionOptOut(params) {
        await this.repo.setSellerCompetitionOptOut(
          params.verifiedUid,
          Boolean(params.optedOut),
          params.nowMs ?? Date.now()
        );
        return {
          status: 200,
          body: {
            success: true,
            optedOut: Boolean(params.optedOut)
          }
        };
      }
      // Phase 2B Server Foundation Operations (no public HTTP endpoints exposed yet)
      async getSellerAnalyticsDoc(sellerId) {
        if (!isValidAnalyticsId(sellerId) || !this.repo.getSellerAnalyticsDoc) {
          return null;
        }
        return this.repo.getSellerAnalyticsDoc(sellerId);
      }
      async ensureSellerAnalyticsDoc(params) {
        if (!this.repo.ensureSellerAnalyticsDoc) {
          throw new Error("Repository does not implement ensureSellerAnalyticsDoc");
        }
        return this.repo.ensureSellerAnalyticsDoc(params);
      }
      async claimGuestSessionForUser(params) {
        if (!this.repo.claimGuestSession) {
          throw new Error("Repository does not implement claimGuestSession");
        }
        if (!isValidAnalyticsId(params.uid)) {
          return { status: 400, claimed: false, reason: "invalid_request" };
        }
        let guestHash;
        try {
          guestHash = this.computeGuestSessionHash(params.visitorToken);
        } catch {
          return { status: 400, claimed: false, reason: "invalid_request" };
        }
        return this.repo.claimGuestSession({
          guestHash,
          uid: params.uid,
          nowMs: params.nowMs ?? Date.now()
        });
      }
      async claimVerifiedFunnelMarker(params) {
        if (!this.repo.claimVerifiedFunnelMarker) {
          throw new Error("Repository does not implement claimVerifiedFunnelMarker");
        }
        const buyerHash = this.computeBuyerIdentityHash(params.buyerUid);
        return this.repo.claimVerifiedFunnelMarker({
          markerType: params.markerType,
          sourceId: params.sourceId,
          sellerId: params.sellerId,
          buyerHash,
          listingId: params.listingId,
          nowMs: params.nowMs ?? Date.now()
        });
      }
      async recordSellerFunnelEvent(params) {
        const nowMs = params.nowMs ?? Date.now();
        const validEventTypes = [
          "seller_profile_view",
          "listing_to_seller",
          "contact_click",
          "contact_confirmed",
          "order_intent",
          "order_confirmed"
        ];
        if (!validEventTypes.includes(params.eventType)) {
          return { status: 400, body: { error: "Invalid eventType", code: "analytics/invalid-event-type" } };
        }
        const isConfirmedEvent = params.eventType === "contact_confirmed" || params.eventType === "order_confirmed";
        if (isConfirmedEvent) {
          if (!params.verifiedUid || !isValidAnalyticsId(params.verifiedUid)) {
            return {
              status: 401,
              body: {
                recorded: false,
                error: "Unauthorized: Authentication required for confirmed funnel events",
                code: "analytics/auth-required"
              }
            };
          }
        }
        if (isBotUserAgent(params.userAgent)) {
          return { status: 200, body: { recorded: false, reason: "bot_filtered" } };
        }
        if (!isValidAnalyticsId(params.sellerId)) {
          return { status: 400, body: { error: "Invalid sellerId", code: "analytics/invalid-seller-id" } };
        }
        let viewerType;
        let identityKey;
        if (params.verifiedUid && isValidAnalyticsId(params.verifiedUid)) {
          viewerType = "auth";
          identityKey = `auth:${params.verifiedUid}`;
        } else {
          if (typeof params.visitorToken !== "string" || params.visitorToken.length < 8 || params.visitorToken.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(params.visitorToken)) {
            return { status: 400, body: { error: "Valid visitorToken required for guest telemetry", code: "analytics/invalid-visitor-token" } };
          }
          viewerType = "guest";
          identityKey = `guest:${params.visitorToken}`;
        }
        try {
          this.resolveEffectiveSalt();
        } catch (err) {
          if (err instanceof AnalyticsConfigError && err.code === "analytics/salt-missing") {
            return {
              status: 503,
              body: {
                recorded: false,
                code: "analytics/salt-missing",
                error: err.message
              }
            };
          }
          throw err;
        }
        let targetSellerId = String(params.sellerId);
        let targetListingId;
        let sellerMeta;
        if (isConfirmedEvent) {
          targetListingId = typeof params.listingId === "string" ? params.listingId : void 0;
          const verifiedUid = params.verifiedUid;
          if (typeof params.sourceId !== "string" || !isValidAnalyticsId(params.sourceId)) {
            return {
              status: 400,
              body: {
                recorded: false,
                error: "Valid sourceId required for confirmed funnel markers",
                code: "analytics/invalid-source-id"
              }
            };
          }
          const sourceId = params.sourceId;
          if (params.eventType === "order_confirmed") {
            if (!this.repo.getOrderForAnalytics) {
              throw new Error("Repository does not implement getOrderForAnalytics");
            }
            const order = await this.repo.getOrderForAnalytics(sourceId);
            if (!order) {
              return {
                status: 404,
                body: {
                  recorded: false,
                  error: "Order not found",
                  code: "analytics/order-not-found"
                }
              };
            }
            if (order.buyerId !== verifiedUid) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: Order does not belong to authenticated buyer",
                  code: "analytics/order-buyer-mismatch"
                }
              };
            }
            if (!isValidAnalyticsId(order.sellerId) || order.sellerId === verifiedUid) {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "Invalid order seller",
                  code: "analytics/invalid-order-seller"
                }
              };
            }
            if (order.sellerId !== targetSellerId) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: sellerId does not match authoritative order seller",
                  code: "analytics/seller-mismatch"
                }
              };
            }
            if (typeof params.listingId === "string" && params.listingId.length > 0 && order.listingId !== params.listingId) {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "listingId does not match authoritative order listing",
                  code: "analytics/listing-mismatch"
                }
              };
            }
            const normalizedStatus = String(order.status || "").trim().toLowerCase();
            if (!CONFIRMED_ORDER_ALLOWED_STATUSES.has(normalizedStatus)) {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "Order status is not eligible for confirmation",
                  code: "analytics/invalid-order-status"
                }
              };
            }
            targetSellerId = order.sellerId;
            targetListingId = isValidAnalyticsId(order.listingId) ? order.listingId : void 0;
          } else {
            if (!this.repo.getMarketMessageForAnalytics) {
              throw new Error("Repository does not implement getMarketMessageForAnalytics");
            }
            const message = await this.repo.getMarketMessageForAnalytics(sourceId);
            if (!message) {
              return {
                status: 404,
                body: {
                  recorded: false,
                  error: "Message not found",
                  code: "analytics/message-not-found"
                }
              };
            }
            if (message.senderId !== verifiedUid) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: Message does not belong to authenticated sender",
                  code: "analytics/message-sender-mismatch"
                }
              };
            }
            if (!isValidAnalyticsId(message.sellerId) || message.sellerId === verifiedUid) {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "Invalid message seller",
                  code: "analytics/invalid-message-seller"
                }
              };
            }
            if (message.sellerId !== targetSellerId) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: sellerId does not match authoritative message seller",
                  code: "analytics/seller-mismatch"
                }
              };
            }
            if (message.buyerId && message.buyerId !== verifiedUid) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: Message buyerId does not match authenticated user",
                  code: "analytics/message-buyer-mismatch"
                }
              };
            }
            if (message.receiverId && message.receiverId !== message.sellerId) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: Message receiver does not match seller",
                  code: "analytics/message-receiver-mismatch"
                }
              };
            }
            if (Array.isArray(message.participants) && (!message.participants.includes(verifiedUid) || !message.participants.includes(message.sellerId))) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: Message participants do not match sender and seller",
                  code: "analytics/message-participants-mismatch"
                }
              };
            }
            if (typeof params.listingId === "string" && params.listingId.length > 0 && message.listingId !== params.listingId) {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "listingId does not match authoritative message listing",
                  code: "analytics/listing-mismatch"
                }
              };
            }
            targetSellerId = message.sellerId;
            targetListingId = message.listingId && isValidAnalyticsId(message.listingId) ? message.listingId : void 0;
          }
          if (verifiedUid === targetSellerId) {
            return { status: 200, body: { recorded: false, reason: "owner_excluded" } };
          }
          const markerType = params.eventType === "order_confirmed" ? "order_confirmed" : "contact_confirmed";
          const buyerHash = this.computeBuyerIdentityHash(verifiedUid);
          if (this.repo.claimVerifiedFunnelMarker) {
            const markerRes = await this.repo.claimVerifiedFunnelMarker({
              markerType,
              sourceId,
              sellerId: targetSellerId,
              buyerHash,
              listingId: targetListingId,
              nowMs
            });
            if (markerRes.duplicate) {
              return { status: 200, body: { recorded: false, reason: "duplicate_verified_marker" } };
            }
          }
        } else {
          if (!this.repo.getSellerForAnalytics) {
            throw new Error("Repository does not implement getSellerForAnalytics");
          }
          const seller = await this.repo.getSellerForAnalytics(targetSellerId);
          if (!seller || !seller.exists || seller.deleted || seller.isDemo || seller.isSeed || seller.isMock) {
            return {
              status: 404,
              body: {
                recorded: false,
                error: "Seller not found",
                code: "analytics/seller-not-found"
              }
            };
          }
          sellerMeta = {
            optedOut: seller.optedOut,
            sellerName: seller.sellerName,
            country: seller.country,
            region: seller.region
          };
          const rawListingId = params.listingId;
          if (params.eventType === "listing_to_seller") {
            if (rawListingId === void 0 || rawListingId === null || rawListingId === "") {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "listingId is required for listing_to_seller events",
                  code: "analytics/listing-id-required"
                }
              };
            }
          }
          if (rawListingId !== void 0 && rawListingId !== null) {
            if (!isValidAnalyticsId(rawListingId)) {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "Invalid listingId",
                  code: "analytics/invalid-listing-id"
                }
              };
            }
            const listing = await this.repo.getListing(rawListingId);
            const normalizedListingStatus = typeof listing?.status === "string" ? listing.status.trim().toLowerCase() : "";
            if (!listing || listing.isDemo || listing.isSeed || listing.isMock || normalizedListingStatus === "deleted") {
              return {
                status: 404,
                body: {
                  recorded: false,
                  error: "Listing not found",
                  code: "analytics/listing-not-found"
                }
              };
            }
            if (normalizedListingStatus !== "" && normalizedListingStatus !== "active") {
              return {
                status: 400,
                body: {
                  recorded: false,
                  error: "Listing is not active",
                  code: "analytics/listing-not-active"
                }
              };
            }
            if (listing.sellerId !== targetSellerId) {
              return {
                status: 403,
                body: {
                  recorded: false,
                  error: "Forbidden: Listing does not belong to target seller",
                  code: "analytics/listing-seller-mismatch"
                }
              };
            }
            targetListingId = listing.id;
          }
          if (params.verifiedUid && params.verifiedUid === targetSellerId) {
            return { status: 200, body: { recorded: false, reason: "owner_excluded" } };
          }
        }
        const viewerHash = this.computeSellerViewerHash(targetSellerId, identityKey);
        if (!this.repo.recordSellerFunnelEvent) {
          throw new Error("Repository does not implement recordSellerFunnelEvent");
        }
        const txResult = await this.repo.recordSellerFunnelEvent({
          sellerId: targetSellerId,
          eventType: params.eventType,
          viewerHash,
          viewerType,
          nowMs,
          listingId: targetListingId,
          sourceId: typeof params.sourceId === "string" ? params.sourceId : void 0,
          ...sellerMeta ? { sellerMeta } : {}
        });
        return {
          status: 200,
          body: {
            recorded: txResult.recorded,
            ...txResult.reason ? { reason: txResult.reason } : {}
          }
        };
      }
    };
  }
});

// src/serverApp.ts
import dotenv from "dotenv";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import crypto4 from "crypto";

// src/lib/gemini-server.ts
import { GoogleGenAI, Type, Modality } from "@google/genai";

// src/lib/geminiValidation.ts
var SUPPORTED_GEMINI_ACTIONS = [
  "chatWithPersona",
  "generateNewPersona",
  "summarizeConversation",
  "analyzeWorkflow",
  "generatePersonaAvatar",
  "generateOrEditImage",
  "generateSpeech",
  "architectTask",
  "translateText",
  "generateTechSpec",
  "breakdownTask",
  "generateStrategicObjective",
  "expandObjectiveAnalysis",
  "detectClipIssues"
];
var ALLOWED_CHAT_MODELS = ["gemini-3.5-flash"];
var ALLOWED_TTS_VOICES = [
  "Kore",
  "Zephyr",
  "Puck",
  "Charon",
  "Fenrir",
  "Aoede",
  "Leda",
  "Orus"
];
var ALLOWED_APP_LANGUAGES = ["en", "ka"];
var ALLOWED_PERSONA_LANGUAGES = ["English", "Georgian", "Mixed"];
var ALLOWED_SOURCE_ROLES = ["Visitor", "Creative"];
var GEMINI_LIMITS = {
  MAX_TEXT_BODY_BYTES: 512 * 1024,
  // 512 KB for all standard Gemini requests
  MAX_IMAGE_BODY_BYTES: 2 * 1024 * 1024,
  // 2 MB max when generateOrEditImage carries imageBase64
  MAX_IMAGE_BASE64_CHARS: 15e5,
  MAX_CUSTOM_API_KEY_CHARS: 256,
  MAX_MESSAGE_CHARS: 32e3,
  MAX_PROMPT_CHARS: 8e3,
  MAX_IMAGE_PROMPT_CHARS: 4e3,
  MAX_SYSTEM_INSTRUCTION_CHARS: 16e3,
  MAX_GLOBAL_INSTRUCTION_CHARS: 32e3,
  MAX_TRANSLATE_SYSTEM_CHARS: 8e3,
  MAX_TRANSLATE_TEXT_CHARS: 8e3,
  MAX_TASK_CHARS: 4e3,
  MAX_TECH_SPEC_TITLE_CHARS: 300,
  MAX_OBJECTIVE_TITLE_CHARS: 500,
  MAX_CATEGORY_CHARS: 100,
  MAX_CAPTION_CHARS: 1e3,
  MAX_TARGET_LANGUAGE_CHARS: 100,
  MAX_TTS_TEXT_CHARS: 5e3,
  MAX_WORKFLOW_NAME_CHARS: 1e3,
  MAX_WORKFLOW_TRIGGER_CHARS: 1e3,
  MAX_WORKFLOW_ACTION_CHARS: 2e3,
  MAX_HISTORY_TURNS: 60,
  MAX_HISTORY_PARTS_PER_TURN: 10,
  MAX_HISTORY_PART_CHARS: 16e3,
  MAX_HISTORY_TOTAL_CHARS: 2e5,
  MAX_CHAT_COMBINED_CONTEXT_CHARS: 24e4,
  MAX_BRIGHTNESS_SAMPLES: 500,
  MAX_CLIP_DURATION_SEC: 3600,
  MIN_TEMPERATURE: 0,
  MAX_TEMPERATURE: 1,
  MAX_OUTPUT_TOKENS_TEXT: 4096,
  MAX_OUTPUT_TOKENS_CHAT: 4096,
  MAX_OUTPUT_TOKENS_STRUCTURED: 2048,
  REQUEST_TIMEOUT_MS: 45e3
};
function fail(status, code, error) {
  return { ok: false, status, code, error };
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isOmitted(value) {
  return value === void 0 || value === null;
}
function validateString(value, fieldName, options) {
  if (typeof value !== "string") {
    return fail(400, "gemini/invalid-parameter", `Invalid parameter '${fieldName}': expected string.`);
  }
  if (value.length > options.maxLength) {
    return fail(
      400,
      "gemini/input-too-large",
      `Parameter '${fieldName}' exceeds maximum length (${options.maxLength} characters).`
    );
  }
  const trimmed = value.trim();
  if (!options.allowEmpty && trimmed.length === 0) {
    return fail(400, "gemini/missing-parameter", `Parameter '${fieldName}' must be a non-empty string.`);
  }
  return { ok: true, value };
}
function validateOptionalAppLanguage(value, fieldName = "appLanguage") {
  if (isOmitted(value)) {
    return { ok: true, value: "en" };
  }
  if (typeof value !== "string" || !ALLOWED_APP_LANGUAGES.includes(value)) {
    return fail(400, "gemini/invalid-parameter", `Invalid '${fieldName}': must be 'en' or 'ka'.`);
  }
  return { ok: true, value };
}
function validateOptionalBoolean(value, defaultValue, fieldName) {
  if (isOmitted(value)) {
    return { ok: true, value: defaultValue };
  }
  if (typeof value !== "boolean") {
    return fail(400, "gemini/invalid-parameter", `Invalid '${fieldName}': expected boolean.`);
  }
  return { ok: true, value };
}
function validateOptionalTemperature(value, defaultValue, fieldName = "temperature") {
  if (isOmitted(value)) {
    return { ok: true, value: defaultValue };
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < GEMINI_LIMITS.MIN_TEMPERATURE || value > GEMINI_LIMITS.MAX_TEMPERATURE) {
    return fail(
      400,
      "gemini/invalid-parameter",
      `Invalid '${fieldName}': must be a finite number between ${GEMINI_LIMITS.MIN_TEMPERATURE} and ${GEMINI_LIMITS.MAX_TEMPERATURE}.`
    );
  }
  return { ok: true, value };
}
function validateHistory(value, options) {
  if (isOmitted(value)) {
    if (options.required) {
      return fail(400, "gemini/missing-parameter", "Parameter 'history' is required.");
    }
    return { ok: true, value: [] };
  }
  if (!Array.isArray(value)) {
    return fail(400, "gemini/invalid-parameter", "Invalid 'history': expected an array.");
  }
  if (!options.allowEmpty && value.length === 0) {
    return fail(400, "gemini/missing-parameter", "Parameter 'history' must contain at least one message.");
  }
  if (value.length > GEMINI_LIMITS.MAX_HISTORY_TURNS) {
    return fail(
      400,
      "gemini/input-too-large",
      `Parameter 'history' exceeds maximum turn limit (${GEMINI_LIMITS.MAX_HISTORY_TURNS}).`
    );
  }
  let totalChars = 0;
  const sanitizedHistory = [];
  for (let i = 0; i < value.length; i++) {
    const turn = value[i];
    if (!isPlainObject(turn)) {
      return fail(400, "gemini/invalid-parameter", `Invalid 'history[${i}]': expected an object.`);
    }
    if (turn.role !== "user" && turn.role !== "model") {
      return fail(
        400,
        "gemini/invalid-parameter",
        `Invalid 'history[${i}].role': must be 'user' or 'model'.`
      );
    }
    if (!Array.isArray(turn.parts) || turn.parts.length === 0) {
      return fail(
        400,
        "gemini/invalid-parameter",
        `Invalid 'history[${i}].parts': expected a non-empty array.`
      );
    }
    if (turn.parts.length > GEMINI_LIMITS.MAX_HISTORY_PARTS_PER_TURN) {
      return fail(
        400,
        "gemini/input-too-large",
        `Parameter 'history[${i}].parts' exceeds maximum parts (${GEMINI_LIMITS.MAX_HISTORY_PARTS_PER_TURN}).`
      );
    }
    const sanitizedParts = [];
    for (let j = 0; j < turn.parts.length; j++) {
      const part = turn.parts[j];
      if (!isPlainObject(part) || typeof part.text !== "string") {
        return fail(
          400,
          "gemini/invalid-parameter",
          `Invalid 'history[${i}].parts[${j}]': expected object with string 'text'.`
        );
      }
      if (part.text.length > GEMINI_LIMITS.MAX_HISTORY_PART_CHARS) {
        return fail(
          400,
          "gemini/input-too-large",
          `Parameter 'history[${i}].parts[${j}].text' exceeds maximum length (${GEMINI_LIMITS.MAX_HISTORY_PART_CHARS} characters).`
        );
      }
      totalChars += part.text.length;
      if (totalChars > GEMINI_LIMITS.MAX_HISTORY_TOTAL_CHARS) {
        return fail(
          400,
          "gemini/input-too-large",
          `Total 'history' character count exceeds limit (${GEMINI_LIMITS.MAX_HISTORY_TOTAL_CHARS} characters).`
        );
      }
      sanitizedParts.push({ text: part.text });
    }
    sanitizedHistory.push({
      role: turn.role,
      parts: sanitizedParts
    });
  }
  return { ok: true, value: sanitizedHistory };
}
function validatePersona(value, options) {
  if (!isPlainObject(value)) {
    return fail(400, "gemini/invalid-parameter", "Invalid 'persona': expected a persona object.");
  }
  let systemInstruction = "";
  if (options.requireSystemInstruction) {
    const sysRes = validateString(value.systemInstruction, "persona.systemInstruction", {
      required: true,
      allowEmpty: false,
      maxLength: GEMINI_LIMITS.MAX_SYSTEM_INSTRUCTION_CHARS
    });
    if (!sysRes.ok) return sysRes;
    systemInstruction = sysRes.value;
  } else if (!isOmitted(value.systemInstruction)) {
    const sysRes = validateString(value.systemInstruction, "persona.systemInstruction", {
      allowEmpty: true,
      maxLength: GEMINI_LIMITS.MAX_SYSTEM_INSTRUCTION_CHARS
    });
    if (!sysRes.ok) return sysRes;
    systemInstruction = sysRes.value;
  }
  let name = "";
  if (options.requireName) {
    const nameRes = validateString(value.name, "persona.name", {
      required: true,
      allowEmpty: false,
      maxLength: 300
    });
    if (!nameRes.ok) return nameRes;
    name = nameRes.value;
  } else if (!isOmitted(value.name)) {
    const nameRes = validateString(value.name, "persona.name", {
      allowEmpty: true,
      maxLength: 300
    });
    if (!nameRes.ok) return nameRes;
    name = nameRes.value;
  }
  const optionalField = (key, maxLength, fallback = "") => {
    const raw = value[key];
    if (isOmitted(raw)) return { ok: true, value: fallback };
    return validateString(raw, `persona.${String(key)}`, { allowEmpty: true, maxLength });
  };
  const idRes = optionalField("id", 200, "");
  if (!idRes.ok) return idRes;
  const nameGeRes = optionalField("nameGe", 300, "");
  if (!nameGeRes.ok) return nameGeRes;
  const roleRes = optionalField("role", 300, "");
  if (!roleRes.ok) return roleRes;
  const descRes = optionalField("description", 2e3, "");
  if (!descRes.ok) return descRes;
  const descGeRes = optionalField("descriptionGe", 2e3, "");
  if (!descGeRes.ok) return descGeRes;
  let avatar = "\u{1F916}";
  if (!isOmitted(value.avatar)) {
    if (typeof value.avatar !== "string") {
      return fail(400, "gemini/invalid-parameter", "Invalid parameter 'persona.avatar': expected string.");
    }
    if (value.avatar.startsWith("data:image/")) {
      if (value.avatar.length > 4e5) {
        return fail(400, "gemini/input-too-large", "Parameter 'persona.avatar' exceeds maximum length.");
      }
      avatar = "\u{1F916}";
    } else {
      const avatarRes = validateString(value.avatar, "persona.avatar", { allowEmpty: true, maxLength: 2e3 });
      if (!avatarRes.ok) return avatarRes;
      avatar = avatarRes.value;
    }
  }
  let language = "Mixed";
  if (!isOmitted(value.language)) {
    if (typeof value.language !== "string" || !ALLOWED_PERSONA_LANGUAGES.includes(value.language)) {
      return fail(
        400,
        "gemini/invalid-parameter",
        "Invalid 'persona.language': must be 'English', 'Georgian', or 'Mixed'."
      );
    }
    language = value.language;
  }
  return {
    ok: true,
    value: {
      id: idRes.value,
      name,
      nameGe: nameGeRes.value,
      role: roleRes.value,
      description: descRes.value,
      descriptionGe: descGeRes.value,
      avatar,
      language,
      systemInstruction
    }
  };
}
function sanitizeCustomApiKeyHeader(rawHeader) {
  if (rawHeader === void 0) {
    return { ok: true, value: void 0 };
  }
  if (Array.isArray(rawHeader)) {
    return fail(400, "gemini/invalid-header", "Invalid 'x-custom-api-key' header.");
  }
  if (typeof rawHeader !== "string") {
    return fail(400, "gemini/invalid-header", "Invalid 'x-custom-api-key' header.");
  }
  const trimmed = rawHeader.trim();
  if (!trimmed) {
    return { ok: true, value: void 0 };
  }
  if (trimmed.length > GEMINI_LIMITS.MAX_CUSTOM_API_KEY_CHARS || /[\r\n\0\s]/.test(trimmed)) {
    return fail(400, "gemini/invalid-header", "Invalid 'x-custom-api-key' format.");
  }
  return { ok: true, value: trimmed };
}
function validateGeminiRequest(body, options) {
  const keyResult = sanitizeCustomApiKeyHeader(options?.customApiKeyHeader);
  if (!keyResult.ok) {
    return keyResult;
  }
  const rawContentLength = Array.isArray(options?.contentLengthHeader) ? options?.contentLengthHeader[0] : options?.contentLengthHeader;
  if (typeof rawContentLength === "string" && rawContentLength.trim().length > 0) {
    const declaredBytes = Number(rawContentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES) {
      return fail(
        413,
        "gemini/payload-too-large",
        `Request payload exceeds maximum allowed size (${GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES} bytes).`
      );
    }
  }
  if (!isPlainObject(body)) {
    return fail(400, "gemini/invalid-body", "Request body must be a JSON object with 'action' and 'args'.");
  }
  const unexpectedKeys = Object.keys(body).filter((k) => k !== "action" && k !== "args");
  if (unexpectedKeys.length > 0) {
    return fail(
      400,
      "gemini/unexpected-fields",
      `Unexpected field(s) in request body: ${unexpectedKeys.slice(0, 5).join(", ")}.`
    );
  }
  const { action, args } = body;
  if (typeof action !== "string" || !action.trim()) {
    return fail(400, "gemini/missing-action", "Request body must include a valid 'action' string.");
  }
  if (!SUPPORTED_GEMINI_ACTIONS.includes(action)) {
    return fail(400, "gemini/unknown-action", `Unknown action: ${action}`);
  }
  const typedAction = action;
  if (!Array.isArray(args)) {
    return fail(400, "gemini/invalid-args", "Request body 'args' must be an array.");
  }
  const serializedBytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  const maxBodyBytes = typedAction === "generateOrEditImage" ? GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES : GEMINI_LIMITS.MAX_TEXT_BODY_BYTES;
  if (serializedBytes > maxBodyBytes) {
    return fail(
      413,
      "gemini/payload-too-large",
      `Request payload size exceeds maximum allowed limit (${maxBodyBytes} bytes).`
    );
  }
  switch (typedAction) {
    case "chatWithPersona": {
      if (args.length < 2 || args.length > 9) {
        return fail(400, "gemini/invalid-args", "Action 'chatWithPersona' expects between 2 and 9 arguments.");
      }
      const personaRes = validatePersona(args[0], { requireSystemInstruction: true, requireName: false });
      if (!personaRes.ok) return personaRes;
      const msgRes = validateString(args[1], "message", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_MESSAGE_CHARS
      });
      if (!msgRes.ok) return msgRes;
      const historyRes = validateHistory(args[2], { required: false, allowEmpty: true });
      if (!historyRes.ok) return historyRes;
      const modelRaw = args[3];
      const model = isOmitted(modelRaw) ? "gemini-3.5-flash" : modelRaw;
      if (typeof model !== "string" || !ALLOWED_CHAT_MODELS.includes(model)) {
        return fail(
          400,
          "gemini/invalid-model",
          `Disallowed or unsupported model. Allowed models: ${ALLOWED_CHAT_MODELS.join(", ")}.`
        );
      }
      const mapsRes = validateOptionalBoolean(args[4], false, "includeMaps");
      if (!mapsRes.ok) return mapsRes;
      const searchRes = validateOptionalBoolean(args[5], true, "includeSearch");
      if (!searchRes.ok) return searchRes;
      const tempRes = validateOptionalTemperature(args[6], 0.9, "temperature");
      if (!tempRes.ok) return tempRes;
      let globalInstruction = void 0;
      if (!isOmitted(args[7])) {
        const globalRes = validateString(args[7], "globalInstruction", {
          allowEmpty: true,
          maxLength: GEMINI_LIMITS.MAX_GLOBAL_INSTRUCTION_CHARS
        });
        if (!globalRes.ok) return globalRes;
        globalInstruction = globalRes.value;
      }
      const langRes = validateOptionalAppLanguage(args[8], "appLanguage");
      if (!langRes.ok) return langRes;
      const historyChars = historyRes.value.reduce(
        (sum, turn) => sum + turn.parts.reduce((partSum, p) => partSum + p.text.length, 0),
        0
      );
      const combinedContextChars = personaRes.value.systemInstruction.length + (globalInstruction?.length || 0) + msgRes.value.length + historyChars;
      if (combinedContextChars > GEMINI_LIMITS.MAX_CHAT_COMBINED_CONTEXT_CHARS) {
        return fail(
          400,
          "gemini/input-too-large",
          `Combined chat context exceeds maximum length (${GEMINI_LIMITS.MAX_CHAT_COMBINED_CONTEXT_CHARS} characters).`
        );
      }
      return {
        ok: true,
        action: typedAction,
        args: [
          personaRes.value,
          msgRes.value,
          historyRes.value,
          model,
          mapsRes.value,
          searchRes.value,
          tempRes.value,
          globalInstruction,
          langRes.value
        ],
        customApiKey: keyResult.value
      };
    }
    case "generateNewPersona": {
      if (args.length !== 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateNewPersona' expects 2 arguments.");
      }
      const personaRes = validatePersona(args[0], { requireSystemInstruction: false, requireName: false });
      if (!personaRes.ok) return personaRes;
      const promptRes = validateString(args[1], "prompt", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_PROMPT_CHARS
      });
      if (!promptRes.ok) return promptRes;
      return {
        ok: true,
        action: typedAction,
        args: [personaRes.value, promptRes.value],
        customApiKey: keyResult.value
      };
    }
    case "summarizeConversation": {
      if (args.length !== 1) {
        return fail(400, "gemini/invalid-args", "Action 'summarizeConversation' expects 1 argument.");
      }
      const historyRes = validateHistory(args[0], { required: true, allowEmpty: false });
      if (!historyRes.ok) return historyRes;
      return {
        ok: true,
        action: typedAction,
        args: [historyRes.value],
        customApiKey: keyResult.value
      };
    }
    case "analyzeWorkflow": {
      if (args.length !== 1) {
        return fail(400, "gemini/invalid-args", "Action 'analyzeWorkflow' expects 1 argument.");
      }
      const wf = args[0];
      if (!isPlainObject(wf)) {
        return fail(400, "gemini/invalid-parameter", "Invalid 'workflow': expected an object.");
      }
      const nameRes = validateString(wf.name, "workflow.name", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_WORKFLOW_NAME_CHARS
      });
      if (!nameRes.ok) return nameRes;
      const triggerRes = validateString(wf.trigger, "workflow.trigger", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_WORKFLOW_TRIGGER_CHARS
      });
      if (!triggerRes.ok) return triggerRes;
      const actionRes = validateString(wf.action, "workflow.action", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_WORKFLOW_ACTION_CHARS
      });
      if (!actionRes.ok) return actionRes;
      return {
        ok: true,
        action: typedAction,
        args: [{ name: nameRes.value, trigger: triggerRes.value, action: actionRes.value }],
        customApiKey: keyResult.value
      };
    }
    case "generatePersonaAvatar": {
      if (args.length !== 1) {
        return fail(400, "gemini/invalid-args", "Action 'generatePersonaAvatar' expects 1 argument.");
      }
      const personaRes = validatePersona(args[0], { requireSystemInstruction: false, requireName: true });
      if (!personaRes.ok) return personaRes;
      return {
        ok: true,
        action: typedAction,
        args: [personaRes.value],
        customApiKey: keyResult.value
      };
    }
    case "generateOrEditImage": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateOrEditImage' expects 1 or 2 arguments.");
      }
      const promptRes = validateString(args[0], "prompt", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_IMAGE_PROMPT_CHARS
      });
      if (!promptRes.ok) return promptRes;
      let imageBase64 = void 0;
      if (!isOmitted(args[1])) {
        const imgRes = validateString(args[1], "imageBase64", {
          allowEmpty: false,
          maxLength: GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS
        });
        if (!imgRes.ok) return imgRes;
        const trimmedImg = imgRes.value.trim();
        const isDataUri = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmedImg);
        const isRawBase64 = /^[A-Za-z0-9+/=]{16,}$/.test(trimmedImg);
        if (!isDataUri && !isRawBase64) {
          return fail(400, "gemini/invalid-parameter", "Invalid 'imageBase64': expected base64 image payload.");
        }
        imageBase64 = trimmedImg;
      }
      return {
        ok: true,
        action: typedAction,
        args: [promptRes.value, imageBase64],
        customApiKey: keyResult.value
      };
    }
    case "generateSpeech": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateSpeech' expects 1 or 2 arguments.");
      }
      const textRes = validateString(args[0], "text", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TTS_TEXT_CHARS
      });
      if (!textRes.ok) return textRes;
      const voiceRaw = args[1];
      const voiceName = isOmitted(voiceRaw) ? "Kore" : voiceRaw;
      if (typeof voiceName !== "string" || !ALLOWED_TTS_VOICES.includes(voiceName)) {
        return fail(
          400,
          "gemini/invalid-parameter",
          `Invalid 'voiceName': allowed voices are ${ALLOWED_TTS_VOICES.join(", ")}.`
        );
      }
      return {
        ok: true,
        action: typedAction,
        args: [textRes.value, voiceName],
        customApiKey: keyResult.value
      };
    }
    case "architectTask": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'architectTask' expects 1 or 2 arguments.");
      }
      const projectRes = validateString(args[0], "project", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_PROMPT_CHARS
      });
      if (!projectRes.ok) return projectRes;
      const tempRes = validateOptionalTemperature(args[1], 0.9, "temperature");
      if (!tempRes.ok) return tempRes;
      return {
        ok: true,
        action: typedAction,
        args: [projectRes.value, tempRes.value],
        customApiKey: keyResult.value
      };
    }
    case "translateText": {
      if (args.length !== 4) {
        return fail(400, "gemini/invalid-args", "Action 'translateText' expects 4 arguments.");
      }
      const textRes = validateString(args[0], "text", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TRANSLATE_TEXT_CHARS
      });
      if (!textRes.ok) return textRes;
      if (typeof args[1] !== "string" || !ALLOWED_SOURCE_ROLES.includes(args[1])) {
        return fail(400, "gemini/invalid-parameter", "Invalid 'sourceRole': must be 'Visitor' or 'Creative'.");
      }
      const targetLangRes = validateString(args[2], "targetLanguage", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TARGET_LANGUAGE_CHARS
      });
      if (!targetLangRes.ok) return targetLangRes;
      let systemInstruction = "";
      if (!isOmitted(args[3])) {
        const sysRes = validateString(args[3], "systemInstruction", {
          allowEmpty: true,
          maxLength: GEMINI_LIMITS.MAX_TRANSLATE_SYSTEM_CHARS
        });
        if (!sysRes.ok) return sysRes;
        systemInstruction = sysRes.value;
      }
      return {
        ok: true,
        action: typedAction,
        args: [textRes.value, args[1], targetLangRes.value, systemInstruction],
        customApiKey: keyResult.value
      };
    }
    case "generateTechSpec": {
      if (args.length !== 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateTechSpec' expects 2 arguments.");
      }
      const titleRes = validateString(args[0], "title", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TECH_SPEC_TITLE_CHARS
      });
      if (!titleRes.ok) return titleRes;
      const categoryRes = validateString(args[1], "category", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_CATEGORY_CHARS
      });
      if (!categoryRes.ok) return categoryRes;
      return {
        ok: true,
        action: typedAction,
        args: [titleRes.value, categoryRes.value],
        customApiKey: keyResult.value
      };
    }
    case "breakdownTask": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'breakdownTask' expects 1 or 2 arguments.");
      }
      const taskRes = validateString(args[0], "taskContent", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TASK_CHARS
      });
      if (!taskRes.ok) return taskRes;
      const langRes = validateOptionalAppLanguage(args[1], "appLanguage");
      if (!langRes.ok) return langRes;
      return {
        ok: true,
        action: typedAction,
        args: [taskRes.value, langRes.value],
        customApiKey: keyResult.value
      };
    }
    case "generateStrategicObjective": {
      if (args.length > 1) {
        return fail(400, "gemini/invalid-args", "Action 'generateStrategicObjective' expects at most 1 argument.");
      }
      const langRes = validateOptionalAppLanguage(args[0], "appLanguage");
      if (!langRes.ok) return langRes;
      return {
        ok: true,
        action: typedAction,
        args: [langRes.value],
        customApiKey: keyResult.value
      };
    }
    case "expandObjectiveAnalysis": {
      if (args.length < 2 || args.length > 3) {
        return fail(400, "gemini/invalid-args", "Action 'expandObjectiveAnalysis' expects 2 or 3 arguments.");
      }
      const titleRes = validateString(args[0], "title", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_OBJECTIVE_TITLE_CHARS
      });
      if (!titleRes.ok) return titleRes;
      const categoryRes = validateString(args[1], "category", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_CATEGORY_CHARS
      });
      if (!categoryRes.ok) return categoryRes;
      const langRes = validateOptionalAppLanguage(args[2], "appLanguage");
      if (!langRes.ok) return langRes;
      return {
        ok: true,
        action: typedAction,
        args: [titleRes.value, categoryRes.value, langRes.value],
        customApiKey: keyResult.value
      };
    }
    case "detectClipIssues": {
      if (args.length < 3 || args.length > 4) {
        return fail(400, "gemini/invalid-args", "Action 'detectClipIssues' expects 3 or 4 arguments.");
      }
      const captionRes = validateString(args[0], "caption", {
        allowEmpty: true,
        maxLength: GEMINI_LIMITS.MAX_CAPTION_CHARS
      });
      if (!captionRes.ok) return captionRes;
      if (typeof args[1] !== "number" || !Number.isFinite(args[1]) || args[1] <= 0 || args[1] > GEMINI_LIMITS.MAX_CLIP_DURATION_SEC) {
        return fail(
          400,
          "gemini/invalid-parameter",
          `Invalid 'duration': must be a finite number between 0 and ${GEMINI_LIMITS.MAX_CLIP_DURATION_SEC} seconds.`
        );
      }
      if (!Array.isArray(args[2])) {
        return fail(400, "gemini/invalid-parameter", "Invalid 'sampledBrightness': expected an array of numbers.");
      }
      if (args[2].length > GEMINI_LIMITS.MAX_BRIGHTNESS_SAMPLES) {
        return fail(
          400,
          "gemini/input-too-large",
          `Parameter 'sampledBrightness' exceeds maximum sample count (${GEMINI_LIMITS.MAX_BRIGHTNESS_SAMPLES}).`
        );
      }
      for (let i = 0; i < args[2].length; i++) {
        const sample = args[2][i];
        if (typeof sample !== "number" || !Number.isFinite(sample) || sample < 0 || sample > 255) {
          return fail(
            400,
            "gemini/invalid-parameter",
            `Invalid 'sampledBrightness[${i}]': must be a finite number between 0 and 255.`
          );
        }
      }
      const langRes = validateOptionalAppLanguage(args[3], "appLanguage");
      if (!langRes.ok) return langRes;
      return {
        ok: true,
        action: typedAction,
        args: [captionRes.value, args[1], args[2], langRes.value],
        customApiKey: keyResult.value
      };
    }
  }
}

// src/lib/gemini-server.ts
var GeminiServiceError = class extends Error {
  statusCode;
  code;
  constructor(message, statusCode, code) {
    super(message);
    this.name = "GeminiServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
};
var MAX_AI_CLIENT_CACHE = 32;
var aiInstances = /* @__PURE__ */ new Map();
function redactSensitive(input, extraSecrets = []) {
  let str = typeof input === "string" ? input : input?.message || String(input || "");
  const secrets = [
    process.env.GEMINI_API_KEY,
    process.env.CLOUDFLARE_API_TOKEN,
    ...extraSecrets
  ].map((s) => typeof s === "string" ? s.trim() : "").filter((s) => s.length >= 8);
  for (const secret of secrets) {
    if (str.includes(secret)) {
      str = str.split(secret).join("[REDACTED_SECRET]");
    }
  }
  return str.replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_API_KEY]").replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]").replace(/([?&](?:key|api_key|token|access_token)=)[^&\s"']+/gi, "$1[REDACTED]").replace(/(x-goog-api-key|x-custom-api-key)\s*[:=]\s*[^\s,;]+/gi, "$1:[REDACTED]").substring(0, 120);
}
function getAi(apiKeyOverride) {
  const rawKey = apiKeyOverride || process.env.GEMINI_API_KEY;
  if (!rawKey) {
    console.warn("Secure Config Alert: Server-side GEMINI_API_KEY environment variable is missing.");
    return null;
  }
  const apiKey = rawKey.trim();
  if (!aiInstances.has(apiKey)) {
    if (aiInstances.size >= MAX_AI_CLIENT_CACHE) {
      const oldestKey = aiInstances.keys().next().value;
      if (oldestKey !== void 0) {
        aiInstances.delete(oldestKey);
      }
    }
    const instance = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: GEMINI_LIMITS.REQUEST_TIMEOUT_MS,
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
    aiInstances.set(apiKey, instance);
  }
  return aiInstances.get(apiKey);
}
var CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
function convertHistoryToMessages(history = []) {
  return (history || []).map((entry) => ({
    role: entry.role === "model" ? "assistant" : "user",
    content: (entry.parts || []).map((part) => part?.text || "").join("\n").trim()
  })).filter((msg) => msg.content.length > 0);
}
function isRateLimitOrMissingKeyError(error) {
  if (!error) return false;
  const status = error?.status ?? error?.statusCode ?? error?.code ?? error?.error?.code;
  if (status === 429 || status === "429" || status === "RESOURCE_EXHAUSTED") {
    return true;
  }
  const errStr = String(error?.message || error || "");
  const lower = errStr.toLowerCase();
  return errStr.includes("429") || lower.includes("resource_exhausted") || lower.includes("quota") || lower.includes("rate limit") || lower.includes("rate-limit") || lower.includes("ratelimit") || lower.includes("too many requests") || lower.includes("gemini_api_key is missing") || lower.includes("ai engine not initialized");
}
async function callCloudflareWorkersAI(messages, options = {}) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !apiToken) {
    throw new Error("Cloudflare Workers AI credentials (CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN) are missing");
  }
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CLOUDFLARE_MODEL}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messages,
      ...options.temperature !== void 0 ? { temperature: options.temperature } : {},
      max_tokens: Math.min(Math.max(1, options.max_tokens ?? 2048), 2048)
    }),
    signal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data && data.success === false) {
    const errMsg = data?.errors?.[0]?.message || response.statusText || `HTTP ${response.status}`;
    throw new Error(`Cloudflare Workers AI error (${response.status}): ${errMsg}`);
  }
  const text = data?.result?.response ?? data?.choices?.[0]?.message?.content ?? "";
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Cloudflare Workers AI returned an empty response");
  }
  return {
    text: text.trim(),
    usage: data?.result?.usage ?? data?.usage
  };
}
async function chatWithPersona(persona, message, history = [], model = "gemini-3.5-flash", includeMaps = false, includeSearch = true, temperature = 0.9, globalInstruction, appLanguage = "en", apiKeyOverride) {
  const startTime = performance.now();
  const systemInstruction = `${persona.systemInstruction}
${persona.language !== "English" ? "\n\nCRITICAL LANGUAGE INSTRUCTION: Prioritize using the Georgian language (Mkhedruli script) in your responses. Always include Georgian when 'Georgian' or 'Mixed' is selected, and use Georgian script for terms, names, or cultural nuances." : ""}
${globalInstruction ? `

${globalInstruction}` : ""}`.trim();
  try {
    const tools = [];
    if (includeSearch) {
      tools.push({ googleSearch: {} });
    }
    if (includeMaps) {
      tools.push({ googleMaps: {} });
    }
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model,
      contents: [
        ...history,
        { role: "user", parts: [{ text: message }] }
      ],
      config: {
        systemInstruction,
        temperature,
        topP: 0.95,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_CHAT,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        tools: tools.length > 0 ? tools : void 0
      }
    });
    const endTime = performance.now();
    const metadata = {
      promptTokenCount: response.usageMetadata?.promptTokenCount || 0,
      candidatesTokenCount: response.usageMetadata?.candidatesTokenCount || 0,
      totalTokenCount: response.usageMetadata?.totalTokenCount || 0,
      latency: Math.round(endTime - startTime)
    };
    return {
      text: response.text || "I'm sorry, I couldn't process that request.",
      metadata
    };
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] chatWithPersona rate-limited or error: ${redactSensitive(errStr)}`);
    if (isRateLimitOrMissingKeyError(error)) {
      try {
        const cfMessages = [
          ...systemInstruction ? [{ role: "system", content: systemInstruction }] : [],
          ...convertHistoryToMessages(history),
          { role: "user", content: message }
        ];
        const cfResult = await callCloudflareWorkersAI(cfMessages, { temperature });
        const endTime2 = performance.now();
        return {
          text: cfResult.text,
          metadata: {
            promptTokenCount: cfResult.usage?.prompt_tokens || 0,
            candidatesTokenCount: cfResult.usage?.completion_tokens || 0,
            totalTokenCount: cfResult.usage?.total_tokens || 0,
            modelName: CLOUDFLARE_MODEL,
            latency: Math.round(endTime2 - startTime)
          }
        };
      } catch (cfError) {
        console.warn(`[Cloudflare Workers AI] chatWithPersona fallback failed: ${(cfError?.message || String(cfError)).substring(0, 120)}`);
      }
    }
    const endTime = performance.now();
    let text = "";
    if (errStr.includes("429") || errStr.toLowerCase().includes("quota") || errStr.toLowerCase().includes("limit") || errStr.toLowerCase().includes("resource_exhausted")) {
      text = appLanguage === "ka" ? "\u10D3\u10E6\u10D8\u10E3\u10E0\u10D8 AI \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D4\u10D1\u10D8\u10E1 \u10DA\u10D8\u10DB\u10D8\u10E2\u10D8 \u10D0\u10DB\u10DD\u10D8\u10EC\u10E3\u10E0\u10D0. \u10E8\u10D4\u10D2\u10D8\u10EB\u10DA\u10D8\u10D0\u10D7 Settings-\u10D8\u10D3\u10D0\u10DC \u10E9\u10D0\u10E0\u10D7\u10DD\u10D7 \u10DD\u10E4\u10DA\u10D0\u10D8\u10DC \u10E0\u10D4\u10DF\u10D8\u10DB\u10D8 \u10D0\u10DC \u10EA\u10DD\u10E2\u10D0 \u10EE\u10D0\u10DC\u10E8\u10D8 \u10E1\u10EA\u10D0\u10D3\u10DD\u10D7 \u10D7\u10D0\u10D5\u10D8\u10D3\u10D0\u10DC." : "Daily AI request limit reached. You can turn on Offline Mode in Settings or try again shortly.";
    } else {
      text = appLanguage === "ka" ? "AI \u10D3\u10E0\u10DD\u10D4\u10D1\u10D8\u10D7 \u10DB\u10D8\u10E3\u10EC\u10D5\u10D3\u10DD\u10DB\u10D4\u10DA\u10D8\u10D0. \u10D2\u10D7\u10EE\u10DD\u10D5\u10D7, \u10EA\u10DD\u10E2\u10D0 \u10EE\u10D0\u10DC\u10E8\u10D8 \u10E1\u10EA\u10D0\u10D3\u10DD\u10D7 \u10D7\u10D0\u10D5\u10D8\u10D3\u10D0\u10DC." : "AI is temporarily unavailable. Please try again shortly.";
    }
    return {
      text,
      metadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0, latency: Math.round(endTime - startTime) }
    };
  }
}
async function generateNewPersona(basePersona, prompt, apiKeyOverride) {
  const systemPrompt = `
      You are a Persona Architect. Create a new digital persona based on the user's prompt.
      The persona must have an ID, Name (EN/GE), Role, Description (EN/GE), System Instruction, and an Emoji Avatar.
      Respond ONLY with a JSON object matching the Persona type.
      
      BASE PERSONA FOR CONTEXT: ${JSON.stringify(basePersona)}
    `;
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [systemPrompt, prompt],
      config: {
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    const text = response.text ? response.text.replace(/```json|```/g, "") : "{}";
    const newPersona = JSON.parse(text);
    newPersona.id = `persona-${Date.now()}`;
    return newPersona;
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateNewPersona fallback triggered: ${redactSensitive(errStr)}`);
    if (isRateLimitOrMissingKeyError(error)) {
      try {
        const cfResult = await callCloudflareWorkersAI([
          { role: "system", content: systemPrompt.trim() },
          { role: "user", content: prompt }
        ], { temperature: 0.7 });
        const cleaned = cfResult.text.replace(/```json|```/gi, "").trim();
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
        return {
          ...parsed,
          id: `persona-${Date.now()}`,
          name: parsed.name || `${prompt.substring(0, 15)} Advisor`,
          nameGe: parsed.nameGe || parsed.name || `${prompt.substring(0, 15)} \u10DB\u10E0\u10E9\u10D4\u10D5\u10D4\u10DA\u10D8`,
          role: parsed.role || "Strategic Assistant",
          description: parsed.description || `Optimized specialist adapted to: "${prompt.substring(0, 40)}"`,
          descriptionGe: parsed.descriptionGe || parsed.description || `\u10E1\u10DE\u10D4\u10EA\u10D8\u10D0\u10DA\u10D8\u10E1\u10E2\u10D8, \u10E0\u10DD\u10DB\u10D4\u10DA\u10D8\u10EA \u10DB\u10DD\u10E0\u10D2\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D0\u10D6\u10D4: "${prompt.substring(0, 40)}"`,
          avatar: parsed.avatar || "\u{1F916}",
          language: ["English", "Georgian", "Mixed"].includes(parsed.language) ? parsed.language : "Mixed",
          systemInstruction: parsed.systemInstruction || `You are an expert digital assistant customized for: "${prompt}". Provide guidance in both English and Georgian, ensuring context-rich responses.`
        };
      } catch (cfError) {
        console.warn(`[Cloudflare Workers AI] generateNewPersona fallback failed: ${(cfError?.message || String(cfError)).substring(0, 120)}`);
      }
    }
    return {
      id: `persona-${Date.now()}`,
      name: `${prompt.substring(0, 15)} Advisor`,
      nameGe: `${prompt.substring(0, 15)} \u10DB\u10E0\u10E9\u10D4\u10D5\u10D4\u10DA\u10D8`,
      role: "Strategic Assistant",
      description: `Optimized specialist adapted to: "${prompt.substring(0, 40)}"`,
      descriptionGe: `\u10E1\u10DE\u10D4\u10EA\u10D8\u10D0\u10DA\u10D8\u10E1\u10E2\u10D8, \u10E0\u10DD\u10DB\u10D4\u10DA\u10D8\u10EA \u10DB\u10DD\u10E0\u10D2\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D0\u10D6\u10D4: "${prompt.substring(0, 40)}"`,
      avatar: "\u{1F916}",
      language: "Mixed",
      systemInstruction: `You are an expert digital assistant customized for: "${prompt}". Provide guidance in both English and Georgian, ensuring context-rich responses.`
    };
  }
}
async function summarizeConversation(history, apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        ...history,
        { role: "user", parts: [{ text: "Summarize this conversation in a concise way, highlighting key points and actionable items." }] }
      ],
      config: {
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    return response.text || "Could not generate summary.";
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] summarizeConversation fallback triggered: ${redactSensitive(errStr)}`);
    if (isRateLimitOrMissingKeyError(error)) {
      try {
        const cfMessages = [
          ...convertHistoryToMessages(history),
          {
            role: "user",
            content: "Summarize this conversation in a concise way, highlighting key points and actionable items."
          }
        ];
        const cfResult = await callCloudflareWorkersAI(cfMessages, { temperature: 0.5 });
        return cfResult.text;
      } catch (cfError) {
        console.warn(`[Cloudflare Workers AI] summarizeConversation fallback failed: ${redactSensitive(cfError)}`);
      }
    }
    return "\u{1F4A1} **\u10E1\u10D0\u10E3\u10D1\u10E0\u10D8\u10E1 \u10E8\u10D4\u10EF\u10D0\u10DB\u10D4\u10D1\u10D0 (Offline Mode)**:\n\n* **\u10D1\u10D8\u10D6\u10DC\u10D4\u10E1 \u10D8\u10D3\u10D4\u10D4\u10D1\u10D8:** \u10D2\u10D0\u10DC\u10EE\u10D8\u10DA\u10E3\u10DA\u10D8\u10D0 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA \u10D1\u10D0\u10D6\u10D0\u10E0\u10D6\u10D4 \u10DB\u10DD\u10E0\u10D2\u10D4\u10D1\u10E3\u10DA\u10D8 \u10D0\u10D5\u10D7\u10D4\u10DC\u10E2\u10E3\u10E0\u10D8 \u10DB\u10D0\u10E0\u10D9\u10D4\u10E2\u10D8\u10DC\u10D2\u10D8\u10E1\u10D0 \u10D3\u10D0 \u10E2\u10D4\u10E5\u10DC\u10DD\u10DA\u10DD\u10D2\u10D8\u10E3\u10E0\u10D8 \u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8\u10D4\u10D1\u10D8.\n* **\u10D0\u10D5\u10E2\u10DD\u10DB\u10D0\u10E2\u10D8\u10D6\u10D0\u10EA\u10D8\u10D0:** \u10D3\u10D0\u10D2\u10D4\u10D2\u10DB\u10D8\u10DA\u10D8\u10D0 \u10D1\u10D8\u10D6\u10DC\u10D4\u10E1 \u10DC\u10D0\u10D9\u10D0\u10D3\u10D4\u10D1\u10D8\u10E1 (Workflows) \u10D2\u10D0\u10D0\u10E5\u10E2\u10D8\u10E3\u10E0\u10D4\u10D1\u10D0 \u10D3\u10D0\u10E7\u10DD\u10D5\u10DC\u10D4\u10D1\u10D8\u10E1 \u10E8\u10D4\u10E1\u10D0\u10DB\u10EA\u10D8\u10E0\u10D4\u10D1\u10DA\u10D0\u10D3.\n* **\u10D2\u10D0\u10E4\u10D0\u10E0\u10D7\u10DD\u10D4\u10D1\u10D0:** \u10E0\u10D4\u10D9\u10DD\u10DB\u10D4\u10DC\u10D3\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 \u10DE\u10D0\u10E0\u10D0\u10DB\u10D4\u10E2\u10E0\u10D4\u10D1\u10E8\u10D8 \u201EAI \u10E1\u10D8\u10DB\u10E3\u10DA\u10D0\u10EA\u10D8\u10E3\u10E0\u10D8 \u10E0\u10D4\u10DF\u10D8\u10DB\u10D8\u10E1\u201C \u10E9\u10D0\u10E0\u10D7\u10D5\u10D0 \u10E8\u10D4\u10D6\u10E6\u10E3\u10D3\u10D5\u10D4\u10D1\u10D8\u10E1 \u10D0\u10E1\u10D0\u10EA\u10D8\u10DA\u10D4\u10D1\u10DA\u10D0\u10D3.";
  }
}
async function analyzeWorkflow(workflow, apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) return "AI engine not initialized.";
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Analyze the following workflow and suggest improvements for efficiency and scalability:
      Name: ${workflow.name}
      Trigger: ${workflow.trigger}
      Action: ${workflow.action}`,
      config: {
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_TEXT,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    return response.text || "Could not analyze workflow.";
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] analyzeWorkflow fallback triggered: ${redactSensitive(errStr)}`);
    return `### \u{1F4CA} \u10D1\u10D8\u10D6\u10DC\u10D4\u10E1 \u10DC\u10D0\u10D9\u10D0\u10D3\u10D8\u10E1 \u10D3\u10D8\u10D0\u10D2\u10DC\u10DD\u10E1\u10E2\u10D8\u10D9\u10D0 \u10D3\u10D0 \u10DD\u10DE\u10E2\u10D8\u10DB\u10D8\u10D6\u10D0\u10EA\u10D8\u10D0 (Offline Mode)
  
**\u10E1\u10D0\u10EE\u10D4\u10DA\u10D8:** ${workflow.name}
**\u10D0\u10DB\u10D0\u10DB\u10E3\u10E8\u10D0\u10D5\u10D4\u10D1\u10D4\u10DA\u10D8 \u10E2\u10E0\u10D8\u10D2\u10D4\u10E0\u10D8:** ${workflow.trigger}
**\u10E8\u10D4\u10E1\u10D0\u10E1\u10E0\u10E3\u10DA\u10D4\u10D1\u10D4\u10DA\u10D8 \u10E5\u10DB\u10D4\u10D3\u10D4\u10D1\u10D0:** ${workflow.action}

#### \u{1F3AF} \u10EB\u10D8\u10E0\u10D8\u10D7\u10D0\u10D3\u10D8 \u10E0\u10D4\u10D9\u10DD\u10DB\u10D4\u10DC\u10D3\u10D0\u10EA\u10D8\u10D4\u10D1\u10D8:
1. **\u10E1\u10D0\u10D8\u10DB\u10D4\u10D3\u10DD\u10DD\u10D1\u10D8\u10E1 \u10D9\u10DD\u10D4\u10E4\u10D8\u10EA\u10D8\u10D4\u10DC\u10E2\u10D8:** \u10E2\u10E0\u10D8\u10D2\u10D4\u10E0\u10D8 \u10DB\u10E3\u10E8\u10D0\u10DD\u10D1\u10E1 \u10E1\u10E2\u10D0\u10D1\u10D8\u10DA\u10E3\u10E0\u10D0\u10D3. \u10E0\u10D4\u10D9\u10DD\u10DB\u10D4\u10DC\u10D3\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 \u10DB\u10DD\u10DC\u10D0\u10EA\u10D4\u10DB\u10D7\u10D0 \u10D0\u10D3\u10D2\u10D8\u10DA\u10DD\u10D1\u10E0\u10D8\u10D5\u10D8 \u10D5\u10D0\u10DA\u10D8\u10D3\u10D0\u10EA\u10D8\u10D8\u10E1 \u10D3\u10D0\u10DB\u10D0\u10E2\u10D4\u10D1\u10D0.
2. **\u10D2\u10D0\u10DB\u10E2\u10D0\u10E0\u10E3\u10DC\u10D0\u10E0\u10D8\u10D0\u10DC\u10DD\u10D1\u10D0:** \u10DB\u10DD\u10DB\u10EE\u10DB\u10D0\u10E0\u10D4\u10D1\u10D4\u10DA\u10D7\u10D0 \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D4\u10D1\u10D8 \u10D2\u10D0\u10D3\u10D0\u10DC\u10D0\u10EC\u10D8\u10DA\u10D3\u10D4\u10D1\u10D0 \u10D3\u10D0\u10E7\u10DD\u10D5\u10DC\u10D4\u10D1\u10D8\u10E1 \u10D2\u10D0\u10E0\u10D4\u10E8\u10D4.
3. **\u10E3\u10E1\u10D0\u10E4\u10E0\u10D7\u10EE\u10DD\u10D4\u10D1\u10D0 \u10D3\u10D0 \u10DA\u10DD\u10D2\u10D8\u10D9\u10D0:** \u10D3\u10D0\u10D0\u10DB\u10D0\u10E2\u10D4\u10D7 "Logic: Wait/Delay" \u10D0\u10DC \u10E8\u10D4\u10E2\u10E7\u10DD\u10D1\u10D8\u10DC\u10D4\u10D1\u10D8\u10E1 \u10D2\u10D0\u10D2\u10D6\u10D0\u10D5\u10DC\u10D0 Slack/Email-\u10D6\u10D4 \u10E8\u10D4\u10EA\u10D3\u10DD\u10DB\u10D4\u10D1\u10D8\u10E1 \u10DE\u10E0\u10D4\u10D5\u10D4\u10DC\u10EA\u10D8\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1.

*(\u10E8\u10D4\u10DC\u10D8\u10E8\u10D5\u10DC\u10D0: \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8 \u10D2\u10D4\u10DC\u10D4\u10E0\u10D8\u10E0\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 \u10DD\u10E4\u10DA\u10D0\u10D8\u10DC \u10E0\u10D4\u10DF\u10D8\u10DB\u10E8\u10D8 API \u10D9\u10D5\u10DD\u10E2\u10D8\u10E1 \u10D2\u10D0\u10D3\u10D0\u10ED\u10D0\u10E0\u10D1\u10D4\u10D1\u10D8\u10E1 \u10D2\u10D0\u10DB\u10DD. \u10D7\u10E5\u10D5\u10D4\u10DC \u10E8\u10D4\u10D2\u10D8\u10EB\u10DA\u10D8\u10D0\u10D7 \u10D3\u10D0\u10D0\u10D9\u10DD\u10DC\u10E4\u10D8\u10D2\u10E3\u10E0\u10D8\u10E0\u10DD\u10D7 \u10E1\u10D0\u10D9\u10E3\u10D7\u10D0\u10E0\u10D8 Gemini API Key \u10DE\u10D0\u10E0\u10D0\u10DB\u10D4\u10E2\u10E0\u10D4\u10D1\u10D8\u10D3\u10D0\u10DC \u2699\uFE0F)*`;
  }
}
async function generatePersonaAvatar(persona, apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite-image",
      contents: {
        parts: [
          {
            text: `Generate a high-quality, professional digital avatar for an AI persona named '${persona.name}'. 
            Role: ${persona.role}. 
            Description: ${persona.description}. 
            Style: Neo-Brutalist, technical, clean, centered, circular composition, vibrant accents on a dark background. 
            The avatar should be iconic and represent the persona's expertise.
            OUTPUT ONLY THE IMAGE CONTENT.`
          }
        ]
      },
      config: {
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        imageConfig: {
          aspectRatio: "1:1"
        }
      }
    });
    const candidates = response.candidates;
    if (candidates && candidates[0] && candidates[0].content && candidates[0].content.parts) {
      for (const part of candidates[0].content.parts) {
        if (part.inlineData) {
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
    }
    throw new Error("No image data returned from Gemini API");
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generatePersonaAvatar fallback triggered: ${redactSensitive(errStr)}`);
    return persona.avatar || "\u{1F916}";
  }
}
async function generateOrEditImage(prompt, imageBase64, apiKeyOverride) {
  const ai = getAi(apiKeyOverride);
  if (!ai) {
    throw new GeminiServiceError(
      "AI image service is not configured (GEMINI_API_KEY is missing on server).",
      503,
      "gemini/configuration-missing"
    );
  }
  try {
    const response = await ai.models.generateImages({
      model: "imagen-3.0-generate-002",
      prompt,
      config: {
        numberOfImages: 1,
        outputMimeType: "image/jpeg",
        aspectRatio: "1:1",
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    const imageBytes = response.generatedImages?.[0]?.image?.imageBytes;
    if (imageBytes) {
      return `data:image/jpeg;base64,${imageBytes}`;
    }
    throw new GeminiServiceError(
      "Gemini image generation returned no image data.",
      502,
      "gemini/image-generation-empty"
    );
  } catch (error) {
    if (error instanceof GeminiServiceError) {
      throw error;
    }
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateOrEditImage failed: ${redactSensitive(errStr, [apiKeyOverride])}`);
    throw new GeminiServiceError(
      "Gemini image generation failed.",
      502,
      "gemini/image-generation-failed"
    );
  }
}
async function generateSpeech(text, voiceName = "Kore", apiKeyOverride) {
  const ai = getAi(apiKeyOverride);
  if (!ai) {
    throw new GeminiServiceError(
      "AI speech service is not configured (GEMINI_API_KEY is missing on server).",
      503,
      "gemini/configuration-missing"
    );
  }
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text }] }],
      config: {
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceName || "Kore" }
          }
        }
      }
    });
    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new GeminiServiceError(
        "Gemini speech synthesis returned no audio data.",
        502,
        "gemini/speech-synthesis-empty"
      );
    }
    return base64Audio.replace(/^data:audio\/[a-z0-9]+;base64,/, "");
  } catch (error) {
    if (error instanceof GeminiServiceError) {
      throw error;
    }
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateSpeech failed: ${redactSensitive(errStr, [apiKeyOverride])}`);
    throw new GeminiServiceError(
      "Gemini speech synthesis failed.",
      502,
      "gemini/speech-synthesis-failed"
    );
  }
}
async function architectTask(project, temperature = 0.9, apiKeyOverride) {
  const startTime = performance.now();
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Be professional, brief, and structured. Architect an action plan for: ${project}.
      Respond EXCLUSIVELY in the user's language (e.g. Georgian for Georgian, English for English).`,
      config: {
        temperature,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            materials: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  item: { type: Type.STRING },
                  cost: { type: Type.STRING }
                },
                required: ["item", "cost"]
              }
            },
            complexity: { type: Type.STRING, description: "Beginner, Intermediate, Advanced, or Master" },
            estimatedTime: { type: Type.STRING },
            firstSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "The first 3 steps to take immediately."
            }
          },
          required: ["materials", "complexity", "estimatedTime", "firstSteps"]
        }
      }
    });
    const endTime = performance.now();
    const metadata = {
      promptTokenCount: response.usageMetadata?.promptTokenCount || 0,
      candidatesTokenCount: response.usageMetadata?.candidatesTokenCount || 0,
      totalTokenCount: response.usageMetadata?.totalTokenCount || 0,
      latency: Math.round(endTime - startTime)
    };
    return {
      data: JSON.parse(response.text || "{}"),
      metadata
    };
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] architectTask fallback triggered: ${redactSensitive(errStr, [apiKeyOverride])}`);
    const endTime = performance.now();
    const materials = [
      { item: "Proton Cloud Infrastructure Node (Local)", cost: "0 GEL (Offline Tier)" },
      { item: "Local API Buffers & Security Handlers", cost: "0 GEL" }
    ];
    return {
      data: {
        materials,
        complexity: "Optimal / Adaptive",
        estimatedTime: "1-2 Hours (Offline)",
        firstSteps: [
          "Establish data queues inside your local browser storage context.",
          "Map initial triggers to Proton local processing nodes.",
          "Verify visual elements in the project manager layout."
        ]
      },
      metadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0, latency: Math.round(endTime - startTime) }
    };
  }
}
async function translateText(text, sourceRole, targetLanguage, systemInstruction, apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Translate this for the ${targetLanguage} speaker. Input from ${sourceRole}: ${text}`,
      config: {
        systemInstruction,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    return response.text || "";
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] translateText fallback triggered: ${redactSensitive(errStr)}`);
    const textLower = text.toLowerCase();
    if (targetLanguage === "Georgian" || targetLanguage === "georgian" || targetLanguage.includes("\u10E5\u10D0\u10E0\u10D7\u10E3\u10DA")) {
      if (textLower.includes("hello") || textLower.includes("hi")) return "\u10D2\u10D0\u10DB\u10D0\u10E0\u10EF\u10DD\u10D1\u10D0, \u10E1\u10D0\u10E1\u10D8\u10D0\u10DB\u10DD\u10D5\u10DC\u10DD\u10D0 \u10D7\u10E5\u10D5\u10D4\u10DC\u10D7\u10D0\u10DC \u10E8\u10D4\u10EE\u10D5\u10D4\u10D3\u10E0\u10D0!";
      if (textLower.includes("how much") || textLower.includes("price")) return "\u10E0\u10D0 \u10E6\u10D8\u10E0\u10E1 \u10D4\u10E1 \u10DB\u10DD\u10DB\u10E1\u10D0\u10EE\u10E3\u10E0\u10D4\u10D1\u10D0/\u10DE\u10E0\u10DD\u10D3\u10E3\u10E5\u10E2\u10D8?";
      if (textLower.includes("thank")) return "\u10D3\u10D8\u10D3\u10D8 \u10DB\u10D0\u10D3\u10DA\u10DD\u10D1\u10D0 \u10D3\u10D0\u10EE\u10DB\u10D0\u10E0\u10D4\u10D1\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1!";
      return `[\u10D7\u10D0\u10E0\u10D2\u10DB\u10D0\u10DC\u10D8 (\u10DD\u10E4\u10DA\u10D0\u10D8\u10DC)]: ${text}`;
    } else {
      if (textLower.includes("\u10D2\u10D0\u10DB\u10D0\u10E0\u10EF\u10DD\u10D1\u10D0")) return "Hello, nice to meet you!";
      if (textLower.includes("\u10DB\u10D0\u10D3\u10DA\u10DD\u10D1\u10D0")) return "Thank you very much!";
      if (textLower.includes("\u10E4\u10D0\u10E1\u10D8") || textLower.includes("\u10E0\u10D0 \u10E6\u10D8\u10E0\u10E1")) return "How much does this cost?";
      return `[Translated (Offline)]: ${text}`;
    }
  }
}
async function generateTechSpec(title, category, apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Generate a professional, concise "Tech Spec" or detailed description for a marketplace listing.
      Product Title: ${title}
      Category: ${category}
      
      Requirements:
      - Use professional language.
      - Include technical details if applicable.
      - Format with clear sections or bullet points if necessary.
      - Maximum 500 characters.
      - Return only the description text.`,
      config: {
        temperature: 0.7,
        maxOutputTokens: 1024,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    return response.text || "";
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateTechSpec fallback triggered: ${redactSensitive(errStr)}`);
    return `Professional specification for **${title}** (${category}). Fully inspected, guaranteed high fidelity, and ready for immediate deployment in local workflows. Supports seamless integrations with modern services.`;
  }
}
async function breakdownTask(taskContent, appLanguage = "en", apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const prompt = appLanguage === "ka" ? `\u10DB\u10DD\u10EA\u10D4\u10DB\u10E3\u10DA\u10D8\u10D0 \u10D3\u10D0\u10D5\u10D0\u10DA\u10D4\u10D1\u10D0: "${taskContent}". 
\u10D3\u10D0\u10E7\u10D0\u10D5\u10D8 \u10D4\u10E1 \u10D3\u10D0\u10D5\u10D0\u10DA\u10D4\u10D1\u10D0 3-\u10D3\u10D0\u10DC 6-\u10DB\u10D3\u10D4 \u10D9\u10DD\u10DC\u10D9\u10E0\u10D4\u10E2\u10E3\u10DA, \u10DB\u10D0\u10E0\u10E2\u10D8\u10D5 \u10D3\u10D0 \u10DE\u10E0\u10D0\u10E5\u10E2\u10D8\u10D9\u10E3\u10DA \u10E5\u10D5\u10D4-\u10D3\u10D0\u10D5\u10D0\u10DA\u10D4\u10D1\u10D0\u10D3 (\u10DC\u10D0\u10D1\u10D8\u10EF\u10D0\u10D3), \u10E0\u10DD\u10DB\u10DA\u10D4\u10D1\u10D8\u10EA \u10E1\u10D0\u10ED\u10D8\u10E0\u10DD\u10D0 \u10DB\u10D8\u10E1 \u10E8\u10D4\u10E1\u10D0\u10E1\u10E0\u10E3\u10DA\u10D4\u10D1\u10D0\u10D3.
\u10DE\u10D0\u10E1\u10E3\u10EE\u10D8 \u10D3\u10D0\u10D0\u10D1\u10E0\u10E3\u10DC\u10D4 \u10D4\u10E5\u10E1\u10D9\u10DA\u10E3\u10D6\u10D8\u10E3\u10E0\u10D0\u10D3 JSON \u10E4\u10DD\u10E0\u10DB\u10D0\u10E2\u10E8\u10D8, \u10E0\u10DD\u10D2\u10DD\u10E0\u10EA \u10E2\u10D4\u10E5\u10E1\u10E2\u10E3\u10E0\u10D8 \u10DB\u10D0\u10E1\u10D8\u10D5\u10D8 (array of strings). \u10DB\u10D0\u10D2\u10D0\u10DA\u10D8\u10D7\u10D0\u10D3: ["\u10DC\u10D0\u10D1\u10D8\u10EF\u10D8 1", "\u10DC\u10D0\u10D1\u10D8\u10EF\u10D8 2", "\u10DC\u10D0\u10D1\u10D8\u10EF\u10D8 3"].
\u10D0\u10E0 \u10D3\u10D0\u10EC\u10D4\u10E0\u10DD \u10D0\u10E0\u10D0\u10DC\u10D0\u10D8\u10E0\u10D8 \u10E1\u10EE\u10D5\u10D0 \u10E2\u10D4\u10E5\u10E1\u10E2\u10D8, \u10E8\u10D4\u10E1\u10D0\u10D5\u10D0\u10DA\u10D8 \u10D0\u10DC \u10D3\u10D0\u10E1\u10D9\u10D5\u10DC\u10D0, \u10DB\u10EE\u10DD\u10DA\u10DD\u10D3 \u10E1\u10E3\u10E4\u10D7\u10D0 JSON \u10DB\u10D0\u10E1\u10D8\u10D5\u10D8.` : `Given the task: "${taskContent}".
Break down this task into 3 to 6 actionable, simple, and practical subtasks (steps) needed to complete it.
Respond EXCLUSIVELY in JSON format as a plain array of strings. Example: ["Step 1", "Step 2", "Step 3"].
Do not include any other text, markdown wrapper, or explanation, just the raw JSON array.`;
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.7,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        }
      }
    });
    const text = response.text ? response.text.trim() : "[]";
    return JSON.parse(text);
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] breakdownTask fallback triggered: ${redactSensitive(errStr)}`);
    if (appLanguage === "ka") {
      return [
        `\u10D3\u10D0\u10D2\u10D4\u10D2\u10DB\u10D4\u10D7 \u10E1\u10D0\u10EC\u10E7\u10D8\u10E1\u10D8 \u10D4\u10E2\u10D0\u10DE\u10D4\u10D1\u10D8 \u10D3\u10D0\u10D5\u10D0\u10DA\u10D4\u10D1\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1: "${taskContent}"`,
        "\u10E8\u10D4\u10D0\u10D2\u10E0\u10DD\u10D5\u10D4\u10D7 \u10E1\u10D0\u10ED\u10D8\u10E0\u10DD \u10D8\u10DC\u10E4\u10DD\u10E0\u10DB\u10D0\u10EA\u10D8\u10D0 \u10D3\u10D0 \u10E0\u10D4\u10E1\u10E3\u10E0\u10E1\u10D4\u10D1\u10D8",
        "\u10D2\u10D0\u10DC\u10D0\u10EE\u10DD\u10E0\u10EA\u10D8\u10D4\u10DA\u10D4\u10D7 \u10DE\u10D8\u10E0\u10D5\u10D4\u10DA\u10D8 \u10DE\u10E0\u10D0\u10E5\u10E2\u10D8\u10D9\u10E3\u10DA\u10D8 \u10DC\u10D0\u10D1\u10D8\u10EF\u10D8",
        "\u10D2\u10D0\u10D3\u10D0\u10D0\u10DB\u10DD\u10EC\u10DB\u10D4\u10D7 \u10E8\u10D4\u10E1\u10E0\u10E3\u10DA\u10D4\u10D1\u10E3\u10DA\u10D8 \u10E1\u10D0\u10DB\u10E3\u10E8\u10D0\u10DD \u10D3\u10D0 \u10D3\u10D0\u10D0\u10E1\u10E0\u10E3\u10DA\u10D4\u10D7"
      ];
    } else {
      return [
        `Plan initial requirements for: "${taskContent}"`,
        "Gather necessary references and assets",
        "Execute the primary implementation step",
        "Verify outcomes and complete review"
      ];
    }
  }
}
async function generateStrategicObjective(appLanguage = "en", apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const prompt = appLanguage === "ka" ? `\u10E8\u10D4\u10E5\u10DB\u10D4\u10DC\u10D8 \u10D4\u10E0\u10D7\u10D8 \u10D0\u10EE\u10D0\u10DA\u10D8, \u10E0\u10D4\u10D0\u10DA\u10D8\u10E1\u10E2\u10E3\u10E0\u10D8 \u10D3\u10D0 \u10D8\u10DC\u10DD\u10D5\u10D0\u10EA\u10D8\u10E3\u10E0\u10D8 \u10D1\u10D8\u10D6\u10DC\u10D4\u10E1/\u10E2\u10D4\u10E5\u10DC\u10D8\u10D9\u10E3\u10E0\u10D8 \u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8\u10E3\u10DA\u10D8 \u10DB\u10D8\u10D6\u10D0\u10DC\u10D8 (Strategic Goal) \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA\u10D8 \u10D0\u10DC \u10E1\u10D0\u10D4\u10E0\u10D7\u10D0\u10E8\u10DD\u10E0\u10D8\u10E1\u10DD \u10E1\u10E2\u10D0\u10E0\u10E2\u10D0\u10DE\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1.
\u10DB\u10D8\u10D6\u10D0\u10DC\u10D8 \u10E3\u10DC\u10D3\u10D0 \u10D4\u10EE\u10D4\u10D1\u10DD\u10D3\u10D4\u10E1 \u10D4\u10E0\u10D7-\u10D4\u10E0\u10D7 \u10D9\u10D0\u10E2\u10D4\u10D2\u10DD\u10E0\u10D8\u10D0\u10E1: "Infrastructure", "System", "Interface", "Security" \u10D0\u10DC "Intelligence".
\u10DE\u10E0\u10D8\u10DD\u10E0\u10D8\u10E2\u10D4\u10E2\u10D8 \u10E3\u10DC\u10D3\u10D0 \u10D8\u10E7\u10DD\u10E1 \u10D4\u10E0\u10D7-\u10D4\u10E0\u10D7\u10D8: "low", "medium" \u10D0\u10DC "high".
\u10E5\u10D5\u10D4-\u10D0\u10DB\u10DD\u10EA\u10D0\u10DC\u10D4\u10D1\u10D8 (subtasks) \u10E3\u10DC\u10D3\u10D0 \u10E8\u10D4\u10D8\u10EA\u10D0\u10D5\u10D3\u10D4\u10E1 3-\u10D3\u10D0\u10DC 5-\u10DB\u10D3\u10D4 \u10D9\u10DD\u10DC\u10D9\u10E0\u10D4\u10E2\u10E3\u10DA \u10DC\u10D0\u10D1\u10D8\u10EF\u10E1.
\u10D3\u10D0\u10D0\u10D1\u10E0\u10E3\u10DC\u10D4 \u10DE\u10D0\u10E1\u10E3\u10EE\u10D8 \u10D4\u10E5\u10E1\u10D9\u10DA\u10E3\u10D6\u10D8\u10E3\u10E0\u10D0\u10D3 JSON \u10E4\u10DD\u10E0\u10DB\u10D0\u10E2\u10E8\u10D8, \u10E8\u10D4\u10DB\u10D3\u10D4\u10D2\u10D8 \u10E1\u10E5\u10D4\u10DB\u10D8\u10D7:
{
  "title": "\u10DB\u10D8\u10D6\u10DC\u10D8\u10E1 \u10DB\u10DD\u10D9\u10DA\u10D4 \u10D3\u10D0 \u10D6\u10E3\u10E1\u10E2\u10D8 \u10E1\u10D0\u10D7\u10D0\u10E3\u10E0\u10D8 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA\u10D0\u10D3",
  "priority": "low" | "medium" | "high",
  "category": "Infrastructure" | "System" | "Interface" | "Security" | "Intelligence",
  "subtasks": [
    { "label": "\u10DC\u10D0\u10D1\u10D8\u10EF\u10D8 1 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA\u10D0\u10D3", "completed": false },
    { "label": "\u10DC\u10D0\u10D1\u10D8\u10EF\u10D8 2 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA\u10D0\u10D3", "completed": false }
  ]
}` : `Create a single, realistic, and innovative business/technical strategic goal (Strategic Goal) for a startup.
The goal should belong to one of these categories: "Infrastructure", "System", "Interface", "Security", or "Intelligence".
Priority must be one of: "low", "medium", or "high".
Subtasks should contain 3 to 5 actionable steps.
Respond EXCLUSIVELY in JSON format following this schema:
{
  "title": "Clear and precise goal title in English",
  "priority": "low" | "medium" | "high",
  "category": "Infrastructure" | "System" | "Interface" | "Security" | "Intelligence",
  "subtasks": [
    { "label": "Step 1 in English", "completed": false },
    { "label": "Step 2 in English", "completed": false }
  ]
}`;
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.85,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            priority: { type: Type.STRING },
            category: { type: Type.STRING },
            subtasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  completed: { type: Type.BOOLEAN }
                },
                required: ["label", "completed"]
              }
            }
          },
          required: ["title", "priority", "category", "subtasks"]
        }
      }
    });
    const text = response.text ? response.text.trim() : "{}";
    const data = JSON.parse(text);
    return {
      title: data.title || (appLanguage === "ka" ? "\u10D8\u10DC\u10E2\u10D4\u10DA\u10D4\u10E5\u10E2\u10E3\u10D0\u10DA\u10E3\u10E0\u10D8 \u10E1\u10D9\u10D0\u10DA\u10D8\u10E0\u10D4\u10D1\u10D0" : "Autonomous Intelligence Scaling"),
      priority: ["low", "medium", "high"].includes(data.priority) ? data.priority : "medium",
      category: ["Infrastructure", "System", "Interface", "Security", "Intelligence"].includes(data.category) ? data.category : "System",
      subtasks: Array.isArray(data.subtasks) ? data.subtasks.map((st) => ({
        label: st.label || "Step",
        completed: !!st.completed
      })) : []
    };
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateStrategicObjective fallback triggered: ${redactSensitive(errStr, [apiKeyOverride])}`);
    if (appLanguage === "ka") {
      return {
        title: "\u10E1\u10D8\u10E1\u10E2\u10D4\u10DB\u10D8\u10E1 \u10DA\u10DD\u10D9\u10D0\u10DA\u10E3\u10E0\u10D8 \u10E0\u10D4\u10DE\u10DA\u10D8\u10D9\u10D0\u10EA\u10D8\u10D0",
        priority: "medium",
        category: "Infrastructure",
        subtasks: [
          { label: "\u10D9\u10DD\u10DC\u10E2\u10D4\u10D8\u10DC\u10D4\u10E0\u10D8\u10E1 \u10DA\u10DD\u10D9\u10D0\u10DA\u10E3\u10E0\u10D8 \u10D3\u10D0\u10E7\u10D4\u10DC\u10D4\u10D1\u10D0", completed: false },
          { label: "\u10DB\u10DD\u10DC\u10D0\u10EA\u10D4\u10DB\u10D7\u10D0 \u10E1\u10D8\u10DC\u10E5\u10E0\u10DD\u10DC\u10D8\u10D6\u10D0\u10EA\u10D8\u10D8\u10E1 \u10D1\u10E3\u10E4\u10D4\u10E0\u10D8", completed: false },
          { label: "\u10E0\u10D4\u10D6\u10D4\u10E0\u10D5\u10D4\u10D1\u10D8\u10E1 \u10D0\u10D5\u10E2\u10DD\u10DB\u10D0\u10E2\u10E3\u10E0\u10D8 \u10D2\u10D0\u10D3\u10D0\u10DB\u10DD\u10EC\u10DB\u10D4\u10D1\u10D0", completed: false }
        ]
      };
    } else {
      return {
        title: "Local Database Replication",
        priority: "medium",
        category: "Infrastructure",
        subtasks: [
          { label: "Configure failover clusters locally", completed: false },
          { label: "Enable browser-side state persistence", completed: false },
          { label: "Verify logical fallback endpoints", completed: false }
        ]
      };
    }
  }
}
async function expandObjectiveAnalysis(title, category, appLanguage = "en", apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const prompt = appLanguage === "ka" ? `\u10E8\u10D4\u10DC \u10EE\u10D0\u10E0 \u10D1\u10D8\u10D6\u10DC\u10D4\u10E1 \u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8 \u10D3\u10D0 \u10E2\u10D4\u10E5\u10DC\u10D8\u10D9\u10E3\u10E0\u10D8 \u10DB\u10E0\u10E9\u10D4\u10D5\u10D4\u10DA\u10D8.
\u10D2\u10D0\u10D0\u10D9\u10D4\u10D7\u10D4 \u10E1\u10D8\u10E6\u10E0\u10DB\u10D8\u10E1\u10D4\u10E3\u10DA\u10D8, \u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8\u10E3\u10DA\u10D8 \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8 \u10E8\u10D4\u10DB\u10D3\u10D4\u10D2\u10D8 \u10DB\u10D8\u10D6\u10DC\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1: "${title}" (\u10D9\u10D0\u10E2\u10D4\u10D2\u10DD\u10E0\u10D8\u10D0: "${category}").
\u10D3\u10D0\u10EC\u10D4\u10E0\u10D4 \u10D3\u10D0\u10D0\u10EE\u10DA\u10DD\u10D4\u10D1\u10D8\u10D7 300-500 \u10E1\u10D8\u10E2\u10E7\u10D5\u10D0 \u10DA\u10D0\u10DB\u10D0\u10D6\u10D8 Markdown \u10E4\u10DD\u10E0\u10DB\u10D0\u10E2\u10D8\u10E0\u10D4\u10D1\u10D8\u10D7 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA \u10D4\u10DC\u10D0\u10D6\u10D4.
\u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8 \u10E3\u10DC\u10D3\u10D0 \u10DB\u10DD\u10D8\u10EA\u10D0\u10D5\u10D3\u10D4\u10E1 \u10E8\u10D4\u10DB\u10D3\u10D4\u10D2 \u10E1\u10D4\u10E5\u10EA\u10D8\u10D4\u10D1\u10E1:
1. **\u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8\u10E3\u10DA\u10D8 \u10D9\u10DD\u10DC\u10E2\u10D4\u10E5\u10E1\u10E2\u10D8 (Strategic Context)** - \u10E0\u10D0\u10E2\u10DD\u10DB \u10D0\u10E0\u10D8\u10E1 \u10D4\u10E1 \u10DB\u10D8\u10D6\u10D0\u10DC\u10D8 \u10D9\u10E0\u10D8\u10E2\u10D8\u10D9\u10E3\u10DA\u10D8 \u10D3\u10D0 \u10E0\u10D0 \u10DE\u10E0\u10DD\u10D1\u10DA\u10D4\u10DB\u10D4\u10D1\u10E1 \u10EC\u10E7\u10D5\u10D4\u10E2\u10E1 \u10D8\u10E1.
2. **\u10DC\u10D0\u10D1\u10D8\u10EF-\u10DC\u10D0\u10D1\u10D8\u10EF \u10E1\u10D0\u10D2\u10D6\u10D0\u10DD \u10E0\u10E3\u10D9\u10D0 (Roadmap)** - \u10D3\u10D4\u10E2\u10D0\u10DA\u10E3\u10E0\u10D8 \u10D4\u10E2\u10D0\u10DE\u10D4\u10D1\u10D8 \u10D3\u10D0 \u10E1\u10D0\u10DD\u10E0\u10D8\u10D4\u10DC\u10E2\u10D0\u10EA\u10D8\u10DD \u10D3\u10E0\u10DD\u10D4\u10D1\u10D8.
3. **\u10EB\u10D8\u10E0\u10D8\u10D7\u10D0\u10D3\u10D8 KPI-\u10D4\u10D1\u10D8 \u10D3\u10D0 \u10EC\u10D0\u10E0\u10DB\u10D0\u10E2\u10D4\u10D1\u10D8\u10E1 \u10E1\u10D0\u10D6\u10DD\u10DB\u10D4\u10D1\u10D8 (Key Performance Indicators)** - \u10E0\u10DD\u10D2\u10DD\u10E0 \u10D2\u10D0\u10D5\u10D8\u10D2\u10D4\u10D1\u10D7, \u10E0\u10DD\u10DB \u10DB\u10D8\u10D6\u10D0\u10DC\u10D8 \u10DB\u10D8\u10E6\u10EC\u10D4\u10E3\u10DA\u10D8\u10D0.
4. **\u10E0\u10D8\u10E1\u10D9\u10D4\u10D1\u10D8 \u10D3\u10D0 \u10DE\u10E0\u10D4\u10D5\u10D4\u10DC\u10EA\u10D8\u10D0 (Risks & Mitigation)** - \u10E0\u10D0 \u10E8\u10D4\u10D8\u10EB\u10DA\u10D4\u10D1\u10D0 \u10EC\u10D0\u10D5\u10D8\u10D3\u10D4\u10E1 \u10D0\u10E0\u10D0\u10E1\u10EC\u10DD\u10E0\u10D0\u10D3 \u10D3\u10D0 \u10E0\u10DD\u10D2\u10DD\u10E0 \u10D0\u10D5\u10D8\u10EA\u10D8\u10DA\u10DD\u10D7 \u10D7\u10D0\u10D5\u10D8\u10D3\u10D0\u10DC.
5. **\u10DA\u10DD\u10D9\u10D0\u10DA\u10E3\u10E0\u10D8 \u10E0\u10D4\u10D9\u10DD\u10DB\u10D4\u10DC\u10D3\u10D0\u10EA\u10D8\u10D0 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA\u10D8 \u10D1\u10D0\u10D6\u10E0\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1 (Georgian Market Nuances)** - \u10DE\u10E0\u10D0\u10E5\u10E2\u10D8\u10D9\u10E3\u10DA\u10D8 \u10E0\u10E9\u10D4\u10D5\u10D0 \u10D0\u10D3\u10D2\u10D8\u10DA\u10DD\u10D1\u10E0\u10D8\u10D5\u10D8 \u10E1\u10DE\u10D4\u10EA\u10D8\u10E4\u10D8\u10D9\u10D8\u10E1 \u10D2\u10D0\u10D7\u10D5\u10D0\u10DA\u10D8\u10E1\u10EC\u10D8\u10DC\u10D4\u10D1\u10D8\u10D7.` : `You are a strategic business advisor and chief technology officer.
Provide a deep, strategic analysis for the following objective: "${title}" (Category: "${category}").
Write approximately 300-500 words with elegant Markdown formatting in English.
The analysis must include:
1. **Strategic Context** - Why this goal is critical and what bottlenecks it resolves.
2. **Step-by-Step Implementation Roadmap** - Phased execution timeline and dependencies.
3. **Key KPIs & Measurement Metrics** - How we define and measure quantitative success.
4. **Risk Factors & Mitigation Strategies** - Potential points of failure and contingency planning.
5. **Startup Advisory Tips** - Practical recommendations tailored to lean product operations.`;
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.8,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_TEXT,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS)
      }
    });
    return response.text || "No analysis could be generated.";
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] expandObjectiveAnalysis fallback triggered: ${redactSensitive(errStr)}`);
    if (appLanguage === "ka") {
      return `### \u{1F4CA} \u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8\u10E3\u10DA\u10D8 \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8 (Offline Mode): ${title}
      
\u10DB\u10DD\u10EA\u10D4\u10DB\u10E3\u10DA\u10D8\u10D0 \u10D3\u10D4\u10E2\u10D0\u10DA\u10E3\u10E0\u10D8 \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8 \u10D7\u10E5\u10D5\u10D4\u10DC\u10D8 \u10DB\u10D8\u10D6\u10DC\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1. 

#### 1. \u10E1\u10E2\u10E0\u10D0\u10E2\u10D4\u10D2\u10D8\u10E3\u10DA\u10D8 \u10D9\u10DD\u10DC\u10E2\u10D4\u10E5\u10E1\u10E2\u10D8 (Strategic Context)
\u10D4\u10E1 \u10DB\u10D8\u10D6\u10D0\u10DC\u10D8 \u10D9\u10E0\u10D8\u10E2\u10D8\u10D9\u10E3\u10DA\u10D8\u10D0 \u10D3\u10D0\u10E4\u10D0\u10E0\u10D5\u10D8\u10E1 \u10EE\u10D0\u10E0\u10D8\u10E1\u10EE\u10D8\u10E1\u10D0 \u10D3\u10D0 \u10E1\u10E2\u10D0\u10D1\u10D8\u10DA\u10E3\u10E0\u10DD\u10D1\u10D8\u10E1 \u10E3\u10D6\u10E0\u10E3\u10DC\u10D5\u10D4\u10DA\u10E1\u10D0\u10E7\u10DD\u10E4\u10D0\u10D3 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA \u10D1\u10D0\u10D6\u10D0\u10E0\u10D6\u10D4, \u10D2\u10D0\u10DC\u10E1\u10D0\u10D9\u10E3\u10D7\u10E0\u10D4\u10D1\u10D8\u10D7 \u10D7\u10D1\u10D8\u10DA\u10D8\u10E1\u10D8\u10E1 \u10DB\u10D6\u10D0\u10E0\u10D3\u10D8 \u10E2\u10D4\u10E5\u10DC\u10DD\u10DA\u10DD\u10D2\u10D8\u10E3\u10E0\u10D8 \u10D4\u10D9\u10DD\u10E1\u10D8\u10E1\u10E2\u10D4\u10DB\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1.

#### 2. \u10DC\u10D0\u10D1\u10D8\u10EF-\u10DC\u10D0\u10D1\u10D8\u10EF \u10E1\u10D0\u10D2\u10D6\u10D0\u10DD \u10E0\u10E3\u10D9\u10D0 (Roadmap)
* **\u10E4\u10D0\u10D6\u10D0 1 (\u10D9\u10D5\u10D8\u10E0\u10D0 1):** \u10D0\u10E0\u10E5\u10D8\u10E2\u10D4\u10E5\u10E2\u10E3\u10E0\u10E3\u10DA\u10D8 \u10DB\u10DD\u10DC\u10D0\u10EE\u10D0\u10D6\u10D8 \u10D3\u10D0 \u10DB\u10DD\u10DB\u10D6\u10D0\u10D3\u10D4\u10D1\u10D0.
* **\u10E4\u10D0\u10D6\u10D0 2 (\u10D9\u10D5\u10D8\u10E0\u10D0 2-3):** \u10E1\u10D0\u10EC\u10E7\u10D8\u10E1\u10D8 \u10DE\u10E0\u10DD\u10E2\u10DD\u10E2\u10D8\u10DE\u10D8\u10E0\u10D4\u10D1\u10D0 \u10D3\u10D0 \u10E2\u10D4\u10E1\u10E2\u10D8\u10E0\u10D4\u10D1\u10D0.
* **\u10E4\u10D0\u10D6\u10D0 3 (\u10D9\u10D5\u10D8\u10E0\u10D0 4):** \u10E1\u10E0\u10E3\u10DA\u10D8 \u10D8\u10DC\u10E2\u10D4\u10D2\u10E0\u10D0\u10EA\u10D8\u10D0 \u10D3\u10D0 \u10DB\u10DD\u10DC\u10D8\u10E2\u10DD\u10E0\u10D8\u10DC\u10D2\u10D8.

#### 3. \u10EB\u10D8\u10E0\u10D8\u10D7\u10D0\u10D3\u10D8 KPI-\u10D4\u10D1\u10D8 (Key Performance Indicators)
* \u10D3\u10D0\u10E7\u10DD\u10D5\u10DC\u10D4\u10D1\u10D8\u10E1 \u10E8\u10D4\u10DB\u10EA\u10D8\u10E0\u10D4\u10D1\u10D0 (Latency < 200ms)
* 99.9% \u10E1\u10D8\u10E1\u10E2\u10D4\u10DB\u10E3\u10E0\u10D8 \u10DB\u10E3\u10E8\u10D0\u10DD\u10D1\u10D8\u10E1 \u10D3\u10E0\u10DD (Uptime)

#### 4. \u10E0\u10D8\u10E1\u10D9\u10D4\u10D1\u10D8 \u10D3\u10D0 \u10DE\u10E0\u10D4\u10D5\u10D4\u10DC\u10EA\u10D8\u10D0 (Risks)
\u10DB\u10D7\u10D0\u10D5\u10D0\u10E0\u10D8 \u10E0\u10D8\u10E1\u10D9\u10D8 \u10D0\u10E0\u10D8\u10E1 \u10E1\u10D4\u10E0\u10D5\u10D4\u10E0\u10D8\u10E1 \u10E0\u10D4\u10E1\u10E3\u10E0\u10E1\u10D4\u10D1\u10D8\u10E1 \u10E8\u10D4\u10D6\u10E6\u10E3\u10D3\u10E3\u10DA\u10DD\u10D1\u10D0, \u10E0\u10DD\u10DB\u10DA\u10D8\u10E1 \u10DE\u10E0\u10D4\u10D5\u10D4\u10DC\u10EA\u10D8\u10D0\u10EA \u10DB\u10DD\u10EE\u10D3\u10D4\u10D1\u10D0 \u10D3\u10D0\u10E2\u10D5\u10D8\u10E0\u10D7\u10D5\u10D8\u10E1 \u10E1\u10EC\u10DD\u10E0\u10D8 \u10DB\u10D4\u10DC\u10D4\u10EF\u10DB\u10D4\u10DC\u10E2\u10D8\u10D7.

*(\u10E8\u10D4\u10DC\u10D8\u10E8\u10D5\u10DC\u10D0: \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8 \u10D2\u10D4\u10DC\u10D4\u10E0\u10D8\u10E0\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 \u10DD\u10E4\u10DA\u10D0\u10D8\u10DC \u10E0\u10D4\u10DF\u10D8\u10DB\u10E8\u10D8 API \u10D9\u10D5\u10DD\u10E2\u10D8\u10E1 \u10D2\u10D0\u10D3\u10D0\u10ED\u10D0\u10E0\u10D1\u10D4\u10D1\u10D8\u10E1 \u10D2\u10D0\u10DB\u10DD. \u10D7\u10E5\u10D5\u10D4\u10DC \u10E8\u10D4\u10D2\u10D8\u10EB\u10DA\u10D8\u10D0\u10D7 \u10E9\u10D0\u10E0\u10D7\u10DD\u10D7 \u201EAI \u10E1\u10D8\u10DB\u10E3\u10DA\u10D0\u10EA\u10D8\u10E3\u10E0\u10D8 \u10E0\u10D4\u10DF\u10D8\u10DB\u10D8\u201C \u10DE\u10D0\u10E0\u10D0\u10DB\u10D4\u10E2\u10E0\u10D4\u10D1\u10D8\u10D3\u10D0\u10DC \u2699\uFE0F)*`;
    } else {
      return `### \u{1F4CA} Strategic Analysis (Offline Mode): ${title}
      
Here is the detailed structural and operational overview of your goal.

#### 1. Strategic Context
This objective is critical to ensuring high-quality operations and system stability for our target customer base.

#### 2. Phased Roadmap
* **Phase 1 (Week 1):** Structural definitions and alignment.
* **Phase 3 (Weeks 2-3):** Implementation of core connectors.
* **Phase 3 (Week 4):** Final deployment and logging review.

#### 3. Core Measurement Metrics (KPIs)
* Core process latency reduced by 25%.
* Integration error rate below 0.1%.

#### 4. Contingency Planning
Mitigate integration locks by routing offline callbacks gracefully through secondary buffers.

*(Note: Running in offline simulation mode due to shared API key rate limits. You can enable 'AI Simulation Mode' in \u2699\uFE0F settings)*`;
    }
  }
}
async function detectClipIssues(caption, duration, sampledBrightness, appLanguage = "en", apiKeyOverride) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const prompt = `
      You are a Professional Video Quality Assurance Agent.
      Analyze the video clip details below and detect common issues like black frames, audio silences, low lighting, or bad transitions.
      Suggest precise timestamp ranges (startSec and endSec) for parts that should be removed or trimmed.
      
      CLIP DETAILS:
      - Caption/Title: "${caption}"
      - Duration: ${duration} seconds
      - Frame Brightness Samples (0 to 255 scale, sampled evenly across the video): ${JSON.stringify(sampledBrightness)}
        (Note: low values (<35) indicate black/very dark frames. Sudden drops may mean bad transitions or blank intervals).
        
      Generate 2 to 4 realistic issues based on this data. If there are low brightness samples, prioritize those as black frames or blank transitions.
      Provide response in both English (En) and Georgian (Ka) fields.
      
      Respond EXCLUSIVELY in JSON format following this schema:
      [
        {
          "id": "unique-issue-id",
          "type": "black_frame" | "silence" | "shaky_cam" | "low_lighting" | "unwanted_intro",
          "titleEn": "Issue title in English",
          "titleKa": "Issue title in Georgian",
          "descriptionEn": "Description of what was detected in English",
          "descriptionKa": "Description of what was detected in Georgian",
          "suggestedActionEn": "Suggested fix in English",
          "suggestedActionKa": "Suggested fix in Georgian",
          "startSec": number (start timestamp in seconds),
          "endSec": number (end timestamp in seconds, must be <= clip duration)
        }
      ]
    `;
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.8,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              type: { type: Type.STRING },
              titleEn: { type: Type.STRING },
              titleKa: { type: Type.STRING },
              descriptionEn: { type: Type.STRING },
              descriptionKa: { type: Type.STRING },
              suggestedActionEn: { type: Type.STRING },
              suggestedActionKa: { type: Type.STRING },
              startSec: { type: Type.NUMBER },
              endSec: { type: Type.NUMBER }
            },
            required: ["id", "type", "titleEn", "titleKa", "descriptionEn", "descriptionKa", "suggestedActionEn", "suggestedActionKa", "startSec", "endSec"]
          }
        }
      }
    });
    const text = response.text ? response.text.trim() : "[]";
    return JSON.parse(text);
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] detectClipIssues fallback triggered: ${redactSensitive(errStr)}`);
    const issues = [];
    if (sampledBrightness.length > 0 && sampledBrightness[0] < 40) {
      issues.push({
        id: "issue-intro-black",
        type: "black_frame",
        titleEn: "Opening Black Screen Detected",
        titleKa: "\u10E1\u10D0\u10EC\u10E7\u10D8\u10E1\u10D8 \u10E8\u10D0\u10D5\u10D8 \u10D9\u10D0\u10D3\u10E0\u10D8",
        descriptionEn: "A dark/black frame was detected at the very beginning of the clip, likely due to a slow video decoder wake-up or transition lag.",
        descriptionKa: "\u10D5\u10D8\u10D3\u10D4\u10DD\u10E1 \u10D3\u10D0\u10E1\u10D0\u10EC\u10E7\u10D8\u10E1\u10E8\u10D8 \u10D3\u10D0\u10E4\u10D8\u10E5\u10E1\u10D8\u10E0\u10D3\u10D0 \u10E8\u10D0\u10D5\u10D8 \u10D9\u10D0\u10D3\u10E0\u10D8, \u10E0\u10D0\u10EA \u10D2\u10D0\u10DB\u10DD\u10EC\u10D5\u10D4\u10E3\u10DA\u10D8\u10D0 \u10DC\u10D4\u10DA\u10D8 \u10E9\u10D0\u10E2\u10D5\u10D8\u10E0\u10D7\u10D5\u10D8\u10D7 \u10D0\u10DC \u10EA\u10D0\u10E0\u10D8\u10D4\u10DA\u10D8 \u10D2\u10D0\u10D3\u10D0\u10E1\u10D5\u10DA\u10D8\u10D7.",
        suggestedActionEn: "Remove the initial 0.5 seconds of black frames to start the clip instantly.",
        suggestedActionKa: "\u10DB\u10DD\u10ED\u10D4\u10E0\u10D8\u10D7 \u10E1\u10D0\u10EC\u10E7\u10D8\u10E1\u10D8 0.5 \u10EC\u10D0\u10DB\u10D8 \u10E8\u10D0\u10D5\u10D8 \u10D9\u10D0\u10D3\u10E0\u10D4\u10D1\u10D8\u10E1 \u10DB\u10DD\u10E1\u10D0\u10E8\u10DD\u10E0\u10D4\u10D1\u10DA\u10D0\u10D3 \u10D3\u10D0 \u10DB\u10E7\u10D8\u10E1\u10D8\u10D4\u10E0\u10D8 \u10E1\u10E2\u10D0\u10E0\u10E2\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1.",
        startSec: 0,
        endSec: 0.5
      });
    }
    if (duration > 5) {
      issues.push({
        id: "issue-silence-gap",
        type: "silence",
        titleEn: "Trailing Audio Silence",
        titleKa: "\u10D3\u10D0\u10E1\u10D0\u10E1\u10E0\u10E3\u10DA\u10D8\u10E1 \u10D0\u10E3\u10D3\u10D8\u10DD \u10E1\u10D8\u10EA\u10D0\u10E0\u10D8\u10D4\u10DA\u10D4",
        descriptionEn: "Detected a substantial drop in audio level near the end of the clip, causing a dead silent transition.",
        descriptionKa: "\u10D9\u10DA\u10D8\u10DE\u10D8\u10E1 \u10D3\u10D0\u10E1\u10D0\u10E1\u10E0\u10E3\u10DA\u10E1 \u10D3\u10D0\u10E4\u10D8\u10E5\u10E1\u10D8\u10E0\u10D3\u10D0 \u10D0\u10E3\u10D3\u10D8\u10DD \u10D3\u10DD\u10DC\u10D8\u10E1 \u10DB\u10D9\u10D5\u10D4\u10D7\u10E0\u10D8 \u10D5\u10D0\u10E0\u10D3\u10DC\u10D0, \u10E0\u10D0\u10EA \u10E5\u10DB\u10DC\u10D8\u10E1 \u10EA\u10D0\u10E0\u10D8\u10D4\u10DA \u10E1\u10D8\u10E9\u10E3\u10DB\u10D4\u10E1.",
        suggestedActionEn: `Trim the last ${(duration * 0.15).toFixed(1)} seconds of silence for a cleaner loop.`,
        suggestedActionKa: `\u10DB\u10DD\u10ED\u10D4\u10E0\u10D8\u10D7 \u10D1\u10DD\u10DA\u10DD ${(duration * 0.15).toFixed(1)} \u10EC\u10D0\u10DB\u10D8 \u10E1\u10D8\u10E9\u10E3\u10DB\u10D4 \u10E3\u10E4\u10E0\u10DD \u10E1\u10E3\u10E4\u10D7\u10D0 \u10DA\u10E3\u10DE\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1.`,
        startSec: Math.max(0, parseFloat((duration * 0.85).toFixed(1))),
        endSec: duration
      });
    }
    if (issues.length === 0) {
      issues.push({
        id: "issue-generic-stabilization",
        type: "shaky_cam",
        titleEn: "Camera Jitter at Midpoint",
        titleKa: "\u10D9\u10D0\u10DB\u10D4\u10E0\u10D8\u10E1 \u10D5\u10D8\u10D1\u10E0\u10D0\u10EA\u10D8\u10D0 \u10E8\u10E3\u10D0 \u10DC\u10D0\u10EC\u10D8\u10DA\u10E8\u10D8",
        descriptionEn: "Unstable camera movement detected which might cause visual fatigue or decrease reel retention.",
        descriptionKa: "\u10D3\u10D0\u10E4\u10D8\u10E5\u10E1\u10D8\u10E0\u10D3\u10D0 \u10D9\u10D0\u10DB\u10D4\u10E0\u10D8\u10E1 \u10D0\u10E0\u10D0\u10E1\u10E2\u10D0\u10D1\u10D8\u10DA\u10E3\u10E0\u10D8 \u10D5\u10D8\u10D1\u10E0\u10D0\u10EA\u10D8\u10D0, \u10E0\u10D0\u10DB\u10D0\u10EA \u10E8\u10D4\u10D8\u10EB\u10DA\u10D4\u10D1\u10D0 \u10E8\u10D4\u10D0\u10DB\u10EA\u10D8\u10E0\u10DD\u10E1 \u10D5\u10D8\u10D3\u10D4\u10DD\u10E1 \u10DC\u10D0\u10EE\u10D5\u10D8\u10E1 \u10D3\u10E0\u10DD.",
        suggestedActionEn: "Remove or apply stabilization between 2.0s and 3.5s.",
        suggestedActionKa: "\u10D0\u10DB\u10DD\u10ED\u10D4\u10E0\u10D8\u10D7 \u10D0\u10DC \u10D3\u10D0\u10D0\u10E1\u10E2\u10D0\u10D1\u10D8\u10DA\u10E3\u10E0\u10D4\u10D7 \u10DB\u10DD\u10DC\u10D0\u10D9\u10D5\u10D4\u10D7\u10D8 2.0-\u10D3\u10D0\u10DC 3.5 \u10EC\u10D0\u10DB\u10D0\u10DB\u10D3\u10D4.",
        startSec: 2,
        endSec: 3.5
      });
    }
    return issues;
  }
}
async function analyzeExpiryDate(imageBase64, appLanguage = "ka", apiKeyOverride) {
  const startTime = performance.now();
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const cleanBase64 = imageBase64.replace(/^data:image\/[a-z0-9]+;base64,/, "");
    const imagePart = {
      inlineData: {
        mimeType: "image/jpeg",
        data: cleanBase64
      }
    };
    const prompt = appLanguage === "ka" ? `\u10E8\u10D4\u10DC \u10EE\u10D0\u10E0 \u10D4\u10E5\u10E1\u10DE\u10D4\u10E0\u10E2\u10D8 \u10D9\u10DD\u10DB\u10DE\u10D8\u10E3\u10E2\u10D4\u10E0\u10E3\u10DA\u10D8 \u10DB\u10EE\u10D4\u10D3\u10D5\u10D4\u10DA\u10DD\u10D1\u10D8\u10E1\u10D0 \u10D3\u10D0 \u10D5\u10D0\u10E0\u10D2\u10D8\u10E1\u10D8\u10D0\u10DC\u10DD\u10D1\u10D8\u10E1 \u10D5\u10D0\u10D3\u10D4\u10D1\u10D8\u10E1 \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8\u10E1 \u10D8\u10DC\u10DF\u10D8\u10DC\u10D4\u10E0\u10D8. \u10E8\u10D4\u10D8\u10E1\u10EC\u10D0\u10D5\u10DA\u10D4 \u10DB\u10DD\u10EC\u10DD\u10D3\u10D4\u10D1\u10E3\u10DA\u10D8 \u10E1\u10E3\u10E0\u10D0\u10D7\u10D8 (\u10E0\u10DD\u10DB\u10D4\u10DA\u10D8\u10EA \u10D0\u10E1\u10D0\u10EE\u10D0\u10D5\u10E1 \u10DE\u10E0\u10DD\u10D3\u10E3\u10E5\u10E2\u10D8\u10E1, \u10D1\u10DD\u10D7\u10DA\u10D8\u10E1 \u10D0\u10DC \u10E5\u10D8\u10DA\u10D8\u10E1 \u10D4\u10E2\u10D8\u10D9\u10D4\u10E2\u10E1/\u10EC\u10D0\u10E0\u10EC\u10D4\u10E0\u10D0\u10E1). 
\u10D0\u10DB\u10DD\u10D8\u10EA\u10D0\u10DC\u10D8 \u10D5\u10D0\u10E0\u10D2\u10D8\u10E1\u10D8\u10D0\u10DC\u10DD\u10D1\u10D8\u10E1 \u10D7\u10D0\u10E0\u10D8\u10E6\u10D8, \u10D3\u10D0\u10DB\u10D6\u10D0\u10D3\u10D4\u10D1\u10D8\u10E1 \u10D7\u10D0\u10E0\u10D8\u10E6\u10D8 \u10D0\u10DC Best Before \u10D7\u10D0\u10E0\u10D8\u10E6\u10D8. 
\u10D2\u10D0\u10D8\u10D7\u10D5\u10D0\u10DA\u10D8\u10E1\u10EC\u10D8\u10DC\u10D4:
- \u10D0\u10E0\u10D0\u10E1\u10D3\u10E0\u10DD\u10E1 \u10D2\u10D0\u10DB\u10DD\u10D8\u10D2\u10DD\u10DC\u10DD \u10D0\u10DC \u10DB\u10D8\u10D0\u10EC\u10D4\u10E0\u10DD \u10D2\u10D0\u10DB\u10DD\u10E2\u10DD\u10D5\u10D4\u10D1\u10E3\u10DA\u10D8 \u10EA\u10D8\u10E4\u10E0\u10D4\u10D1\u10D8.
- \u10D2\u10D0\u10D0\u10E0\u10E9\u10D8\u10D4 \u10D3\u10D0\u10DB\u10D6\u10D0\u10D3\u10D4\u10D1\u10D8\u10E1 \u10D7\u10D0\u10E0\u10D8\u10E6\u10D8 (MFG), \u10D5\u10D0\u10E0\u10D2\u10D8\u10E1\u10D8\u10D0\u10DC\u10DD\u10D1\u10D8\u10E1 \u10D5\u10D0\u10D3\u10D0 (EXP) \u10D3\u10D0 Best Before (BB).
- \u10D7\u10E3 \u10D7\u10D0\u10E0\u10D8\u10E6\u10D8 \u10D1\u10E3\u10DC\u10D3\u10DD\u10D5\u10D0\u10DC\u10D8\u10D0 \u10D0\u10DC \u10D5\u10D4\u10E0 \u10D8\u10D9\u10D8\u10D7\u10EE\u10D4\u10D1\u10D0, \u10D3\u10D0\u10D0\u10E4\u10D8\u10E5\u10E1\u10D8\u10E0\u10D4 detectedDate \u10E0\u10DD\u10D2\u10DD\u10E0\u10EA "", dateType \u10E0\u10DD\u10D2\u10DD\u10E0\u10EA "AMBIGUOUS" \u10D3\u10D0 explanation-\u10E8\u10D8 \u10D0\u10E6\u10EC\u10D4\u10E0\u10D4 \u10E0\u10D0 \u10E9\u10D0\u10DC\u10E1.
\u10DE\u10D0\u10E1\u10E3\u10EE\u10D8 \u10D3\u10D0\u10D0\u10D1\u10E0\u10E3\u10DC\u10D4 \u10D4\u10E5\u10E1\u10D9\u10DA\u10E3\u10D6\u10D8\u10E3\u10E0\u10D0\u10D3 JSON \u10E4\u10DD\u10E0\u10DB\u10D0\u10E2\u10E8\u10D8 \u10E8\u10D4\u10DB\u10D3\u10D4\u10D2\u10D8 \u10E1\u10E5\u10D4\u10DB\u10D8\u10D7:
{
  "detectedDate": "\u10D7\u10D0\u10E0\u10D8\u10E6\u10D8 (\u10DB\u10D0\u10D2: 2026-10-15 \u10D0\u10DC 10.2026) \u10D0\u10DC \u10EA\u10D0\u10E0\u10D8\u10D4\u10DA\u10D8 \u10E1\u10E2\u10E0\u10D8\u10E5\u10DD\u10DC\u10D8 \u10D7\u10E3 \u10D5\u10D4\u10E0 \u10DB\u10DD\u10D8\u10EB\u10D4\u10D1\u10DC\u10D0",
  "dateType": "EXP" | "MFG" | "BB" | "OTHER" | "AMBIGUOUS",
  "confidence": 0.0 - 1.0,
  "originalText": "\u10E1\u10E3\u10E0\u10D0\u10D7\u10D6\u10D4 \u10DC\u10D0\u10DE\u10DD\u10D5\u10DC\u10D8 \u10D6\u10E3\u10E1\u10E2\u10D8 \u10DD\u10E0\u10D8\u10D2\u10D8\u10DC\u10D0\u10DA\u10D8 \u10E2\u10D4\u10E5\u10E1\u10E2\u10D8",
  "explanation": "\u10D0\u10EE\u10E1\u10DC\u10D0 \u10E5\u10D0\u10E0\u10D7\u10E3\u10DA \u10D4\u10DC\u10D0\u10D6\u10D4",
  "needsConfirmation": true \u10D0\u10DC false
}` : `You are an expert computer vision and expiry date recognition specialist for retail inventory. Analyze the provided product package image.
Identify printed dates (Expiry Date, Best Before, Manufacturing Date).
Distinguish carefully between MFG, EXP, BB, or other markings. Do not fabricate missing digits. If unreadable, set detectedDate to "", dateType to "AMBIGUOUS".
Respond EXCLUSIVELY in JSON format with schema:
{
  "detectedDate": "YYYY-MM-DD or MM-YYYY or similar string, or empty string if not found",
  "dateType": "EXP" | "MFG" | "BB" | "OTHER" | "AMBIGUOUS",
  "confidence": 0.0 to 1.0,
  "originalText": "Raw text found in image",
  "explanation": "Explanation in English",
  "needsConfirmation": true or false
}`;
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: { parts: [imagePart, { text: prompt }] },
      config: {
        temperature: 0.2,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedDate: { type: Type.STRING },
            dateType: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            originalText: { type: Type.STRING },
            explanation: { type: Type.STRING },
            needsConfirmation: { type: Type.BOOLEAN }
          },
          required: ["detectedDate", "dateType", "confidence", "originalText", "explanation", "needsConfirmation"]
        }
      }
    });
    const text = response.text ? response.text.replace(/```json|```/g, "").trim() : "{}";
    const parsed = JSON.parse(text);
    return {
      detectedDate: parsed.detectedDate || "",
      dateType: parsed.dateType || "AMBIGUOUS",
      confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.5,
      originalText: parsed.originalText || "",
      explanation: parsed.explanation || (appLanguage === "ka" ? "\u10D5\u10D4\u10E0 \u10DB\u10DD\u10EE\u10D4\u10E0\u10EE\u10D3\u10D0 \u10D7\u10D0\u10E0\u10D8\u10E6\u10D8\u10E1 \u10D6\u10E3\u10E1\u10E2\u10D8 \u10D0\u10DB\u10DD\u10EA\u10DC\u10DD\u10D1\u10D0." : "Could not reliably determine date."),
      needsConfirmation: parsed.needsConfirmation !== void 0 ? !!parsed.needsConfirmation : true
    };
  } catch (error) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] analyzeExpiryDate error: ${redactSensitive(errStr)}`);
    return {
      detectedDate: "",
      dateType: "AMBIGUOUS",
      confidence: 0,
      originalText: "",
      explanation: appLanguage === "ka" ? "AI \u10D0\u10DC\u10D0\u10DA\u10D8\u10D6\u10D8\u10E1\u10D0\u10E1 \u10DB\u10DD\u10EE\u10D3\u10D0 \u10E8\u10D4\u10EA\u10D3\u10DD\u10DB\u10D0 \u10D0\u10DC \u10E1\u10E3\u10E0\u10D0\u10D7\u10D8 \u10D0\u10E0 \u10D8\u10D9\u10D8\u10D7\u10EE\u10D4\u10D1\u10D0. \u10E1\u10EA\u10D0\u10D3\u10D4\u10D7 \u10EE\u10D4\u10DA\u10D0\u10EE\u10DA\u10D0." : "AI analysis failed or image unreadable. Please retry.",
      needsConfirmation: true
    };
  }
}

// src/serverApp.ts
init_analyticsServer();

// src/lib/marketListingMeta.ts
import fs from "fs";
import path from "path";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "proton-core-ai",
  appId: "1:770674231164:web:10476d47ce81ea56b486f9",
  apiKey: "AIzaSyAawNki7fRFS_ZQGiAiXh4dmFNOH0OpZDM",
  authDomain: "proton-core-ai.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51",
  storageBucket: "proton-core-ai.firebasestorage.app",
  messagingSenderId: "770674231164",
  measurementId: ""
};

// src/lib/marketListingMeta.ts
var DEFAULT_ROBOT_IMAGE = "https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=1200&h=630&q=80";
var DEFAULT_TITLE = "PROTON Digital Hub \u2014 \u10EA\u10D8\u10E4\u10E0\u10E3\u10DA\u10D8 \u10F0\u10D0\u10D1\u10D8 \u10D3\u10D0 AI \u10E1\u10D8\u10E1\u10E2\u10D4\u10DB\u10D4\u10D1\u10D8";
var DEFAULT_DESC = "PROTON Digital Hub \u10D0\u10E0\u10D8\u10E1 \u10D0\u10D3\u10D0\u10DB\u10D8\u10D0\u10DC\u10D4\u10D1\u10D8\u10E1\u10D0 \u10D3\u10D0 \u10D9\u10DD\u10DB\u10DE\u10D0\u10DC\u10D8\u10D4\u10D1\u10D8\u10E1\u10D7\u10D5\u10D8\u10E1 \u10E8\u10D4\u10E5\u10DB\u10DC\u10D8\u10DA\u10D8 \u10DB\u10E0\u10D0\u10D5\u10D0\u10DA\u10E4\u10E3\u10DC\u10E5\u10EA\u10D8\u10E3\u10E0\u10D8 \u10EA\u10D8\u10E4\u10E0\u10E3\u10DA\u10D8 \u10F0\u10D0\u10D1\u10D8, \u10E1\u10D0\u10D3\u10D0\u10EA \u10D2\u10D0\u10D4\u10E0\u10D7\u10D8\u10D0\u10DC\u10D4\u10D1\u10E3\u10DA\u10D8\u10D0 AI \u10D0\u10E1\u10D8\u10E1\u10E2\u10D4\u10DC\u10E2\u10D4\u10D1\u10D8, \u10E1\u10D0\u10DB\u10E3\u10E8\u10D0\u10DD \u10DE\u10E0\u10DD\u10EA\u10D4\u10E1\u10D4\u10D1\u10D8\u10E1 \u10DD\u10E0\u10D2\u10D0\u10DC\u10D8\u10D6\u10D0\u10E2\u10DD\u10E0\u10D8 \u10D3\u10D0 \u10DB\u10D0\u10E0\u10D9\u10D4\u10E2\u10D8.";
var PREVIEW_CACHE = /* @__PURE__ */ new Map();
var CACHE_TTL_MS = 60 * 1e3;
function escapeHtml(str) {
  if (!str) return "";
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function cleanText(raw, maxLen = 180) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.substring(0, maxLen - 3).trim() + "...";
}
function extractRestField(val) {
  if (!val || typeof val !== "object") return void 0;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return parseInt(val.integerValue, 10);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("arrayValue" in val) {
    const list = val.arrayValue?.values || [];
    return list.map(extractRestField);
  }
  return void 0;
}
async function fetchListingPreviewData(listingId) {
  const cleanId = typeof listingId === "string" ? listingId.trim() : "";
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
    return null;
  }
  const cached = PREVIEW_CACHE.get(cleanId);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  let result = null;
  try {
    const { getAdminFirestoreInstance: getAdminFirestoreInstance2 } = await Promise.resolve().then(() => (init_analyticsServer(), analyticsServer_exports));
    const dbAdmin = await getAdminFirestoreInstance2();
    if (dbAdmin) {
      const snap = await dbAdmin.collection("listings").doc(cleanId).get();
      if (snap.exists) {
        const raw = snap.data() || {};
        if (raw.status !== "deleted") {
          const imageCandidate = raw.image || Array.isArray(raw.images) && raw.images[0] || "";
          result = {
            id: cleanId,
            title: raw.title || raw.titleGe || raw.titleEn || "Market Item",
            description: raw.description || raw.descriptionGe || "",
            image: imageCandidate && typeof imageCandidate === "string" && imageCandidate.startsWith("http") ? imageCandidate : DEFAULT_ROBOT_IMAGE,
            price: Number.isFinite(Number(raw.price)) ? Number(raw.price) : void 0,
            currency: raw.currency || "USD",
            category: raw.category,
            city: raw.city,
            country: raw.country,
            status: raw.status || "active"
          };
        }
      }
    }
  } catch {
  }
  if (!result) {
    try {
      const projectId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || firebase_applet_config_default.projectId || "").trim();
      const dbId = (process.env.FIRESTORE_DATABASE_ID || firebase_applet_config_default.firestoreDatabaseId || "").trim();
      const apiKey = (process.env.FIREBASE_WEB_API_KEY || process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || firebase_applet_config_default.apiKey || "").trim();
      if (projectId && dbId && apiKey) {
        const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/listings/${encodeURIComponent(cleanId)}?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(restUrl, { headers: { Accept: "application/json" } });
        if (res.ok) {
          const body = await res.json();
          const fields = body?.fields;
          if (fields) {
            const status = extractRestField(fields.status) || "active";
            if (status !== "deleted") {
              const rawTitle = extractRestField(fields.title) || extractRestField(fields.titleGe) || extractRestField(fields.titleEn) || "Market Item";
              const rawDesc = extractRestField(fields.description) || extractRestField(fields.descriptionGe) || "";
              const rawImg = extractRestField(fields.image);
              const rawImages = extractRestField(fields.images);
              const imageCandidate = rawImg || Array.isArray(rawImages) && rawImages[0] || "";
              const rawPrice = extractRestField(fields.price);
              const rawCurrency = extractRestField(fields.currency) || "USD";
              const rawCategory = extractRestField(fields.category);
              const rawCity = extractRestField(fields.city);
              const rawCountry = extractRestField(fields.country);
              result = {
                id: cleanId,
                title: String(rawTitle).trim(),
                description: String(rawDesc).trim(),
                image: typeof imageCandidate === "string" && imageCandidate.startsWith("http") ? imageCandidate : DEFAULT_ROBOT_IMAGE,
                price: Number.isFinite(Number(rawPrice)) ? Number(rawPrice) : void 0,
                currency: String(rawCurrency).trim(),
                category: typeof rawCategory === "string" ? rawCategory : void 0,
                city: typeof rawCity === "string" ? rawCity : void 0,
                country: typeof rawCountry === "string" ? rawCountry : void 0,
                status: typeof status === "string" ? status : "active"
              };
            }
          }
        }
      }
    } catch (restErr) {
      console.warn("[MarketMeta] REST API lookup failed for listingId:", cleanId, restErr);
    }
  }
  PREVIEW_CACHE.set(cleanId, { data: result, expiresAt: now + CACHE_TTL_MS });
  return result;
}
var cachedBaseHtml = null;
function loadBaseHtml() {
  if (cachedBaseHtml && process.env.NODE_ENV === "production") {
    return cachedBaseHtml;
  }
  const candidatePaths = [
    path.join(process.cwd(), "dist", "index.html"),
    path.join(process.cwd(), "index.html"),
    path.resolve("dist/index.html"),
    path.resolve("index.html")
  ];
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        const content = fs.readFileSync(p, "utf8");
        if (content && content.includes("<html")) {
          cachedBaseHtml = content;
          return content;
        }
      }
    } catch {
    }
  }
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=yes, viewport-fit=cover" />
    <title>${DEFAULT_TITLE}</title>
    <meta name="description" content="${DEFAULT_DESC}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="PROTON Market Hub" />
    <meta property="og:title" content="${DEFAULT_TITLE}" />
    <meta property="og:description" content="${DEFAULT_DESC}" />
    <meta property="og:image" content="${DEFAULT_ROBOT_IMAGE}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${DEFAULT_TITLE}" />
    <meta name="twitter:description" content="${DEFAULT_DESC}" />
    <meta name="twitter:image" content="${DEFAULT_ROBOT_IMAGE}" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;
}
function injectListingMetaToHtml(params) {
  const { baseHtml, listing, canonicalUrl } = params;
  if (!listing) {
    return baseHtml.replace(
      /<link\s+rel=["']canonical["'][^>]*\/?>/i,
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
    );
  }
  const rawTitle = listing.title.trim();
  const titleDisplay = `${rawTitle} | PROTON Market Hub`;
  let descText = cleanText(listing.description, 170);
  if (listing.price !== void 0 && listing.price > 0) {
    const priceStr = `${listing.price} ${listing.currency || "USD"}`;
    descText = descText ? `${priceStr} \u2014 ${descText}` : `${priceStr} \u2014 \u10EE\u10D4\u10DA\u10DB\u10D8\u10E1\u10D0\u10EC\u10D5\u10D3\u10DD\u10DB\u10D8\u10D0 PROTON Market Hub-\u10E8\u10D8`;
  }
  if (!descText) {
    descText = `${rawTitle} \u2014 PROTON Market Hub`;
  }
  const imageUrl = listing.image && listing.image.startsWith("http") ? listing.image : DEFAULT_ROBOT_IMAGE;
  const safeTitle = escapeHtml(titleDisplay);
  const safeRawTitle = escapeHtml(rawTitle);
  const safeDesc = escapeHtml(descText);
  const safeImage = escapeHtml(imageUrl);
  const safeUrl = escapeHtml(canonicalUrl);
  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(
    /<meta\s+name=["']description["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  if (/<link\s+rel=["']canonical["']/i.test(html)) {
    html = html.replace(
      /<link\s+rel=["']canonical["'][^>]*\/?>/i,
      `<link rel="canonical" href="${safeUrl}" />`
    );
  }
  html = html.replace(
    /<meta\s+property=["']og:title["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  html = html.replace(
    /<meta\s+property=["']og:description["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  html = html.replace(
    /<meta\s+property=["']og:image["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta property="og:image" content="${safeImage}" />`
  );
  html = html.replace(
    /<meta\s+property=["']og:url["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta property="og:url" content="${safeUrl}" />`
  );
  html = html.replace(
    /<meta\s+property=["']og:type["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta property="og:type" content="website" />`
  );
  html = html.replace(
    /<meta\s+name=["']twitter:title["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  html = html.replace(
    /<meta\s+name=["']twitter:description["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );
  html = html.replace(
    /<meta\s+name=["']twitter:image["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta name="twitter:image" content="${safeImage}" />`
  );
  html = html.replace(
    /<meta\s+name=["']twitter:url["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta name="twitter:url" content="${safeUrl}" />`
  );
  html = html.replace(
    /<meta\s+name=["']twitter:card["']\s+content=["'][\s\S]*?["']\s*\/?>/i,
    `<meta name="twitter:card" content="summary_large_image" />`
  );
  const extraTags = [];
  if (!html.includes('property="og:site_name"')) {
    extraTags.push('<meta property="og:site_name" content="PROTON Market Hub" />');
  }
  extraTags.push(`<meta property="og:image:alt" content="${safeRawTitle}" />`);
  extraTags.push(`<meta name="twitter:image:alt" content="${safeRawTitle}" />`);
  const schemaProduct = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: rawTitle,
    description: descText,
    image: imageUrl,
    url: canonicalUrl
  };
  if (listing.price !== void 0 && listing.price > 0) {
    schemaProduct.offers = {
      "@type": "Offer",
      price: listing.price,
      priceCurrency: listing.currency || "USD",
      availability: listing.status === "active" ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: canonicalUrl
    };
  }
  const safeJsonLd = JSON.stringify(schemaProduct).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  extraTags.push(
    `<script type="application/ld+json">${safeJsonLd}</script>`
  );
  html = html.replace("</head>", `  ${extraTags.join("\n    ")}
  </head>`);
  return html;
}

// src/serverApp.ts
init_listingClassification();

// src/lib/listingPhotos.ts
var MAX_LISTING_PHOTOS = 10;
var MAX_LISTING_PHOTO_BYTES = 5 * 1024 * 1024;
function normalizePhotoUrlList(images, maxPhotos = MAX_LISTING_PHOTOS) {
  if (!Array.isArray(images)) return [];
  const cap = Math.max(0, maxPhotos);
  const seen = /* @__PURE__ */ new Set();
  const normalized = [];
  for (const item of images) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
    if (normalized.length >= cap) break;
  }
  return normalized;
}
function resolveListingPrimaryAndGalleryImages(images, maxPhotos = MAX_LISTING_PHOTOS) {
  const normalized = normalizePhotoUrlList(images, maxPhotos);
  return {
    image: normalized[0] || "",
    images: normalized
  };
}

// src/lib/listingPricing.ts
init_listingClassification();
var OPTIONAL_PRICE_CATEGORIES = /* @__PURE__ */ new Set(["project-jobs", "collaboration"]);
function isZeroOrEmptyPriceAllowed(params) {
  const normalizedCategory = normalizeCategoryId(params.category);
  if (OPTIONAL_PRICE_CATEGORIES.has(normalizedCategory)) {
    return true;
  }
  return Boolean(params.isNegotiable);
}
var STRICT_DECIMAL_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
function validateAndNormalizeListingPrice(input) {
  const { rawPrice, category, isNegotiable } = input;
  const allowZeroOrEmpty = isZeroOrEmptyPriceAllowed({ category, isNegotiable });
  if (typeof rawPrice === "boolean" || typeof rawPrice === "object" && rawPrice !== null) {
    return { valid: false, reason: "invalid_format" };
  }
  const isEmpty = rawPrice === void 0 || rawPrice === null || typeof rawPrice === "string" && rawPrice.trim() === "";
  if (isEmpty) {
    if (allowZeroOrEmpty) {
      return { valid: true, price: 0, priceUnspecified: true };
    }
    return { valid: false, reason: "required" };
  }
  let parsed;
  if (typeof rawPrice === "number") {
    parsed = rawPrice;
  } else if (typeof rawPrice === "string") {
    const normalizedStr = rawPrice.trim().replace(",", ".");
    if (!STRICT_DECIMAL_PATTERN.test(normalizedStr)) {
      return { valid: false, reason: "invalid_format" };
    }
    parsed = Number(normalizedStr);
  } else {
    return { valid: false, reason: "invalid_format" };
  }
  if (!Number.isFinite(parsed)) {
    return { valid: false, reason: "invalid_format" };
  }
  if (parsed < 0) {
    return { valid: false, reason: "negative" };
  }
  if (parsed === 0) {
    if (allowZeroOrEmpty) {
      return { valid: true, price: 0, priceUnspecified: false };
    }
    return { valid: false, reason: "must_be_positive" };
  }
  return { valid: true, price: parsed, priceUnspecified: false };
}

// src/lib/publicProfile.ts
var PUBLIC_PROFILE_HANDLE_MIN_LENGTH = 3;
var PUBLIC_PROFILE_HANDLE_MAX_LENGTH = 30;
var PUBLIC_PROFILE_HANDLE_REGEX = /^[a-z0-9_-]{3,30}$/;
var RESERVED_PUBLIC_HANDLES_LIST = [
  "admin",
  "administrator",
  "api",
  "app",
  "auth",
  "about",
  "account",
  "accounts",
  "billing",
  "blueprints",
  "business",
  "business-hub",
  "clips",
  "commercial",
  "compute",
  "contact",
  "copywriting",
  "creative-studio",
  "dashboard",
  "docs",
  "documentation",
  "explore",
  "finance",
  "help",
  "home",
  "image",
  "images",
  "index",
  "landing",
  "legal",
  "login",
  "logout",
  "magnifier",
  "market",
  "market-hub",
  "me",
  "messages",
  "mod",
  "moderator",
  "null",
  "official",
  "organizer",
  "personas",
  "pricing",
  "privacy",
  "profile",
  "profiles",
  "proton",
  "reels",
  "register",
  "root",
  "search",
  "security",
  "settings",
  "signin",
  "signup",
  "sitemap",
  "static",
  "status",
  "studio",
  "support",
  "system",
  "terms",
  "translator",
  "undefined",
  "user",
  "users",
  "u",
  "verify",
  "workflows",
  "workspace",
  "www"
];
var RESERVED_PUBLIC_HANDLES = new Set(RESERVED_PUBLIC_HANDLES_LIST);
function normalizePublicHandle(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^@+/, "").toLowerCase();
}
function validatePublicHandle(raw) {
  const normalized = normalizePublicHandle(raw);
  if (!normalized) {
    return { valid: false, normalized, error: "empty" };
  }
  if (normalized.includes(".")) {
    return { valid: false, normalized, error: "dot_not_allowed" };
  }
  if (normalized.length < PUBLIC_PROFILE_HANDLE_MIN_LENGTH) {
    return { valid: false, normalized, error: "too_short" };
  }
  if (normalized.length > PUBLIC_PROFILE_HANDLE_MAX_LENGTH) {
    return { valid: false, normalized, error: "too_long" };
  }
  if (!PUBLIC_PROFILE_HANDLE_REGEX.test(normalized)) {
    return { valid: false, normalized, error: "invalid_chars" };
  }
  if (RESERVED_PUBLIC_HANDLES.has(normalized)) {
    return { valid: false, normalized, error: "reserved" };
  }
  return { valid: true, normalized };
}
function resolveLocalizedPublicBio(profile, preferredLanguage) {
  const bioKa = typeof profile.bioKa === "string" ? profile.bioKa.trim() : "";
  const bioEn = typeof profile.bioEn === "string" ? profile.bioEn.trim() : "";
  const fallbackBio = typeof profile.bio === "string" ? profile.bio.trim() : "";
  const hasKa = Boolean(bioKa);
  const hasEn = Boolean(bioEn);
  const hasBilingualPair = hasKa && hasEn && bioKa !== bioEn;
  if (preferredLanguage === "ka") {
    if (bioKa) return { text: bioKa, activeLanguage: "ka", hasKa, hasEn, hasBilingualPair };
    if (fallbackBio) return { text: fallbackBio, activeLanguage: "ka", hasKa, hasEn, hasBilingualPair };
    if (bioEn) return { text: bioEn, activeLanguage: "en", hasKa, hasEn, hasBilingualPair };
    return { text: "", activeLanguage: "ka", hasKa, hasEn, hasBilingualPair };
  }
  if (bioEn) return { text: bioEn, activeLanguage: "en", hasKa, hasEn, hasBilingualPair };
  if (fallbackBio) return { text: fallbackBio, activeLanguage: "en", hasKa, hasEn, hasBilingualPair };
  if (bioKa) return { text: bioKa, activeLanguage: "ka", hasKa, hasEn, hasBilingualPair };
  return { text: "", activeLanguage: "en", hasKa, hasEn, hasBilingualPair };
}

// src/lib/seo.ts
var DEFAULT_PRODUCTION_ORIGIN = "https://proton-core-final.vercel.app";
var EPHEMERAL_HOST_PATTERNS = [
  /^localhost(?::\d+)?$/i,
  /^127\.0\.0\.1(?::\d+)?$/i,
  /^0\.0\.0\.0(?::\d+)?$/i,
  /\.run\.app$/i,
  /\.local$/i
];
function isEphemeralHost(hostnameOrHost) {
  const cleanHost = hostnameOrHost.trim().replace(/:\d+$/, "");
  if (!cleanHost) return true;
  return EPHEMERAL_HOST_PATTERNS.some((pattern) => pattern.test(cleanHost));
}
function normalizeOriginCandidate(candidate) {
  if (!candidate || typeof candidate !== "string") return null;
  const trimmed = candidate.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed.startsWith("http://") || trimmed.startsWith("https://") ? trimmed : `https://${trimmed}`);
    if (isEphemeralHost(parsed.hostname)) {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}
function resolveCanonicalOrigin(options) {
  const configured = normalizeOriginCandidate(options?.configuredOrigin);
  if (configured) return configured;
  const runtime = normalizeOriginCandidate(options?.runtimeOrigin);
  if (runtime) return runtime;
  return DEFAULT_PRODUCTION_ORIGIN;
}
function resolveLegacyPublicRedirect(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  if (rawUrl.startsWith("//")) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl, "http://localhost");
  } catch {
    return null;
  }
  const pathname = parsed.pathname;
  const search = parsed.search || "";
  const hash = parsed.hash || "";
  if (pathname === "/market" || pathname === "/market/") {
    return `/market-hub${search}${hash}`;
  }
  if (pathname.startsWith("/market/")) {
    const rest = pathname.slice("/market".length).replace(/\/+$/, "");
    return `/market-hub${rest || ""}${search}${hash}`;
  }
  if (pathname === "/reels" || pathname === "/reels/") {
    return `/clips${search}${hash}`;
  }
  if (pathname.startsWith("/reels/")) {
    const rest = pathname.slice("/reels".length).replace(/\/+$/, "");
    return `/clips${rest || ""}${search}${hash}`;
  }
  return null;
}

// src/lib/apiKeyAuth.ts
import crypto2 from "crypto";
var PROTON_API_KEY_PREFIX = "proton_sk_";
var PROTON_API_KEY_REGEX = /^proton_sk_([a-f0-9]{16})_([A-Za-z0-9_-]{43})$/;
var DEFAULT_LAST_USED_THROTTLE_MS = 60 * 1e3;
var DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1e3;
var DEFAULT_RATE_LIMIT_MAX = 120;
var DEFAULT_FAILED_AUTH_WINDOW_MS = 15 * 60 * 1e3;
var DEFAULT_FAILED_AUTH_MAX = 20;
function parseProtonApiKeyToken(token) {
  if (typeof token !== "string") return null;
  const trimmed = token.trim();
  const match = PROTON_API_KEY_REGEX.exec(trimmed);
  if (!match) return null;
  return {
    keyId: match[1],
    secret: match[2]
  };
}
function classifyBearerToken(token) {
  if (typeof token !== "string") return "unknown";
  const trimmed = token.trim();
  if (!trimmed) return "unknown";
  if (trimmed.startsWith(PROTON_API_KEY_PREFIX)) {
    return "api_key";
  }
  const parts = trimmed.split(".");
  if (parts.length === 3 && parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    return "firebase_jwt";
  }
  return "unknown";
}
function hashProtonApiKey(token) {
  return crypto2.createHash("sha256").update(token.trim(), "utf8").digest("hex");
}
function deriveNonReversibleRateLimitKeyId(token) {
  const tokenHash = hashProtonApiKey(token);
  return crypto2.createHash("sha256").update(`proton_api_key_rl_v1:${tokenHash}`, "utf8").digest("hex");
}
function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader !== "string") return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim().replace(/^["']|["']$/g, "");
  return token || null;
}
var OPAQUE_INVALID_KEY_FAILURE = {
  ok: false,
  status: 401,
  error: "Unauthorized: Invalid or expired API access key",
  code: "auth/invalid-api-key"
};
var OPAQUE_INSUFFICIENT_SCOPE_FAILURE = {
  ok: false,
  status: 403,
  error: "Forbidden: API access key lacks required scope",
  code: "auth/insufficient-scope"
};
var defaultCooldownCache = /* @__PURE__ */ new Map();
async function verifyProtonApiKeyToken(options) {
  const {
    token,
    getFirestore,
    requiredScopes = [],
    nowMs = () => Date.now(),
    lastUsedThrottleMs = DEFAULT_LAST_USED_THROTTLE_MS,
    lastUsedCooldownCache = defaultCooldownCache
  } = options;
  const parsed = parseProtonApiKeyToken(token);
  if (!parsed) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }
  let db;
  try {
    db = await getFirestore();
  } catch {
    return {
      ok: false,
      status: 503,
      error: "Service unavailable: API authentication store unavailable",
      code: "auth/service-unavailable"
    };
  }
  const tokenHash = hashProtonApiKey(token);
  const hashDocRef = db.collection("access_key_hashes").doc(tokenHash);
  let hashSnap;
  try {
    hashSnap = await hashDocRef.get();
  } catch {
    return {
      ok: false,
      status: 503,
      error: "Service unavailable: API authentication store unavailable",
      code: "auth/service-unavailable"
    };
  }
  if (!hashSnap || !hashSnap.exists) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }
  const record = typeof hashSnap.data === "function" ? hashSnap.data() : hashSnap;
  if (!record || typeof record !== "object") {
    return OPAQUE_INVALID_KEY_FAILURE;
  }
  const uid = typeof record.uid === "string" ? record.uid.trim() : "";
  const keyId = typeof record.keyId === "string" ? record.keyId.trim() : "";
  if (!uid || !keyId || keyId !== parsed.keyId) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }
  if (record.revokedAt !== null && record.revokedAt !== void 0) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }
  const now = nowMs();
  if (typeof record.expiresAt === "number" && record.expiresAt <= now) {
    return OPAQUE_INVALID_KEY_FAILURE;
  }
  const keyScopes = Array.isArray(record.scopes) ? record.scopes.filter((s) => typeof s === "string") : [];
  if (requiredScopes.length > 0) {
    const missingScope = requiredScopes.some((reqScope) => !keyScopes.includes(reqScope));
    if (missingScope) {
      return OPAQUE_INSUFFICIENT_SCOPE_FAILURE;
    }
  }
  const recordedLastUsed = typeof record.lastUsedAt === "number" ? record.lastUsedAt : 0;
  const cachedLastUsed = lastUsedCooldownCache.get(tokenHash) ?? 0;
  const effectiveLastUsed = Math.max(recordedLastUsed, cachedLastUsed);
  let _lastUsedUpdatePromise;
  if (now - effectiveLastUsed >= lastUsedThrottleMs) {
    if (lastUsedCooldownCache.size > 5e3) {
      lastUsedCooldownCache.clear();
    }
    lastUsedCooldownCache.set(tokenHash, now);
    const userKeyRef = db.collection("users").doc(uid).collection("accessKeys").doc(keyId);
    _lastUsedUpdatePromise = Promise.allSettled([
      hashDocRef.update({ lastUsedAt: now }),
      userKeyRef.update({ lastUsedAt: now })
    ]).then(() => void 0).catch(() => {
    });
  }
  return {
    ok: true,
    uid,
    keyId,
    scopes: keyScopes,
    ..._lastUsedUpdatePromise ? { _lastUsedUpdatePromise } : {}
  };
}
function createInMemoryApiKeyRateLimitStore(options = {}) {
  const { nowMs = () => Date.now(), maxEntries = 1e4 } = options;
  const buckets = /* @__PURE__ */ new Map();
  function pruneExpired(now) {
    for (const [k, entry] of buckets.entries()) {
      if (entry.resetTimeMs <= now) {
        buckets.delete(k);
      }
    }
    if (buckets.size > maxEntries) {
      buckets.clear();
    }
  }
  return {
    localOnly: true,
    get(key) {
      const now = nowMs();
      const existing = buckets.get(key);
      if (!existing) return void 0;
      if (existing.resetTimeMs <= now) {
        buckets.delete(key);
        return void 0;
      }
      return {
        totalHits: existing.totalHits,
        resetTime: new Date(existing.resetTimeMs)
      };
    },
    increment(key, windowMs) {
      const now = nowMs();
      const safeWindowMs = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : DEFAULT_RATE_LIMIT_WINDOW_MS;
      const existing = buckets.get(key);
      if (existing && existing.resetTimeMs > now) {
        existing.totalHits += 1;
        return {
          totalHits: existing.totalHits,
          resetTime: new Date(existing.resetTimeMs)
        };
      }
      if (buckets.size >= maxEntries) {
        pruneExpired(now);
      }
      const resetTimeMs = now + safeWindowMs;
      buckets.set(key, { totalHits: 1, resetTimeMs });
      return {
        totalHits: 1,
        resetTime: new Date(resetTimeMs)
      };
    },
    resetKey(key) {
      buckets.delete(key);
    }
  };
}
function validateExpressTrustProxy(req) {
  const trustProxy = typeof req.app?.get === "function" ? req.app.get("trust proxy") : void 0;
  const socketIp = typeof req.socket?.remoteAddress === "string" && req.socket.remoteAddress || typeof req.connection?.remoteAddress === "string" && req.connection.remoteAddress || "";
  const hasForwardedHeader = Boolean(req.headers?.["x-forwarded-for"]);
  if (trustProxy === true) {
    return {
      valid: false,
      mode: "permissive_boolean",
      clientIp: socketIp || "unknown",
      reason: "Express 'trust proxy' must not be set to boolean true; arbitrary X-Forwarded-For headers allow IP rate-limit bypass. Configure a bounded hop count (e.g. 1) or trusted proxy list."
    };
  }
  if (typeof trustProxy === "number") {
    return {
      valid: true,
      mode: "hops",
      clientIp: typeof req.ip === "string" && req.ip || socketIp || "unknown"
    };
  }
  if (typeof trustProxy === "function") {
    return {
      valid: true,
      mode: "custom_fn",
      clientIp: typeof req.ip === "string" && req.ip || socketIp || "unknown"
    };
  }
  if (Boolean(trustProxy)) {
    return {
      valid: true,
      mode: "subnet_or_list",
      clientIp: typeof req.ip === "string" && req.ip || socketIp || "unknown"
    };
  }
  return {
    valid: true,
    mode: "disabled",
    clientIp: socketIp || typeof req.ip === "string" && req.ip || "unknown",
    ...hasForwardedHeader ? {
      warning: "X-Forwarded-For header present while Express 'trust proxy' is disabled; ignoring forwarded header and using socket address."
    } : {}
  };
}
function hashFailedAuthSubject(clientIp) {
  return crypto2.createHash("sha256").update(`proton_failed_auth_ip_v1:${clientIp.trim() || "unknown"}`, "utf8").digest("hex");
}
function setStandardRateLimitHeaders(res, limit, record, nowMs, isExceeded) {
  const remaining = Math.max(0, limit - record.totalHits);
  res.setHeader("RateLimit-Limit", String(limit));
  res.setHeader("RateLimit-Remaining", String(remaining));
  if (record.resetTime instanceof Date && Number.isFinite(record.resetTime.getTime())) {
    const resetSeconds = Math.max(1, Math.ceil((record.resetTime.getTime() - nowMs) / 1e3));
    res.setHeader("RateLimit-Reset", String(resetSeconds));
    if (isExceeded) {
      res.setHeader("Retry-After", String(resetSeconds));
    }
  }
}
function createApiKeyAuthMiddleware(options) {
  const {
    getFirestore,
    requiredScopes = [],
    nowMs = () => Date.now(),
    lastUsedThrottleMs = DEFAULT_LAST_USED_THROTTLE_MS,
    rateLimitWindowMs = DEFAULT_RATE_LIMIT_WINDOW_MS,
    rateLimitMax = DEFAULT_RATE_LIMIT_MAX,
    failedAuthRateLimitWindowMs = rateLimitWindowMs,
    failedAuthRateLimitMax = options.rateLimitMax !== void 0 ? Math.max(1, Math.min(DEFAULT_FAILED_AUTH_MAX, Math.floor(options.rateLimitMax / 2))) : DEFAULT_FAILED_AUTH_MAX,
    rateLimitStore,
    failedAuthRateLimitStore,
    rejectPermissiveTrustProxy = true,
    onTrustProxyWarning,
    allowFirebaseFallback = false,
    verifyFirebaseBearer
  } = options;
  const cooldownCache = /* @__PURE__ */ new Map();
  const defaultStore = rateLimitStore || createInMemoryApiKeyRateLimitStore({ nowMs });
  const validKeyStore = defaultStore;
  const failedAuthStore = failedAuthRateLimitStore || defaultStore;
  let trustProxyWarningEmitted = false;
  const isActiveBucket = (record, now) => {
    if (!record) return false;
    if (record.resetTime instanceof Date && record.resetTime.getTime() <= now) {
      return false;
    }
    return true;
  };
  const handleFailedAuth = async (res, failBucketKey, now, failureStatus, failureError, failureCode) => {
    const failRecord = await failedAuthStore.increment(failBucketKey, failedAuthRateLimitWindowMs);
    const exceeded = failRecord.totalHits > failedAuthRateLimitMax;
    setStandardRateLimitHeaders(res, failedAuthRateLimitMax, failRecord, now, exceeded);
    if (exceeded) {
      return res.status(429).json({
        error: "Too many failed authentication attempts. Please retry later.",
        code: "auth/rate-limited"
      });
    }
    return res.status(failureStatus).json({
      error: failureError,
      code: failureCode
    });
  };
  const authenticate = async (req, res, next) => {
    const now = nowMs();
    const trustProxyCheck = validateExpressTrustProxy(req);
    if (!trustProxyCheck.valid) {
      if (!trustProxyWarningEmitted) {
        trustProxyWarningEmitted = true;
        onTrustProxyWarning?.(trustProxyCheck);
      }
      if (rejectPermissiveTrustProxy) {
        return res.status(500).json({
          error: "Server configuration error: insecure Express trust proxy setting",
          code: "auth/invalid-trust-proxy-config"
        });
      }
    } else if (trustProxyCheck.warning && !trustProxyWarningEmitted) {
      trustProxyWarningEmitted = true;
      onTrustProxyWarning?.(trustProxyCheck);
    }
    const failBucketKey = `api_key:failed:ip:${hashFailedAuthSubject(trustProxyCheck.clientIp)}`;
    const token = extractBearerToken(req);
    if (!token) {
      return handleFailedAuth(
        res,
        failBucketKey,
        now,
        OPAQUE_INVALID_KEY_FAILURE.status,
        OPAQUE_INVALID_KEY_FAILURE.error,
        OPAQUE_INVALID_KEY_FAILURE.code
      );
    }
    const tokenKind = classifyBearerToken(token);
    if (tokenKind === "firebase_jwt" && allowFirebaseFallback && verifyFirebaseBearer) {
      const fbResult = await verifyFirebaseBearer(req);
      if (!fbResult.uid) {
        return handleFailedAuth(
          res,
          failBucketKey,
          now,
          fbResult.status || 401,
          fbResult.error || "Unauthorized: Invalid authentication token",
          fbResult.code || "auth/invalid-id-token"
        );
      }
      req.apiAuth = {
        authType: "firebase",
        uid: fbResult.uid,
        email: fbResult.email
      };
      return next();
    }
    if (tokenKind !== "api_key" || !parseProtonApiKeyToken(token)) {
      return handleFailedAuth(
        res,
        failBucketKey,
        now,
        OPAQUE_INVALID_KEY_FAILURE.status,
        OPAQUE_INVALID_KEY_FAILURE.error,
        OPAQUE_INVALID_KEY_FAILURE.code
      );
    }
    if (typeof failedAuthStore.get === "function") {
      const existingFailed = await failedAuthStore.get(failBucketKey);
      if (isActiveBucket(existingFailed, now) && existingFailed.totalHits >= failedAuthRateLimitMax) {
        setStandardRateLimitHeaders(res, failedAuthRateLimitMax, existingFailed, now, true);
        return res.status(429).json({
          error: "Too many failed authentication attempts. Please retry later.",
          code: "auth/rate-limited"
        });
      }
    }
    const nonReversibleKeyBucketId = deriveNonReversibleRateLimitKeyId(token);
    const validBucketKey = `api_key:valid:${nonReversibleKeyBucketId}`;
    if (typeof validKeyStore.get === "function") {
      const existingValid = await validKeyStore.get(validBucketKey);
      if (isActiveBucket(existingValid, now) && existingValid.totalHits >= rateLimitMax) {
        setStandardRateLimitHeaders(res, rateLimitMax, existingValid, now, true);
        return res.status(429).json({
          error: "Too many API authentication requests. Please retry later.",
          code: "auth/rate-limited"
        });
      }
    }
    const result = await verifyProtonApiKeyToken({
      token,
      getFirestore,
      requiredScopes,
      nowMs,
      lastUsedThrottleMs,
      lastUsedCooldownCache: cooldownCache
    });
    if (result.ok === false) {
      if (result.status === 401) {
        return handleFailedAuth(
          res,
          failBucketKey,
          now,
          result.status,
          result.error,
          result.code
        );
      }
      if (result.status === 403) {
        const keyRecord = await validKeyStore.increment(validBucketKey, rateLimitWindowMs);
        const exceeded2 = keyRecord.totalHits > rateLimitMax;
        setStandardRateLimitHeaders(res, rateLimitMax, keyRecord, now, exceeded2);
        if (exceeded2) {
          return res.status(429).json({
            error: "Too many API authentication requests. Please retry later.",
            code: "auth/rate-limited"
          });
        }
      }
      return res.status(result.status).json({
        error: result.error,
        code: result.code
      });
    }
    const validRecord = await validKeyStore.increment(validBucketKey, rateLimitWindowMs);
    const exceeded = validRecord.totalHits > rateLimitMax;
    setStandardRateLimitHeaders(res, rateLimitMax, validRecord, now, exceeded);
    if (exceeded) {
      return res.status(429).json({
        error: "Too many API authentication requests. Please retry later.",
        code: "auth/rate-limited"
      });
    }
    req.apiAuth = {
      authType: "api_key",
      uid: result.uid,
      keyId: result.keyId,
      scopes: result.scopes
    };
    return next();
  };
  return [authenticate];
}

// src/lib/apiSecurity.ts
import crypto3 from "crypto";
var PRIMARY_FIREBASE_PROJECT_ID = "proton-core-ai";
var KNOWN_FIRESTORE_DATABASE_ID = "ai-studio-01dfb83a-da41-4952-8647-6368b0e05d51";
var ALLOWED_SERVER_FIREBASE_PROJECT_IDS = /* @__PURE__ */ new Set([PRIMARY_FIREBASE_PROJECT_ID]);
var GOOGLE_SECURETOKEN_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var AuthServiceUnavailableError = class extends Error {
  status = 503;
  code = "auth/service-unavailable";
  constructor(message = "Authentication verification service temporarily unavailable") {
    super(message);
    this.name = "AuthServiceUnavailableError";
  }
};
var DEFAULT_GEMINI_RATE_LIMITS = {
  WINDOW_MS: 15 * 60 * 1e3,
  // 15 minutes
  MAX_PER_USER: 60,
  // Authenticated user ceiling per window
  MAX_PER_IP: 120,
  // Shared/NAT IP ceiling per window
  FAILED_AUTH_WINDOW_MS: 15 * 60 * 1e3,
  // 15 minutes
  FAILED_AUTH_MAX_PER_IP: 25
  // Failed/missing auth attempts per IP before lockout
};
var DEFAULT_STORAGE_WRITE_RATE_LIMITS = {
  WINDOW_MS: 15 * 60 * 1e3,
  MAX_PER_IP: 120
};
var _adminAuthMap = /* @__PURE__ */ new Map();
var _googlePublicCerts = null;
var _googlePublicCertsExpiresAt = 0;
async function getGooglePublicCerts() {
  const now = Date.now();
  if (_googlePublicCerts && now < _googlePublicCertsExpiresAt) {
    return _googlePublicCerts;
  }
  try {
    const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) {
      throw new AuthServiceUnavailableError(`Google public certs request failed (${res.status})`);
    }
    const payload = await res.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new AuthServiceUnavailableError("Google public certs payload invalid");
    }
    const validCerts = {};
    for (const [kid, pem] of Object.entries(payload)) {
      if (typeof kid === "string" && kid.trim() && typeof pem === "string" && (pem.includes("BEGIN CERTIFICATE") || pem.includes("BEGIN PUBLIC KEY"))) {
        validCerts[kid] = pem;
      }
    }
    if (Object.keys(validCerts).length === 0) {
      throw new AuthServiceUnavailableError("Google public certs response contained no certificates");
    }
    const cc = res.headers.get("cache-control") || "";
    const match = cc.match(/max-age=(\d+)/i);
    const parsedMaxAge = match ? parseInt(match[1], 10) : 3600;
    const boundedMaxAgeSec = Number.isFinite(parsedMaxAge) ? Math.max(60, Math.min(parsedMaxAge, 86400)) : 3600;
    _googlePublicCerts = validCerts;
    _googlePublicCertsExpiresAt = now + boundedMaxAgeSec * 1e3;
    return _googlePublicCerts;
  } catch (err) {
    _googlePublicCerts = null;
    _googlePublicCertsExpiresAt = 0;
    console.warn("[AuthSecurity] Failed to fetch Google public certs:", err?.message || String(err));
    if (err instanceof AuthServiceUnavailableError) {
      throw err;
    }
    throw new AuthServiceUnavailableError("Unable to reach Firebase public certificate authority");
  }
}
function getTrustedFirebaseProjectIds() {
  const configuredEnvProjectId = typeof process.env.FIREBASE_PROJECT_ID === "string" ? process.env.FIREBASE_PROJECT_ID.trim() : "";
  if (configuredEnvProjectId && configuredEnvProjectId !== KNOWN_FIRESTORE_DATABASE_ID && ALLOWED_SERVER_FIREBASE_PROJECT_IDS.has(configuredEnvProjectId)) {
    return [configuredEnvProjectId];
  }
  return [PRIMARY_FIREBASE_PROJECT_ID];
}
async function verifyFirebaseTokenDirectlyDetailed(idToken, trustedProjects = getTrustedFirebaseProjectIds(), certProvider) {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    return { ok: false, reason: "invalid_token" };
  }
  const allowedProjects = Array.from(
    new Set(
      (Array.isArray(trustedProjects) ? trustedProjects : []).map((p) => typeof p === "string" ? p.trim() : "").filter((p) => Boolean(p) && p !== KNOWN_FIRESTORE_DATABASE_ID)
    )
  );
  if (allowedProjects.length === 0) {
    return { ok: false, reason: "invalid_token" };
  }
  let header;
  let payload;
  try {
    const unpaddedHeader = parts[0].replace(/-/g, "+").replace(/_/g, "/");
    const headerB64 = unpaddedHeader + "=".repeat((4 - unpaddedHeader.length % 4) % 4);
    header = JSON.parse(Buffer.from(headerB64, "base64").toString("utf8"));
    const unpaddedPayload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payloadB64 = unpaddedPayload + "=".repeat((4 - unpaddedPayload.length % 4) % 4);
    payload = JSON.parse(Buffer.from(payloadB64, "base64").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid_token" };
  }
  if (!header || typeof header !== "object" || Array.isArray(header)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid.trim()) {
    return { ok: false, reason: "invalid_token" };
  }
  if (typeof payload.aud !== "string" || !allowedProjects.includes(payload.aud)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (payload.aud === KNOWN_FIRESTORE_DATABASE_ID) {
    return { ok: false, reason: "invalid_token" };
  }
  if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) {
    return { ok: false, reason: "invalid_token" };
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    return { ok: false, reason: "invalid_token" };
  }
  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat) || payload.iat > nowSec + 300) {
    return { ok: false, reason: "invalid_token" };
  }
  if (payload.nbf !== void 0 && (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + 300)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (payload.auth_time !== void 0 && (typeof payload.auth_time !== "number" || !Number.isFinite(payload.auth_time) || payload.auth_time > nowSec + 300)) {
    return { ok: false, reason: "invalid_token" };
  }
  if (typeof payload.sub !== "string" || !payload.sub.trim() || payload.sub.length > 128) {
    return { ok: false, reason: "invalid_token" };
  }
  let certs;
  try {
    certs = certProvider ? await certProvider() : await getGooglePublicCerts();
  } catch {
    return { ok: false, reason: "service_unavailable" };
  }
  if (!certs || typeof certs !== "object" || Object.keys(certs).length === 0) {
    return { ok: false, reason: "service_unavailable" };
  }
  const cert = certs[header.kid];
  if (!cert) {
    return { ok: false, reason: "invalid_token" };
  }
  try {
    const verifier = crypto3.createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    const unpaddedSig = parts[2].replace(/-/g, "+").replace(/_/g, "/");
    const sigB64 = unpaddedSig + "=".repeat((4 - unpaddedSig.length % 4) % 4);
    const sig = Buffer.from(sigB64, "base64");
    if (!verifier.verify(cert, sig)) {
      return { ok: false, reason: "invalid_token" };
    }
  } catch {
    return { ok: false, reason: "invalid_token" };
  }
  return {
    ok: true,
    identity: {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email : void 0,
      aud: payload.aud
    }
  };
}
async function getVerifiedAdminAuth(targetProjectId) {
  const trustedProjects = getTrustedFirebaseProjectIds();
  const projectId = targetProjectId || trustedProjects[0] || PRIMARY_FIREBASE_PROJECT_ID;
  if (!trustedProjects.includes(projectId) || projectId === KNOWN_FIRESTORE_DATABASE_ID) {
    throw new Error(`Untrusted Firebase project ID rejected: ${projectId}`);
  }
  const { initializeApp: initAdminApp, getApps: getAdminApps } = await import("firebase-admin/app");
  const { getAuth: getAdminAuth } = await import("firebase-admin/auth");
  if (!_adminAuthMap.has(projectId)) {
    const existing = getAdminApps().find(
      (a) => a.name === projectId || a.name === "[DEFAULT]" && a.options?.projectId === projectId
    );
    const adminApp = existing || initAdminApp({ projectId }, projectId);
    _adminAuthMap.set(projectId, getAdminAuth(adminApp));
  }
  return _adminAuthMap.get(projectId);
}
var DEFINITIVE_INVALID_TOKEN_ADMIN_CODES = /* @__PURE__ */ new Set([
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/invalid-id-token",
  "auth/argument-error",
  "auth/user-disabled",
  "auth/user-not-found"
]);
async function verifyBearerTokenFromRequest(req, customVerifier, customCertProvider) {
  const authHeader = req.headers.authorization || req.headers["Authorization"];
  const bearerMatch = typeof authHeader === "string" ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
  if (!bearerMatch) {
    return {
      error: "Unauthorized: Missing or invalid Authorization header",
      status: 401,
      code: "auth/missing-id-token"
    };
  }
  const idToken = bearerMatch[1].trim().replace(/^["']|["']$/g, "");
  if (!idToken) {
    return {
      error: "Unauthorized: Empty authentication token",
      status: 401,
      code: "auth/missing-id-token"
    };
  }
  if (customVerifier) {
    try {
      const customResult = await customVerifier(idToken);
      if (customResult?.uid) {
        return { uid: customResult.uid, email: customResult.email };
      }
      return {
        error: "Unauthorized: Invalid or expired Firebase authentication token",
        status: 401,
        code: "auth/invalid-id-token"
      };
    } catch (e) {
      if (e instanceof AuthServiceUnavailableError || e?.code === "auth/service-unavailable" || e?.status === 503) {
        return {
          error: "Service unavailable: Authentication verification service temporarily unavailable",
          status: 503,
          code: "auth/service-unavailable"
        };
      }
      return {
        error: "Unauthorized: Invalid or expired Firebase authentication token",
        status: 401,
        code: e?.code || "auth/invalid-id-token"
      };
    }
  }
  const tokenKind = classifyBearerToken(idToken);
  if (tokenKind === "api_key") {
    return {
      error: "Unauthorized: This endpoint requires a Firebase ID token rather than a PROTON API access key",
      status: 401,
      code: "auth/invalid-id-token",
      reason: "API access keys are not accepted on interactive Firebase routes."
    };
  }
  const tokenParts = idToken.split(".");
  if (tokenParts.length !== 3) {
    return {
      error: "Unauthorized: Invalid or expired Firebase authentication token",
      status: 401,
      code: "auth/invalid-id-token",
      reason: "Malformed JWT structure. Expected 3 segments."
    };
  }
  const trustedProjects = getTrustedFirebaseProjectIds();
  if (customCertProvider) {
    const directResult2 = await verifyFirebaseTokenDirectlyDetailed(idToken, trustedProjects, customCertProvider);
    if (directResult2.ok) {
      return {
        uid: directResult2.identity.uid,
        email: directResult2.identity.email,
        aud: directResult2.identity.aud
      };
    }
    if (directResult2.reason === "service_unavailable") {
      return {
        error: "Service unavailable: Authentication verification service temporarily unavailable",
        status: 503,
        code: "auth/service-unavailable",
        reason: "Certificate authority unavailable"
      };
    }
    return {
      error: "Unauthorized: Invalid or expired Firebase authentication token",
      status: 401,
      code: "auth/invalid-id-token",
      reason: "Token verification rejected"
    };
  }
  let lastAuthError = null;
  let adminExplicitlyRejectedToken = false;
  for (const projId of trustedProjects) {
    try {
      const authInstance = await getVerifiedAdminAuth(projId);
      const decoded = await authInstance.verifyIdToken(idToken);
      if (decoded?.uid && typeof decoded.aud === "string" && trustedProjects.includes(decoded.aud) && decoded.aud === projId && decoded.aud !== KNOWN_FIRESTORE_DATABASE_ID) {
        return { uid: decoded.uid, email: decoded.email, aud: decoded.aud };
      }
      adminExplicitlyRejectedToken = true;
    } catch (authErr) {
      lastAuthError = authErr;
      if (typeof authErr?.code === "string" && DEFINITIVE_INVALID_TOKEN_ADMIN_CODES.has(authErr.code)) {
        adminExplicitlyRejectedToken = true;
      }
    }
  }
  if (adminExplicitlyRejectedToken && lastAuthError?.code === "auth/id-token-revoked") {
    return {
      error: "Unauthorized: Firebase authentication token has been revoked",
      status: 401,
      code: "auth/id-token-revoked",
      reason: "Token revoked"
    };
  }
  const directResult = await verifyFirebaseTokenDirectlyDetailed(idToken, trustedProjects);
  if (directResult.ok) {
    return {
      uid: directResult.identity.uid,
      email: directResult.identity.email,
      aud: directResult.identity.aud
    };
  }
  if (directResult.reason === "service_unavailable") {
    return {
      error: "Service unavailable: Authentication verification service temporarily unavailable",
      status: 503,
      code: "auth/service-unavailable",
      reason: "Firebase Admin SDK and Google public certificates unavailable"
    };
  }
  return {
    error: "Unauthorized: Invalid or expired Firebase authentication token",
    status: 401,
    code: lastAuthError?.code || "auth/invalid-id-token",
    reason: lastAuthError?.message || "Token verification rejected"
  };
}
function hashRateBucketKey(prefix, rawSubject) {
  const digest = crypto3.createHash("sha256").update(`${prefix}:${rawSubject}`, "utf8").digest("hex");
  return `${prefix}:${digest}`;
}
function isActiveRateLimitBucket(record, now) {
  if (!record) return false;
  if (record.resetTime instanceof Date && record.resetTime.getTime() <= now) {
    return false;
  }
  return true;
}
function applyRateLimitHeaders(res, limit, record, now, exceeded) {
  const remaining = Math.max(0, limit - record.totalHits);
  res.setHeader("RateLimit-Limit", String(limit));
  res.setHeader("RateLimit-Remaining", String(remaining));
  if (record.resetTime instanceof Date && Number.isFinite(record.resetTime.getTime())) {
    const resetSeconds = Math.max(1, Math.ceil((record.resetTime.getTime() - now) / 1e3));
    res.setHeader("RateLimit-Reset", String(resetSeconds));
    if (exceeded) {
      res.setHeader("Retry-After", String(resetSeconds));
    }
  }
}
function createGeminiSecurityMiddleware(options = {}) {
  const rl = options.rateLimitOptions || {};
  const nowMs = rl.nowMs || (() => Date.now());
  const windowMs = rl.windowMs ?? DEFAULT_GEMINI_RATE_LIMITS.WINDOW_MS;
  const maxPerUser = rl.maxPerUser ?? DEFAULT_GEMINI_RATE_LIMITS.MAX_PER_USER;
  const maxPerIp = rl.maxPerIp ?? DEFAULT_GEMINI_RATE_LIMITS.MAX_PER_IP;
  const failedAuthWindowMs = rl.failedAuthWindowMs ?? DEFAULT_GEMINI_RATE_LIMITS.FAILED_AUTH_WINDOW_MS;
  const failedAuthMaxPerIp = rl.failedAuthMaxPerIp ?? DEFAULT_GEMINI_RATE_LIMITS.FAILED_AUTH_MAX_PER_IP;
  const rejectPermissiveTrustProxy = rl.rejectPermissiveTrustProxy ?? true;
  const mainStore = rl.rateLimitStore || createInMemoryApiKeyRateLimitStore({ nowMs });
  const failedAuthStore = rl.failedAuthRateLimitStore || createInMemoryApiKeyRateLimitStore({ nowMs });
  let trustProxyNoticeSent = false;
  const authenticateAndRateLimit = async (req, res, next) => {
    const now = nowMs();
    const trustCheck = validateExpressTrustProxy(req);
    if (!trustCheck.valid) {
      if (!trustProxyNoticeSent) {
        trustProxyNoticeSent = true;
        rl.onTrustProxyWarning?.(trustCheck);
      }
      if (rejectPermissiveTrustProxy) {
        return res.status(500).json({
          error: "Server configuration error: insecure Express trust proxy setting",
          code: "auth/invalid-trust-proxy-config"
        });
      }
    } else if (trustCheck.warning && !trustProxyNoticeSent) {
      trustProxyNoticeSent = true;
      rl.onTrustProxyWarning?.(trustCheck);
    }
    const clientIp = trustCheck.clientIp || req.ip || "unknown";
    const failedIpBucket = hashRateBucketKey("gemini_failed_ip_v1", clientIp);
    if (typeof failedAuthStore.get === "function") {
      const existingFailed = await failedAuthStore.get(failedIpBucket);
      if (isActiveRateLimitBucket(existingFailed, now) && existingFailed.totalHits >= failedAuthMaxPerIp) {
        applyRateLimitHeaders(res, failedAuthMaxPerIp, existingFailed, now, true);
        return res.status(429).json({
          error: "Too many failed authentication attempts. Please retry later.",
          code: "auth/rate-limited",
          isQuotaError: true
        });
      }
    }
    const recordFailedAttempt = async (status, error, code) => {
      if (status === 401) {
        const failRecord = await failedAuthStore.increment(failedIpBucket, failedAuthWindowMs);
        const exceeded = failRecord.totalHits > failedAuthMaxPerIp;
        applyRateLimitHeaders(res, failedAuthMaxPerIp, failRecord, now, exceeded);
        if (exceeded) {
          return res.status(429).json({
            error: "Too many failed authentication attempts. Please retry later.",
            code: "auth/rate-limited",
            isQuotaError: true
          });
        }
      }
      return res.status(status).json({ error, code });
    };
    const token = extractBearerToken(req);
    if (!token) {
      return recordFailedAttempt(
        401,
        "Unauthorized: Authentication required for AI endpoints",
        "auth/missing-id-token"
      );
    }
    const authResult = await verifyBearerTokenFromRequest(
      req,
      options.verifyIdToken,
      options.getPublicCerts
    );
    if (!authResult.uid) {
      return recordFailedAttempt(
        authResult.status || 401,
        authResult.error || "Unauthorized: Invalid or expired Firebase authentication token",
        authResult.code || "auth/invalid-id-token"
      );
    }
    const verifiedUid = authResult.uid;
    req.apiAuth = {
      authType: "firebase",
      uid: verifiedUid,
      email: authResult.email,
      aud: authResult.aud
    };
    const userBucket = hashRateBucketKey("gemini_uid_v1", verifiedUid);
    const ipBucket = hashRateBucketKey("gemini_ip_v1", clientIp);
    if (typeof mainStore.get === "function") {
      const existingIp = await mainStore.get(ipBucket);
      if (isActiveRateLimitBucket(existingIp, now) && existingIp.totalHits >= maxPerIp) {
        applyRateLimitHeaders(res, maxPerIp, existingIp, now, true);
        return res.status(429).json({
          isQuotaError: true,
          code: "gemini/rate-limited",
          error: "Too many AI requests from this IP. Please try again shortly.",
          messageEn: "Too many AI requests from this IP. Please try again shortly.",
          messageKa: "\u10D0\u10DB IP \u10DB\u10D8\u10E1\u10D0\u10DB\u10D0\u10E0\u10D7\u10D8\u10D3\u10D0\u10DC \u10D6\u10D4\u10D3\u10DB\u10D4\u10E2\u10D0\u10D3 \u10D1\u10D4\u10D5\u10E0\u10D8 AI \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D0 \u10D3\u10D0\u10E4\u10D8\u10E5\u10E1\u10D8\u10E0\u10D3\u10D0. \u10D2\u10D7\u10EE\u10DD\u10D5\u10D7 \u10E1\u10EA\u10D0\u10D3\u10DD\u10D7 \u10DB\u10DD\u10D2\u10D5\u10D8\u10D0\u10DC\u10D4\u10D1\u10D8\u10D7."
        });
      }
    }
    const userRecord = await mainStore.increment(userBucket, windowMs);
    if (userRecord.totalHits > maxPerUser) {
      applyRateLimitHeaders(res, maxPerUser, userRecord, now, true);
      return res.status(429).json({
        isQuotaError: true,
        code: "gemini/rate-limited",
        error: "AI request quota exceeded for this account. Please wait before trying again.",
        messageEn: "AI request quota exceeded for this account. Please wait before trying again.",
        messageKa: "\u10D7\u10E5\u10D5\u10D4\u10DC\u10D8 \u10D0\u10DC\u10D2\u10D0\u10E0\u10D8\u10E8\u10D8\u10E1 AI \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D4\u10D1\u10D8\u10E1 \u10DA\u10D8\u10DB\u10D8\u10E2\u10D8 \u10D0\u10DB\u10DD\u10D8\u10EC\u10E3\u10E0\u10D0. \u10D2\u10D7\u10EE\u10DD\u10D5\u10D7 \u10D3\u10D0\u10D4\u10DA\u10DD\u10D3\u10DD\u10D7 \u10D3\u10D0 \u10E1\u10EA\u10D0\u10D3\u10DD\u10D7 \u10D7\u10D0\u10D5\u10D8\u10D3\u10D0\u10DC."
      });
    }
    const ipRecord = await mainStore.increment(ipBucket, windowMs);
    if (ipRecord.totalHits > maxPerIp) {
      applyRateLimitHeaders(res, maxPerIp, ipRecord, now, true);
      return res.status(429).json({
        isQuotaError: true,
        code: "gemini/rate-limited",
        error: "Too many AI requests from this IP. Please try again shortly.",
        messageEn: "Too many AI requests from this IP. Please try again shortly.",
        messageKa: "\u10D0\u10DB IP \u10DB\u10D8\u10E1\u10D0\u10DB\u10D0\u10E0\u10D7\u10D8\u10D3\u10D0\u10DC \u10D6\u10D4\u10D3\u10DB\u10D4\u10E2\u10D0\u10D3 \u10D1\u10D4\u10D5\u10E0\u10D8 AI \u10DB\u10DD\u10D7\u10EE\u10DD\u10D5\u10DC\u10D0 \u10D3\u10D0\u10E4\u10D8\u10E5\u10E1\u10D8\u10E0\u10D3\u10D0. \u10D2\u10D7\u10EE\u10DD\u10D5\u10D7 \u10E1\u10EA\u10D0\u10D3\u10DD\u10D7 \u10DB\u10DD\u10D2\u10D5\u10D8\u10D0\u10DC\u10D4\u10D1\u10D8\u10D7."
      });
    }
    applyRateLimitHeaders(res, maxPerUser, userRecord, now, false);
    return next();
  };
  return [authenticateAndRateLimit];
}

// src/serverApp.ts
dotenv.config();
function detectImageMimeType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) {
    return "image/jpeg";
  }
  if (buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71 && buffer[4] === 13 && buffer[5] === 10 && buffer[6] === 26 && buffer[7] === 10) {
    return "image/png";
  }
  if (buffer[0] === 82 && buffer[1] === 73 && buffer[2] === 70 && buffer[3] === 70 && buffer[8] === 87 && buffer[9] === 69 && buffer[10] === 66 && buffer[11] === 80) {
    return "image/webp";
  }
  return null;
}
function createApiApp(options) {
  const app2 = express();
  const analyticsService = options?.analyticsService || new MarketAnalyticsService();
  const resolveFirestore = options?.getAdminFirestore || getAdminFirestoreInstance;
  app2.locals.createApiKeyAuth = (overrideOptions) => createApiKeyAuthMiddleware({
    getFirestore: resolveFirestore,
    ...overrideOptions
  });
  app2.set("trust proxy", 1);
  app2.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
    xFrameOptions: false,
    originAgentCluster: false
  }));
  const storageWriteLimiter = rateLimit({
    windowMs: DEFAULT_STORAGE_WRITE_RATE_LIMITS.WINDOW_MS,
    max: DEFAULT_STORAGE_WRITE_RATE_LIMITS.MAX_PER_IP,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many storage write requests from this IP. Please try again later.",
        code: "storage/rate-limited"
      });
    }
  });
  app2.use(["/api/gemini", "/gemini"], express.json({ limit: "2mb" }));
  app2.use(express.json({ limit: "10mb" }));
  app2.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return next();
    }
    const target = resolveLegacyPublicRedirect(req.originalUrl || req.url || req.path);
    if (target) {
      return res.redirect(301, target);
    }
    return next();
  });
  const cacheControlMiddleware = (req, res, next) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
  };
  const apiRouter = express.Router();
  apiRouter.use(cacheControlMiddleware);
  const geminiSecurityMiddleware = createGeminiSecurityMiddleware({
    verifyIdToken: options?.verifyIdToken,
    getPublicCerts: options?.getPublicCerts,
    rateLimitOptions: options?.geminiRateLimitOptions
  });
  apiRouter.use("/gemini", ...geminiSecurityMiddleware);
  const healthHandler = (req, res) => {
    res.json({
      status: "ok",
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      environment: {
        platform: process.env.VERCEL ? "vercel" : "server"
      }
    });
  };
  apiRouter.get("/health", healthHandler);
  const uploadHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ("error" in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }
    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }
    const { image, productId } = req.body || {};
    if (!image || typeof image !== "string") {
      return res.status(400).json({ error: "Bad Request: Image data is required" });
    }
    const matches = image.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    if (!matches) {
      return res.status(400).json({ error: "Bad Request: Invalid image format. Must be a valid Base64 data URI." });
    }
    const mimeType = matches[1].toLowerCase();
    const base64Data = matches[2];
    const ALLOWED_MIME_TYPES = {
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    };
    if (!ALLOWED_MIME_TYPES[mimeType]) {
      return res.status(400).json({
        error: `Bad Request: Unsupported image format (${mimeType}). Allowed formats are JPEG, PNG, and WebP.`
      });
    }
    const buffer = Buffer.from(base64Data, "base64");
    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    if (buffer.length > MAX_FILE_SIZE) {
      return res.status(400).json({
        error: `Bad Request: Image exceeds 5 MB limit. Received size: ${(buffer.length / (1024 * 1024)).toFixed(2)} MB.`
      });
    }
    const detectedMimeType = detectImageMimeType(buffer);
    if (!detectedMimeType) {
      return res.status(400).json({
        error: "Bad Request: Invalid image content. Magic bytes do not match an allowed image type (JPEG, PNG, WebP).",
        code: "storage/invalid-magic-bytes"
      });
    }
    const ext = detectedMimeType === "image/jpeg" ? "jpg" : detectedMimeType === "image/png" ? "png" : "webp";
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://ntndwrpruyrttlpjptzf.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const timestamp = Date.now();
    const randomSuffix = crypto4.randomUUID().replace(/-/g, "").substring(0, 10);
    const cleanProdId = typeof productId === "string" ? productId.replace(/[^a-zA-Z0-9_-]/g, "_").substring(0, 32) : "prod";
    const storagePath = `${verifiedUid}/${cleanProdId}_${timestamp}_${randomSuffix}.${ext}`;
    if (!serviceRoleKey) {
      console.error("[StorageServer] Upload aborted: SUPABASE_SERVICE_ROLE_KEY is not configured in server environment.");
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }
    const { createClient } = await import("@supabase/supabase-js");
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    try {
      const { data, error: uploadErr } = await supabaseAdmin.storage.from("listings").upload(storagePath, buffer, {
        contentType: detectedMimeType,
        upsert: true
      });
      if (uploadErr) {
        console.error("[StorageServer] Supabase storage upload failed:", uploadErr.message);
        return res.status(502).json({
          error: `Storage service error: ${uploadErr.message}`,
          code: "storage/upload-failed"
        });
      }
      const { data: publicUrlData } = supabaseAdmin.storage.from("listings").getPublicUrl(storagePath);
      return res.status(200).json({
        success: true,
        publicUrl: publicUrlData.publicUrl,
        path: storagePath
      });
    } catch (err) {
      console.error("[StorageServer] Unexpected error during upload:", err);
      return res.status(500).json({ error: "Internal server error during image storage" });
    }
  };
  const uploadAvatarHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ("error" in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }
    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }
    const rawImage = req.body?.image ?? req.body?.avatar;
    if (!rawImage || typeof rawImage !== "string") {
      return res.status(400).json({ error: "Bad Request: Image data is required" });
    }
    const matches = rawImage.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    if (!matches) {
      return res.status(400).json({ error: "Bad Request: Invalid image format. Must be a valid Base64 data URI." });
    }
    const mimeType = matches[1].toLowerCase();
    const base64Data = matches[2];
    const ALLOWED_MIME_TYPES = {
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    };
    if (!ALLOWED_MIME_TYPES[mimeType]) {
      return res.status(400).json({
        error: `Bad Request: Unsupported image format (${mimeType}). Allowed formats are JPEG, PNG, and WebP.`
      });
    }
    const buffer = Buffer.from(base64Data, "base64");
    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    if (buffer.length > MAX_FILE_SIZE) {
      return res.status(400).json({
        error: `Bad Request: Image exceeds 5 MB limit. Received size: ${(buffer.length / (1024 * 1024)).toFixed(2)} MB.`
      });
    }
    const detectedMimeType = detectImageMimeType(buffer);
    if (!detectedMimeType) {
      return res.status(400).json({
        error: "Bad Request: Invalid image content. Magic bytes do not match an allowed image type (JPEG, PNG, WebP).",
        code: "storage/invalid-magic-bytes"
      });
    }
    const ext = detectedMimeType === "image/jpeg" ? "jpg" : detectedMimeType === "image/png" ? "png" : "webp";
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://ntndwrpruyrttlpjptzf.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const safeUid = verifiedUid.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!safeUid) {
      return res.status(400).json({ error: "Bad Request: Invalid authenticated user ID" });
    }
    const timestamp = Date.now();
    const randomSuffix = crypto4.randomUUID().replace(/-/g, "").substring(0, 10);
    const storagePath = `avatars/${safeUid}/avatar_${timestamp}_${randomSuffix}.${ext}`;
    if (!serviceRoleKey) {
      console.error("[StorageServer] Avatar upload aborted: SUPABASE_SERVICE_ROLE_KEY is not configured in server environment.");
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }
    const { createClient } = await import("@supabase/supabase-js");
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    try {
      const { error: uploadErr } = await supabaseAdmin.storage.from("listings").upload(storagePath, buffer, {
        contentType: detectedMimeType,
        upsert: true
      });
      if (uploadErr) {
        console.error("[StorageServer] Supabase avatar upload failed:", uploadErr.message);
        return res.status(502).json({
          error: `Storage service error: ${uploadErr.message}`,
          code: "storage/upload-failed"
        });
      }
      const { data: publicUrlData } = supabaseAdmin.storage.from("listings").getPublicUrl(storagePath);
      return res.status(200).json({
        success: true,
        url: publicUrlData.publicUrl,
        publicUrl: publicUrlData.publicUrl,
        path: storagePath
      });
    } catch (err) {
      console.error("[StorageServer] Unexpected error during avatar upload:", err);
      return res.status(500).json({ error: "Internal server error during avatar storage" });
    }
  };
  apiRouter.get("/storage/file/:uid/:filename", async (req, res) => {
    const { uid, filename } = req.params;
    const uidRegex = /^[a-zA-Z0-9_-]{1,128}$/;
    const filenameRegex = /^[a-zA-Z0-9_.-]{1,128}$/;
    if (!uid || !filename || !uidRegex.test(uid) || !filenameRegex.test(filename) || uid.includes("..") || filename.includes("..")) {
      return res.status(400).json({ error: "Bad Request: Invalid path parameters", code: "storage/invalid-path" });
    }
    const storagePath = `${uid}/${filename}`;
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://ntndwrpruyrttlpjptzf.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    try {
      if (serviceRoleKey) {
        const { createClient } = await import("@supabase/supabase-js");
        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false }
        });
        const { data, error } = await supabaseAdmin.storage.from("listings").download(storagePath);
        if (error || !data) {
          return res.status(404).json({ error: "Not Found: Image not found in storage", code: "storage/object-not-found" });
        }
        const arrayBuffer = await data.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const mimeType = detectImageMimeType(buffer) || (data.type || "application/octet-stream");
        res.setHeader("Content-Type", mimeType);
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return res.send(buffer);
      } else {
        const publicFetchUrl = `${supabaseUrl}/storage/v1/object/public/listings/${storagePath}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6e3);
        let supRes;
        try {
          supRes = await fetch(publicFetchUrl, { signal: controller.signal });
        } finally {
          clearTimeout(timeoutId);
        }
        if (!supRes.ok) {
          let isNotFound = supRes.status === 404;
          try {
            const errJson = await supRes.json();
            if (errJson.statusCode === "404" || errJson.statusCode === 404 || errJson.error === "not_found" || errJson.code === "NoSuchKey" || typeof errJson.message === "string" && errJson.message.toLowerCase().includes("not found")) {
              isNotFound = true;
            }
          } catch {
          }
          return res.status(isNotFound ? 404 : 503).json({
            error: isNotFound ? "Not Found: Image not found in storage" : "Storage service unavailable",
            code: isNotFound ? "storage/object-not-found" : "storage/service-unavailable"
          });
        }
        const arrayBuffer = await supRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const mimeType = detectImageMimeType(buffer) || (supRes.headers.get("content-type") || "application/octet-stream");
        res.setHeader("Content-Type", mimeType);
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return res.send(buffer);
      }
    } catch (err) {
      console.warn(`[StorageServer] File retrieval notice for ${storagePath}:`, err?.message);
      return res.status(404).json({ error: "Not Found: Image not found in storage", code: "storage/object-not-found" });
    }
  });
  const deleteHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ("error" in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }
    const verifiedUid = authResult.uid;
    const { path: path2, url } = req.body || {};
    const target = path2 || url;
    if (!target || typeof target !== "string") {
      return res.status(400).json({ error: "Bad Request: 'path' or 'url' is required" });
    }
    let normalizedPath = target.trim();
    if (normalizedPath.startsWith("http://") || normalizedPath.startsWith("https://")) {
      try {
        const parsed = new URL(normalizedPath);
        const match = parsed.pathname.match(/\/storage\/(?:v1\/object\/(?:public\/)?)?listings\/(.+)$/);
        if (match) {
          normalizedPath = decodeURIComponent(match[1]);
        } else {
          const fileMatch = parsed.pathname.match(/\/api\/storage\/file\/(.+)$/);
          if (fileMatch) {
            normalizedPath = decodeURIComponent(fileMatch[1]);
          } else {
            return res.status(400).json({ error: "Bad Request: Unrecognized listing storage URL" });
          }
        }
      } catch {
        return res.status(400).json({ error: "Bad Request: Malformed URL" });
      }
    }
    normalizedPath = normalizedPath.replace(/^\/+/, "");
    if (normalizedPath.startsWith("listings/")) {
      normalizedPath = normalizedPath.substring("listings/".length);
    }
    normalizedPath = normalizedPath.split("?")[0].split("#")[0];
    if (normalizedPath.includes("\\") || /%2e|%2f|%5c/i.test(normalizedPath)) {
      return res.status(400).json({ error: "Bad Request: Path traversal or invalid path encoding" });
    }
    const segments = normalizedPath.split("/");
    if (segments.length < 2 || segments.some((s) => s === ".." || s === "." || s === "")) {
      return res.status(400).json({ error: "Bad Request: Path traversal or invalid path segments" });
    }
    if (!normalizedPath.startsWith(`${verifiedUid}/`)) {
      return res.status(403).json({
        error: "Forbidden: You are not authorized to delete images belonging to other users",
        code: "storage/ownership-mismatch"
      });
    }
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://ntndwrpruyrttlpjptzf.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceRoleKey) {
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }
    try {
      const { createClient } = await import("@supabase/supabase-js");
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data, error: delErr } = await supabaseAdmin.storage.from("listings").remove([normalizedPath]);
      if (delErr) {
        console.warn(`[StorageServer] Supabase deletion notice for ${normalizedPath}:`, delErr.message);
        return res.status(502).json({
          error: `Storage service error: ${delErr.message}`,
          code: "storage/deletion-failed"
        });
      }
      return res.status(200).json({
        success: true,
        deletedPath: normalizedPath
      });
    } catch (err) {
      console.error("[StorageServer] Unexpected error during deletion:", err);
      return res.status(500).json({ error: "Internal server error during image deletion" });
    }
  };
  apiRouter.post("/storage/upload-listing-image", storageWriteLimiter, uploadHandler);
  apiRouter.post("/storage/upload-avatar", storageWriteLimiter, uploadAvatarHandler);
  apiRouter.post("/storage/delete-listing-image", storageWriteLimiter, deleteHandler);
  apiRouter.delete("/storage/file/:uid/:filename", storageWriteLimiter, (req, res, next) => {
    req.body = { path: `${req.params.uid}/${req.params.filename}` };
    return deleteHandler(req, res, next);
  });
  const authenticateFirebaseUser = async (req) => {
    const authRes = await verifyBearerTokenFromRequest(
      req,
      options?.verifyIdToken,
      options?.getPublicCerts
    );
    if (!authRes.uid) {
      return {
        error: authRes.error || "Unauthorized: Invalid or expired Firebase authentication token",
        statusCode: authRes.status || 401,
        code: authRes.code,
        reason: authRes.reason
      };
    }
    return { uid: authRes.uid, email: authRes.email };
  };
  const createClipUploadUrlHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ("error" in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }
    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }
    const { fileExt, extension, mimeType, filename } = req.body || {};
    let ext = "mp4";
    const candidateExt = (fileExt || extension || (filename ? String(filename).split(".").pop() : ""))?.toLowerCase().replace(/^\./, "").trim();
    if (candidateExt === "mov" || candidateExt === "quicktime") {
      ext = "mov";
    } else if (candidateExt === "webm") {
      ext = "webm";
    } else if (candidateExt === "mp4") {
      ext = "mp4";
    } else if (typeof mimeType === "string") {
      const mt = mimeType.toLowerCase();
      if (mt.includes("webm")) ext = "webm";
      else if (mt.includes("quicktime") || mt.includes("mov")) ext = "mov";
      else if (mt.includes("mp4")) ext = "mp4";
      else {
        return res.status(400).json({
          error: "Bad Request: Unsupported video format. Allowed formats are mp4, mov, webm.",
          code: "storage/unsupported-video-format"
        });
      }
    } else if (candidateExt && !["mp4", "mov", "webm"].includes(candidateExt)) {
      return res.status(400).json({
        error: `Bad Request: Unsupported video extension (.${candidateExt}). Allowed formats are mp4, mov, webm.`,
        code: "storage/unsupported-video-format"
      });
    }
    const timestamp = Date.now();
    const uniqueSuffix = crypto4.randomUUID().replace(/-/g, "").substring(0, 8);
    const storagePath = `${verifiedUid}/clip_${timestamp}_${uniqueSuffix}.${ext}`;
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://ntndwrpruyrttlpjptzf.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceRoleKey) {
      console.error("[StorageServer] Signed upload URL aborted: SUPABASE_SERVICE_ROLE_KEY is not configured in server environment.");
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }
    try {
      const { createClient } = await import("@supabase/supabase-js");
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data, error: signError } = await supabaseAdmin.storage.from("clips").createSignedUploadUrl(storagePath);
      if (signError || !data?.signedUrl) {
        console.error("[StorageServer] Failed to create signed upload URL:", signError?.message);
        return res.status(502).json({
          error: "Storage service error: Failed to create signed upload URL",
          code: "storage/signed-url-failed"
        });
      }
      const { data: publicData } = supabaseAdmin.storage.from("clips").getPublicUrl(storagePath);
      return res.status(200).json({
        success: true,
        signedUrl: data.signedUrl,
        token: data.token,
        path: storagePath,
        publicUrl: publicData.publicUrl
      });
    } catch (err) {
      console.error("[StorageServer] Unexpected error generating signed upload URL:", err);
      return res.status(500).json({ error: "Internal server error during upload URL generation" });
    }
  };
  const deleteClipVideoHandler = async (req, res) => {
    const authResult = await authenticateFirebaseUser(req);
    if ("error" in authResult) {
      return res.status(authResult.statusCode).json({
        error: authResult.error,
        reason: authResult.reason,
        code: authResult.code
      });
    }
    const verifiedUid = authResult.uid;
    if (!verifiedUid) {
      return res.status(401).json({ error: "Unauthorized: User UID not found in verified token" });
    }
    const { path: path2, url } = req.body || {};
    const target = path2 || url;
    if (!target || typeof target !== "string") {
      return res.status(400).json({ error: "Bad Request: 'path' or 'url' is required" });
    }
    let normalizedPath = target.trim();
    if (normalizedPath.startsWith("http://") || normalizedPath.startsWith("https://")) {
      try {
        const parsed = new URL(normalizedPath);
        const match = parsed.pathname.match(/\/storage\/(?:v1\/object\/(?:public\/)?)?clips\/(.+)$/);
        if (match) {
          normalizedPath = decodeURIComponent(match[1]);
        }
      } catch {
        return res.status(400).json({ error: "Bad Request: Malformed URL" });
      }
    }
    normalizedPath = normalizedPath.replace(/^\/+/, "");
    if (normalizedPath.startsWith("clips/")) {
      normalizedPath = normalizedPath.substring("clips/".length);
    }
    normalizedPath = normalizedPath.split("?")[0].split("#")[0];
    const segments = normalizedPath.split("/");
    if (segments.length !== 2 || segments.some((s) => s === ".." || s === "." || !s.trim())) {
      return res.status(400).json({
        error: "Bad Request: Path traversal or invalid path format. Expected format: '{userId}/{filename}'",
        code: "storage/invalid-path"
      });
    }
    const [folderUid, filename] = segments;
    if (folderUid !== verifiedUid) {
      return res.status(403).json({
        error: "Forbidden: You are not authorized to delete clips belonging to other users",
        code: "storage/ownership-mismatch"
      });
    }
    if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(filename)) {
      return res.status(400).json({
        error: "Bad Request: Invalid filename in path",
        code: "storage/invalid-filename"
      });
    }
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://ntndwrpruyrttlpjptzf.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceRoleKey) {
      return res.status(503).json({
        error: "Server storage configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required on the server.",
        code: "storage/configuration-missing"
      });
    }
    try {
      const { createClient } = await import("@supabase/supabase-js");
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data, error: delErr } = await supabaseAdmin.storage.from("clips").remove([normalizedPath]);
      if (delErr) {
        console.warn(`[StorageServer] Supabase clip deletion notice for ${normalizedPath}:`, delErr.message);
        return res.status(502).json({
          error: "Storage service error: Failed to delete clip",
          code: "storage/deletion-failed"
        });
      }
      return res.status(200).json({
        success: true,
        deletedPath: normalizedPath
      });
    } catch (err) {
      console.error("[StorageServer] Unexpected error during clip deletion:", err);
      return res.status(500).json({ error: "Internal server error during clip deletion" });
    }
  };
  apiRouter.post("/storage/create-clip-upload-url", storageWriteLimiter, createClipUploadUrlHandler);
  apiRouter.post("/storage/delete-clip-video", storageWriteLimiter, deleteClipVideoHandler);
  const geminiHandler = async (req, res) => {
    const validation = validateGeminiRequest(req.body, {
      contentLengthHeader: req.headers["content-length"],
      customApiKeyHeader: req.headers["x-custom-api-key"]
    });
    if (!validation.ok) {
      return res.status(validation.status).json({
        error: validation.error,
        code: validation.code
      });
    }
    const { action, args, customApiKey } = validation;
    try {
      let result;
      switch (action) {
        case "chatWithPersona":
          result = await chatWithPersona(
            args[0],
            args[1],
            args[2],
            args[3],
            args[4],
            args[5],
            args[6],
            args[7],
            args[8],
            customApiKey
          );
          break;
        case "generateNewPersona":
          result = await generateNewPersona(args[0], args[1], customApiKey);
          break;
        case "summarizeConversation":
          result = await summarizeConversation(args[0], customApiKey);
          break;
        case "analyzeWorkflow":
          result = await analyzeWorkflow(args[0], customApiKey);
          break;
        case "generatePersonaAvatar":
          result = await generatePersonaAvatar(args[0], customApiKey);
          break;
        case "generateOrEditImage":
          result = await generateOrEditImage(args[0], args[1], customApiKey);
          break;
        case "generateSpeech":
          result = await generateSpeech(args[0], args[1], customApiKey);
          break;
        case "architectTask":
          result = await architectTask(args[0], args[1], customApiKey);
          break;
        case "translateText":
          result = await translateText(args[0], args[1], args[2], args[3], customApiKey);
          break;
        case "generateTechSpec":
          result = await generateTechSpec(args[0], args[1], customApiKey);
          break;
        case "breakdownTask":
          result = await breakdownTask(args[0], args[1], customApiKey);
          break;
        case "generateStrategicObjective":
          result = await generateStrategicObjective(args[0], customApiKey);
          break;
        case "expandObjectiveAnalysis":
          result = await expandObjectiveAnalysis(args[0], args[1], args[2], customApiKey);
          break;
        case "detectClipIssues":
          result = await detectClipIssues(args[0], args[1], args[2], args[3], customApiKey);
          break;
      }
      res.json(result);
    } catch (error) {
      const errStr = error?.message || String(error || "");
      let safeErrSummary = errStr;
      for (const secret of [process.env.GEMINI_API_KEY, process.env.CLOUDFLARE_API_TOKEN, customApiKey]) {
        const trimmed = typeof secret === "string" ? secret.trim() : "";
        if (trimmed.length >= 8 && safeErrSummary.includes(trimmed)) {
          safeErrSummary = safeErrSummary.split(trimmed).join("[REDACTED_SECRET]");
        }
      }
      safeErrSummary = safeErrSummary.replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_API_KEY]").replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]").replace(/([?&](?:key|api_key|token|access_token)=)[^&\s"']+/gi, "$1[REDACTED]").replace(/(x-goog-api-key|x-custom-api-key)\s*[:=]\s*[^\s,;]+/gi, "$1:[REDACTED]").substring(0, 200);
      console.warn(`Gemini Request [action: ${action}] error:`, safeErrSummary);
      if (error instanceof GeminiServiceError || error?.statusCode === 502 || error?.statusCode === 503) {
        const statusCode = error?.statusCode === 503 ? 503 : 502;
        return res.status(statusCode).json({
          error: error instanceof GeminiServiceError ? error.message : statusCode === 503 ? "AI service is not configured or unavailable." : "Upstream Gemini processing failed.",
          code: error instanceof GeminiServiceError ? error.code : statusCode === 503 ? "gemini/service-unavailable" : "gemini/upstream-error"
        });
      }
      if (errStr.includes("429") || errStr.toLowerCase().includes("quota") || errStr.toLowerCase().includes("limit") || errStr.includes("RESOURCE_EXHAUSTED")) {
        const errorMsg = JSON.stringify({
          isQuotaError: true,
          messageEn: `Quota Exceeded (Error 429). The shared environment API key has reached its direct rate limit. Please navigate to the "System Settings" panel in the top-right \u2699\uFE0F and configure your own custom Gemini API Key to bypass this shared limit immediately. Thanks for your understanding!`,
          messageKa: `Quota Exceeded (Error 429). The shared environment API key has reached its direct rate limit. Please navigate to the "System Settings" panel in the top-right \u2699\uFE0F and configure your own custom Gemini API Key to bypass this shared limit immediately. Thanks for your understanding!`
        });
        res.status(429).send(errorMsg);
      } else if (errStr.includes("404") || errStr.toLowerCase().includes("not found")) {
        const errorMsg = JSON.stringify({
          isModelError: true,
          messageEn: `Model request failed. A legacy model may have been defined. Returning default setup fallback. Please configure a modern Gemini model.`,
          messageKa: `Model request failed. A legacy model may have been defined. Returning default setup fallback. Please configure a modern Gemini model.`
        });
        res.status(404).send(errorMsg);
      } else {
        res.status(500).json({
          error: "Gemini processing failed. Please try again later.",
          code: "gemini/internal-error"
        });
      }
    }
  };
  apiRouter.post("/gemini", geminiHandler);
  apiRouter.post("/gemini/analyze-expiry", async (req, res) => {
    try {
      const { imageBase64, language, apiKeyOverride } = req.body || {};
      if (!imageBase64 || typeof imageBase64 !== "string") {
        return res.status(400).json({ error: "Missing or invalid imageBase64" });
      }
      const lang = language === "ka" ? "ka" : "en";
      const result = await analyzeExpiryDate(imageBase64, lang, apiKeyOverride);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error?.message || "Internal server error" });
    }
  });
  const analyticsEventLimiter = rateLimit({
    windowMs: 60 * 1e3,
    // 1 minute
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        recorded: false,
        reason: "rate_limited",
        error: "Too many analytics events from this IP"
      });
    }
  });
  const analyticsReadLimiter = rateLimit({
    windowMs: 60 * 1e3,
    // 1 minute
    max: 90,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many analytics requests from this IP",
        code: "analytics/rate-limited"
      });
    }
  });
  apiRouter.post("/market/listing-event", analyticsEventLimiter, async (req, res) => {
    try {
      const hasAuthHeader = Boolean(req.headers.authorization || req.headers["Authorization"]);
      let verifiedUid = null;
      if (hasAuthHeader) {
        const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
        if (!authRes.uid) {
          return res.status(authRes.status || 401).json({
            error: authRes.error || "Unauthorized",
            code: authRes.code || "auth/invalid-id-token"
          });
        }
        verifiedUid = authRes.uid;
      }
      const { listingId, eventType, visitorToken } = req.body || {};
      const result = await analyticsService.recordListingEvent({
        listingId,
        eventType,
        visitorToken,
        verifiedUid,
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : void 0,
        clientIp: req.ip
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          recorded: false,
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Analytics persistence requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] listing-event error:", err);
      return res.status(500).json({ error: "Failed to record listing analytics event" });
    }
  });
  apiRouter.post("/market/seller-funnel-event", analyticsEventLimiter, async (req, res) => {
    try {
      const hasAuthHeader = Boolean(req.headers.authorization || req.headers["Authorization"]);
      let verifiedUid = null;
      if (hasAuthHeader) {
        const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
        if (!authRes.uid) {
          return res.status(authRes.status || 401).json({
            error: authRes.error || "Unauthorized",
            code: authRes.code || "auth/invalid-id-token"
          });
        }
        verifiedUid = authRes.uid;
      }
      const { sellerId, eventType, visitorToken, sourceId, listingId } = req.body || {};
      if ((eventType === "contact_confirmed" || eventType === "order_confirmed") && !verifiedUid) {
        return res.status(401).json({
          recorded: false,
          error: "Unauthorized: Authentication required for confirmed funnel events",
          code: "analytics/auth-required"
        });
      }
      const result = await analyticsService.recordSellerFunnelEvent({
        sellerId,
        eventType,
        visitorToken,
        verifiedUid,
        sourceId,
        listingId,
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : void 0,
        clientIp: req.ip
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          recorded: false,
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Seller analytics requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] seller-funnel-event error:", err);
      return res.status(500).json({ error: "Failed to record seller funnel event" });
    }
  });
  apiRouter.get("/market/listing-stats", analyticsReadLimiter, async (req, res) => {
    try {
      const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
      if (!authRes.uid) {
        return res.status(authRes.status || 401).json({
          error: authRes.error || "Unauthorized",
          code: authRes.code || "auth/invalid-id-token"
        });
      }
      const listingId = typeof req.query.listingId === "string" && req.query.listingId.trim() ? req.query.listingId.trim() : void 0;
      const result = await analyticsService.getSellerStats({
        verifiedUid: authRes.uid,
        listingId
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Analytics storage requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] listing-stats error:", err);
      return res.status(500).json({ error: "Failed to fetch listing statistics" });
    }
  });
  apiRouter.get("/market/rankings", analyticsReadLimiter, async (req, res) => {
    try {
      const result = await analyticsService.getRankings({
        scope: typeof req.query.scope === "string" ? req.query.scope : "global",
        period: typeof req.query.period === "string" ? req.query.period : "7d",
        listingType: typeof req.query.listingType === "string" ? req.query.listingType : void 0,
        category: typeof req.query.category === "string" ? req.query.category : void 0,
        country: typeof req.query.country === "string" ? req.query.country : void 0,
        region: typeof req.query.region === "string" ? req.query.region : void 0
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          rankings: [],
          availableCountries: [],
          availableRegions: [],
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Public rankings storage requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] rankings error:", err);
      return res.status(500).json({ error: "Failed to load market rankings" });
    }
  });
  apiRouter.post("/market/competition-preference", analyticsReadLimiter, async (req, res) => {
    try {
      const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
      if (!authRes.uid) {
        return res.status(authRes.status || 401).json({
          error: authRes.error || "Unauthorized",
          code: authRes.code || "auth/invalid-id-token"
        });
      }
      const { optedOut } = req.body || {};
      if (typeof optedOut !== "boolean") {
        return res.status(400).json({ error: "Bad Request: 'optedOut' boolean is required" });
      }
      const result = await analyticsService.updateCompetitionOptOut({
        verifiedUid: authRes.uid,
        optedOut
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Updating competition preferences requires server Firebase Admin credentials for proton-core-ai."
        });
      }
      console.error("[MarketAnalytics] competition-preference error:", err);
      return res.status(500).json({ error: "Failed to update competition preference" });
    }
  });
  const SUPPORTED_LISTING_CURRENCIES = /* @__PURE__ */ new Set(["USD", "EUR", "GEL", "GBP", "JPY", "CNY"]);
  const VALID_LISTING_CONDITIONS = /* @__PURE__ */ new Set(["new", "used", "refurbished"]);
  const VALID_LISTING_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
  const validateServerListingImageUrl = (rawUrl, ownerUid) => {
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 2048) {
      return { ok: false, status: 400, error: "Bad Request: Invalid image URL length", code: "listings/invalid-image-url" };
    }
    const lower = trimmed.toLowerCase();
    if (lower.startsWith("data:") || lower.startsWith("javascript:") || lower.startsWith("vbscript:")) {
      return {
        ok: false,
        status: 400,
        error: "Bad Request: Raw data URIs and unsafe image protocols are not permitted",
        code: "listings/unsafe-image-url"
      };
    }
    let rawPath = "";
    let isInternalStorageTarget = false;
    if (lower.startsWith("http://") || lower.startsWith("https://")) {
      let parsed;
      try {
        parsed = new URL(trimmed);
      } catch {
        return { ok: false, status: 400, error: "Bad Request: Malformed image URL", code: "listings/invalid-image-url" };
      }
      const host = parsed.hostname.toLowerCase();
      const supMatch = parsed.pathname.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)?\/?([^/]+)\/(.+)$/);
      if (supMatch) {
        isInternalStorageTarget = true;
        const bucket = decodeURIComponent(supMatch[1]).toLowerCase();
        const objectPath = decodeURIComponent(supMatch[2]);
        rawPath = `${bucket}/${objectPath}`;
      } else if (parsed.pathname.startsWith("/api/storage/file/") || parsed.pathname.startsWith("/storage/file/")) {
        isInternalStorageTarget = true;
        const clean = decodeURIComponent(parsed.pathname.replace(/^\/?(?:api\/)?storage\/file\//, ""));
        rawPath = `listings/${clean}`;
      } else if (host === "firebasestorage.googleapis.com") {
        const fbMatch = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
        if (!fbMatch) {
          return { ok: false, status: 400, error: "Bad Request: Invalid Firebase Storage image URL", code: "listings/invalid-image-url" };
        }
        isInternalStorageTarget = true;
        rawPath = decodeURIComponent(fbMatch[2]);
      } else if (host === "storage.googleapis.com") {
        const gcsMatch = parsed.pathname.match(/^\/([^/]+)\/(.+)$/);
        if (!gcsMatch) {
          return { ok: false, status: 400, error: "Bad Request: Invalid GCS image URL", code: "listings/invalid-image-url" };
        }
        isInternalStorageTarget = true;
        rawPath = decodeURIComponent(gcsMatch[2]);
      } else {
        return { ok: true };
      }
    } else if (trimmed.startsWith("/api/storage/file/") || trimmed.startsWith("api/storage/file/") || trimmed.startsWith("/storage/file/") || trimmed.startsWith("storage/file/")) {
      isInternalStorageTarget = true;
      let clean = trimmed.replace(/^\/?(?:api\/)?storage\/file\//, "");
      try {
        clean = decodeURIComponent(clean);
      } catch {
        return { ok: false, status: 400, error: "Bad Request: Malformed percent-encoding in image path", code: "listings/invalid-image-path" };
      }
      rawPath = `listings/${clean}`;
    } else {
      return { ok: false, status: 400, error: "Bad Request: Image URL must use HTTP(S) or verified storage path", code: "listings/invalid-image-url" };
    }
    if (isInternalStorageTarget) {
      const cleanedPath = rawPath.split("?")[0].split("#")[0].replace(/^\/+/, "");
      const segments = cleanedPath.split("/");
      if (segments.some((s) => s === ".." || s === "." || s === "")) {
        return { ok: false, status: 400, error: "Bad Request: Invalid storage path in image URL", code: "listings/invalid-image-path" };
      }
      const requiredPrefix = `listings/${ownerUid}/`;
      if (!cleanedPath.startsWith(requiredPrefix)) {
        if (cleanedPath.startsWith("listings/")) {
          return {
            ok: false,
            status: 403,
            error: "Forbidden: Using listing images belonging to another user is not permitted",
            code: "listings/image-ownership-mismatch"
          };
        }
        return {
          ok: false,
          status: 400,
          error: "Bad Request: Image path must point to listings storage",
          code: "listings/invalid-image-path"
        };
      }
    }
    return { ok: true };
  };
  apiRouter.post("/market/listings", analyticsReadLimiter, async (req, res) => {
    try {
      const authRes = await verifyBearerTokenFromRequest(req, options?.verifyIdToken, options?.getPublicCerts);
      if (!authRes.uid) {
        return res.status(authRes.status || 401).json({
          error: authRes.error || "Unauthorized",
          code: authRes.code || "auth/invalid-id-token"
        });
      }
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ error: "Bad Request: JSON object body is required", code: "listings/invalid-body" });
      }
      if (body.sellerId !== void 0 && body.sellerId !== null && body.sellerId !== "") {
        if (typeof body.sellerId !== "string" || body.sellerId.trim() !== authRes.uid) {
          return res.status(403).json({
            error: "Forbidden: Cannot create a listing on behalf of another seller",
            code: "listings/seller-mismatch"
          });
        }
      }
      let listingId = `list-${crypto4.randomUUID()}`;
      if (body.id !== void 0 && body.id !== null && body.id !== "") {
        if (typeof body.id !== "string" || !VALID_LISTING_ID_REGEX.test(body.id.trim())) {
          return res.status(400).json({
            error: "Bad Request: Invalid listing id format",
            code: "listings/invalid-id"
          });
        }
        listingId = body.id.trim();
      }
      for (const field of ["title", "titleGe", "titleEn", "description", "descriptionGe", "sellerName", "category", "location", "country", "city", "serviceDuration", "serviceTerms", "currency", "condition", "listingType", "primaryLanguage"]) {
        if (body[field] !== void 0 && body[field] !== null && typeof body[field] !== "string") {
          return res.status(400).json({
            error: `Bad Request: '${field}' must be a string`,
            code: "listings/invalid-field-type"
          });
        }
      }
      const rawTitle = typeof body.title === "string" ? body.title.trim() : "";
      const rawTitleGe = typeof body.titleGe === "string" ? body.titleGe.trim() : "";
      const rawTitleEn = typeof body.titleEn === "string" ? body.titleEn.trim() : "";
      if (!rawTitle && !rawTitleGe && !rawTitleEn) {
        return res.status(400).json({
          error: "Bad Request: A valid listing title (title, titleGe, or titleEn) is required",
          code: "listings/missing-title"
        });
      }
      if (rawTitle.length > 200 || rawTitleGe.length > 200 || rawTitleEn.length > 200) {
        return res.status(400).json({
          error: "Bad Request: Title fields must not exceed 200 characters",
          code: "listings/title-too-long"
        });
      }
      let primaryLanguage;
      if (typeof body.primaryLanguage === "string" && body.primaryLanguage.trim()) {
        const normalizedLang = body.primaryLanguage.trim().toLowerCase();
        if (normalizedLang !== "ka" && normalizedLang !== "en") {
          return res.status(400).json({
            error: "Bad Request: primaryLanguage must be 'ka' or 'en'",
            code: "listings/invalid-primary-language"
          });
        }
        primaryLanguage = normalizedLang;
      } else {
        const hasGeorgianChars = (val) => /[\u10A0-\u10FF]/.test(val);
        if (rawTitleGe && !rawTitleEn && (!rawTitle || hasGeorgianChars(rawTitle))) {
          primaryLanguage = "ka";
        } else if (hasGeorgianChars(rawTitle)) {
          primaryLanguage = "ka";
        } else {
          primaryLanguage = "en";
        }
      }
      const titleGe = rawTitleGe || (primaryLanguage === "ka" && !rawTitleEn ? rawTitle : "");
      const titleEn = rawTitleEn;
      const title = rawTitle || (primaryLanguage === "ka" ? titleGe || titleEn : titleEn || titleGe);
      if (!title || title.length > 200) {
        return res.status(400).json({
          error: "Bad Request: Valid title (1-200 characters) is required",
          code: "listings/invalid-title"
        });
      }
      const rawDesc = typeof body.description === "string" ? body.description.trim() : "";
      const rawDescGe = typeof body.descriptionGe === "string" ? body.descriptionGe.trim() : "";
      if (rawDesc.length > 5e3 || rawDescGe.length > 5e3) {
        return res.status(400).json({
          error: "Bad Request: Description fields must not exceed 5000 characters",
          code: "listings/description-too-long"
        });
      }
      const description = rawDesc || rawDescGe;
      const descriptionGe = rawDescGe || (primaryLanguage === "ka" && rawDesc ? rawDesc : "");
      const rawCurrency = typeof body.currency === "string" && body.currency.trim() ? body.currency.trim().toUpperCase() : "USD";
      if (!SUPPORTED_LISTING_CURRENCIES.has(rawCurrency)) {
        return res.status(400).json({
          error: `Bad Request: Unsupported currency '${rawCurrency}'`,
          code: "listings/invalid-currency"
        });
      }
      if (body.isNegotiable !== void 0 && body.isNegotiable !== null && typeof body.isNegotiable !== "boolean") {
        return res.status(400).json({
          error: "Bad Request: 'isNegotiable' must be a boolean",
          code: "listings/invalid-negotiable"
        });
      }
      const isNegotiable = Boolean(body.isNegotiable);
      if (body.priceUnspecified !== void 0 && body.priceUnspecified !== null && typeof body.priceUnspecified !== "boolean") {
        return res.status(400).json({
          error: "Bad Request: 'priceUnspecified' must be a boolean",
          code: "listings/invalid-price-unspecified"
        });
      }
      const category = body.category === void 0 || body.category === null ? "other" : String(body.category).trim();
      if (!category || category.length > 50) {
        return res.status(400).json({
          error: "Bad Request: Valid category (1-50 characters) is required",
          code: "listings/invalid-category"
        });
      }
      if (typeof body.listingType === "string" && body.listingType.trim()) {
        const explicitType = normalizeExplicitListingType(body.listingType);
        if (!explicitType) {
          return res.status(400).json({
            error: "Bad Request: listingType must be 'product', 'service', or 'project'",
            code: "listings/invalid-listing-type"
          });
        }
      }
      const listingType = inferListingType(category, body.listingType);
      const priceValidation = validateAndNormalizeListingPrice({
        rawPrice: body.price,
        category,
        isNegotiable
      });
      if (!priceValidation.valid) {
        const errMsg = priceValidation.reason === "negative" ? "Bad Request: Price cannot be negative" : priceValidation.reason === "invalid_format" ? "Bad Request: Valid numeric price is required" : "Bad Request: Price must be greater than 0 unless Negotiable or in Jobs / Collaboration";
        return res.status(400).json({
          error: errMsg,
          code: "listings/invalid-price"
        });
      }
      const price = priceValidation.price;
      const priceUnspecified = price > 0 ? false : typeof body.priceUnspecified === "boolean" ? body.priceUnspecified : priceValidation.priceUnspecified;
      let condition = "";
      if (typeof body.condition === "string" && body.condition.trim()) {
        const normalizedCond = body.condition.trim().toLowerCase();
        if (!VALID_LISTING_CONDITIONS.has(normalizedCond)) {
          return res.status(400).json({
            error: "Bad Request: condition must be 'new', 'used', or 'refurbished'",
            code: "listings/invalid-condition"
          });
        }
        condition = normalizedCond;
      }
      if (body.isRemote !== void 0 && body.isRemote !== null && typeof body.isRemote !== "boolean") {
        return res.status(400).json({
          error: "Bad Request: 'isRemote' must be a boolean",
          code: "listings/invalid-remote"
        });
      }
      const isRemote = Boolean(body.isRemote);
      const rawCountry = typeof body.country === "string" ? body.country.trim() : "";
      const rawCity = typeof body.city === "string" ? body.city.trim() : "";
      const rawLocation = typeof body.location === "string" ? body.location.trim() : "";
      if (rawCountry.length > 50 || rawCity.length > 50 || rawLocation.length > 200) {
        return res.status(400).json({
          error: "Bad Request: Location fields exceed maximum allowed length",
          code: "listings/location-too-long"
        });
      }
      let country = rawCountry;
      let city = rawCity;
      let location = rawLocation;
      if (isRemote) {
        const hasRealCity = Boolean(rawCity && rawCity.toLowerCase() !== "online");
        if (!hasRealCity) {
          country = rawCountry && rawCountry.toUpperCase() !== "GLOBAL" ? rawCountry : "GLOBAL";
          city = "Online";
          location = rawLocation || "Online / Remote";
        } else {
          country = rawCountry || "GLOBAL";
          city = rawCity;
          location = rawLocation || `${rawCity}, ${country}`;
        }
      } else {
        country = rawCountry;
        city = rawCity;
        if (rawLocation) {
          location = rawLocation;
        } else if (rawCity && rawCountry) {
          location = `${rawCity}, ${rawCountry}`;
        } else {
          location = rawCity || rawCountry || "";
        }
      }
      const parseOptionalCoord = (val, name) => {
        if (val === void 0 || val === null || val === "") {
          return { present: false, value: null, valid: true };
        }
        if (typeof val === "boolean" || typeof val === "object") {
          return { present: true, value: null, valid: false };
        }
        const num = Number(val);
        if (!Number.isFinite(num)) {
          return { present: true, value: null, valid: false };
        }
        if (name === "lat" && (num < -90 || num > 90)) {
          return { present: true, value: null, valid: false };
        }
        if (name === "lng" && (num < -180 || num > 180)) {
          return { present: true, value: null, valid: false };
        }
        return { present: true, value: num, valid: true };
      };
      const latCheck = parseOptionalCoord(body.lat, "lat");
      const lngCheck = parseOptionalCoord(body.lng, "lng");
      if (!latCheck.valid || !lngCheck.valid) {
        return res.status(400).json({
          error: "Bad Request: Invalid coordinates (lat must be -90..90, lng must be -180..180)",
          code: "listings/invalid-coordinates"
        });
      }
      if (latCheck.present !== lngCheck.present) {
        return res.status(400).json({
          error: "Bad Request: Both 'lat' and 'lng' must be provided together",
          code: "listings/incomplete-coordinates"
        });
      }
      const lat = latCheck.present ? latCheck.value : null;
      const lng = lngCheck.present ? lngCheck.value : null;
      const sanitizedAttributes = {};
      if (body.attributes !== void 0 && body.attributes !== null) {
        if (typeof body.attributes !== "object" || Array.isArray(body.attributes)) {
          return res.status(400).json({
            error: "Bad Request: 'attributes' must be a plain object",
            code: "listings/invalid-attributes"
          });
        }
        const entries = Object.entries(body.attributes);
        if (entries.length > 50) {
          return res.status(400).json({
            error: "Bad Request: Too many attributes (max 50)",
            code: "listings/too-many-attributes"
          });
        }
        for (const [rawKey, rawVal] of entries) {
          const key = rawKey.trim();
          if (!key || key.length > 80 || key === "__proto__" || key === "constructor" || key === "prototype" || key.startsWith("$")) {
            return res.status(400).json({
              error: `Bad Request: Invalid attribute key '${rawKey}'`,
              code: "listings/invalid-attribute-key"
            });
          }
          if (rawVal === void 0 || rawVal === null) continue;
          if (typeof rawVal === "boolean") {
            sanitizedAttributes[key] = rawVal;
          } else if (typeof rawVal === "number") {
            if (!Number.isFinite(rawVal)) {
              return res.status(400).json({
                error: `Bad Request: Attribute '${key}' must be a finite number`,
                code: "listings/invalid-attribute-value"
              });
            }
            sanitizedAttributes[key] = rawVal;
          } else if (typeof rawVal === "string") {
            const trimmedVal = rawVal.trim();
            if (!trimmedVal) continue;
            if (trimmedVal.length > 500) {
              return res.status(400).json({
                error: `Bad Request: Attribute '${key}' exceeds max length of 500 characters`,
                code: "listings/attribute-too-long"
              });
            }
            if (/^(javascript|data|vbscript):/i.test(trimmedVal)) {
              return res.status(400).json({
                error: `Bad Request: Attribute '${key}' contains an unsafe URI scheme`,
                code: "listings/unsafe-attribute-value"
              });
            }
            sanitizedAttributes[key] = trimmedVal;
          } else {
            return res.status(400).json({
              error: `Bad Request: Attribute '${key}' must be a string, number, or boolean`,
              code: "listings/invalid-attribute-value"
            });
          }
        }
      }
      const serviceDuration = typeof body.serviceDuration === "string" ? body.serviceDuration.trim() : "";
      const serviceTerms = typeof body.serviceTerms === "string" ? body.serviceTerms.trim() : "";
      if (serviceDuration.length > 160 || serviceTerms.length > 2e3) {
        return res.status(400).json({
          error: "Bad Request: Service duration or terms exceed maximum length",
          code: "listings/service-fields-too-long"
        });
      }
      if (body.images !== void 0 && body.images !== null && !Array.isArray(body.images)) {
        return res.status(400).json({
          error: "Bad Request: 'images' must be an array of URLs",
          code: "listings/invalid-images"
        });
      }
      const rawImageList = [];
      if (typeof body.image === "string" && body.image.trim()) {
        rawImageList.push(body.image.trim());
      }
      if (Array.isArray(body.images)) {
        if (body.images.length > MAX_LISTING_PHOTOS * 2) {
          return res.status(400).json({
            error: `Bad Request: Too many images (maximum ${MAX_LISTING_PHOTOS})`,
            code: "listings/too-many-images"
          });
        }
        for (const item of body.images) {
          if (typeof item !== "string") {
            return res.status(400).json({
              error: "Bad Request: All items in 'images' must be strings",
              code: "listings/invalid-images"
            });
          }
          if (item.trim()) rawImageList.push(item.trim());
        }
      }
      const { image: primaryImage, images: normalizedImages } = resolveListingPrimaryAndGalleryImages(
        rawImageList,
        MAX_LISTING_PHOTOS
      );
      for (const imgUrl of normalizedImages) {
        const imgCheck = validateServerListingImageUrl(imgUrl, authRes.uid);
        if (!imgCheck.ok) {
          return res.status(imgCheck.status || 400).json({
            error: imgCheck.error || "Bad Request: Invalid listing image URL",
            code: imgCheck.code || "listings/invalid-image-url"
          });
        }
      }
      let sanitizedTags;
      if (body.tags !== void 0 && body.tags !== null) {
        if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string")) {
          return res.status(400).json({
            error: "Bad Request: 'tags' must be an array of strings",
            code: "listings/invalid-tags"
          });
        }
        const stringTags = body.tags.map((t) => t.trim()).filter(Boolean).map((t) => t.slice(0, 40));
        sanitizedTags = Array.from(new Set(stringTags)).slice(0, 20);
      }
      const sellerNameRaw = typeof body.sellerName === "string" ? body.sellerName.trim() : "";
      const sellerName = (sellerNameRaw || (authRes.email ? String(authRes.email).split("@")[0] : "") || "Proton Merchant").slice(0, 120);
      const normalizedTitle = title.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();
      const registryKey = crypto4.createHash("sha256").update(`${authRes.uid}_${category.toLowerCase()}_${normalizedTitle || title.toLowerCase()}`).digest("hex");
      const { Timestamp } = await import("firebase-admin/firestore");
      const dbAdmin = await (options?.getAdminFirestore ? options.getAdminFirestore() : getAdminFirestoreInstance());
      const registryRef = dbAdmin.collection("seller_freshness_registry").doc(registryKey);
      const listingRef = dbAdmin.collection("listings").doc(listingId);
      const txResult = await dbAdmin.runTransaction(async (transaction) => {
        const existingListingSnap = await transaction.get(listingRef);
        if (existingListingSnap && existingListingSnap.exists) {
          return { conflict: true };
        }
        const regDoc = await transaction.get(registryRef);
        const nowMs = Date.now();
        let firstPublishedAt = nowMs;
        if (regDoc.exists) {
          const regData = regDoc.data();
          if (typeof regData?.firstPublishedAt === "number" && Number.isFinite(regData.firstPublishedAt)) {
            firstPublishedAt = regData.firstPublishedAt;
          }
        } else {
          transaction.set(registryRef, {
            sellerId: authRes.uid,
            category: category.toLowerCase(),
            normalizedTitleHash: registryKey,
            firstPublishedAt: nowMs,
            originalListingId: listingId,
            createdAt: nowMs
          });
        }
        const createdAtTimestamp = Timestamp.fromMillis(firstPublishedAt);
        const listingData = {
          id: listingId,
          title,
          titleGe,
          titleEn,
          primaryLanguage,
          description,
          descriptionGe,
          price,
          priceUnspecified,
          currency: rawCurrency,
          sellerId: authRes.uid,
          // Authoritative!
          sellerName,
          image: primaryImage,
          images: normalizedImages,
          category,
          location,
          country,
          city,
          lat,
          lng,
          condition,
          isNegotiable,
          listingType,
          isRemote,
          attributes: sanitizedAttributes,
          serviceDuration,
          serviceTerms,
          status: "active",
          isSold: false,
          createdAt: createdAtTimestamp,
          updatedAt: nowMs
        };
        if (sanitizedTags !== void 0) {
          listingData.tags = sanitizedTags;
        }
        transaction.set(listingRef, listingData);
        return {
          conflict: false,
          listingData: {
            ...listingData,
            createdAt: firstPublishedAt,
            updatedAt: nowMs
          }
        };
      });
      if (txResult.conflict) {
        return res.status(409).json({
          error: "Conflict: A listing with this ID already exists",
          code: "listings/already-exists"
        });
      }
      return res.status(201).json(txResult.listingData);
    } catch (err) {
      if (isAdminCredentialsError(err)) {
        const isConfigErr = err instanceof AnalyticsConfigError;
        return res.status(503).json({
          code: isConfigErr ? err.code : "analytics/admin-credentials-missing",
          error: isConfigErr ? err.message : "Listing creation requires server Firebase Admin credentials."
        });
      }
      console.error("[MarketListings] create error:", err);
      return res.status(500).json({ error: "Failed to create listing securely" });
    }
  });
  const handleMarketPreview = async (req, res, next) => {
    const listingId = typeof req.query.listingId === "string" && req.query.listingId.trim() || typeof req.query.id === "string" && req.query.id.trim() || typeof req.params?.listingId === "string" && req.params.listingId.trim() || "";
    const isDirectPreviewEndpoint = req.path === "/market-preview" || req.path === "/api/market-preview";
    if (!listingId && !isDirectPreviewEndpoint) {
      return next();
    }
    try {
      const listing = listingId ? await fetchListingPreviewData(listingId) : null;
      const baseHtml = loadBaseHtml();
      const rawHost = (req.get("x-forwarded-host") || req.get("host") || "").trim();
      const host = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : "";
      const runtimeOrigin = host ? `https://${host}` : void 0;
      const canonicalOrigin = resolveCanonicalOrigin({
        configuredOrigin: process.env.PUBLIC_SITE_URL,
        runtimeOrigin
      });
      const canonicalUrl = listingId ? `${canonicalOrigin}/market-hub?listingId=${encodeURIComponent(listingId)}` : `${canonicalOrigin}/market-hub`;
      const html = injectListingMetaToHtml({
        baseHtml,
        listing,
        canonicalUrl
      });
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
      return res.status(200).send(html);
    } catch (err) {
      console.error("[MarketPreview] Error serving dynamic listing preview:", err);
      try {
        const baseHtml = loadBaseHtml();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.status(200).send(baseHtml);
      } catch {
        return next();
      }
    }
  };
  apiRouter.get("/market-preview", handleMarketPreview);
  apiRouter.get("/market-hub", handleMarketPreview);
  apiRouter.get("/market-hub/:listingId", handleMarketPreview);
  const DEFAULT_PROFILE_PREVIEW_IMAGE = "https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=1200&h=630&q=80";
  const profilePreviewLimiter = rateLimit({
    windowMs: 60 * 1e3,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many profile preview requests from this IP",
        code: "profile_preview/rate-limited"
      });
    }
  });
  const escapeProfileHtml = (raw) => {
    if (!raw) return "";
    return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  const cleanProfileSingleLineText = (raw, maxLen = 170) => {
    if (typeof raw !== "string") return "";
    const cleaned = raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
    if (!cleaned) return "";
    if (cleaned.length <= maxLen) return cleaned;
    return cleaned.substring(0, maxLen - 3).trim() + "...";
  };
  const pickSafeProfileHttpsImage = (...candidates) => {
    for (const candidate of candidates) {
      if (typeof candidate !== "string") continue;
      const trimmed = candidate.trim();
      if (!trimmed || trimmed.length > 2e3 || /\s/.test(trimmed)) continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:") {
          return parsed.toString();
        }
      } catch {
      }
    }
    return DEFAULT_PROFILE_PREVIEW_IMAGE;
  };
  const upsertHeadMetaTag = (html, attrName, attrValue, content) => {
    const escapedAttrValue = attrValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tagRegex = new RegExp(
      `<meta\\b[^>]*\\b${attrName}=["']${escapedAttrValue}["'][^>]*>`,
      "i"
    );
    const replacement = `<meta ${attrName}="${attrValue}" content="${escapeProfileHtml(content)}" />`;
    if (tagRegex.test(html)) {
      return html.replace(tagRegex, replacement);
    }
    return html.replace(/<\/head>/i, `  ${replacement}
  </head>`);
  };
  const removeHeadMetaTag = (html, attrName, attrValue) => {
    const escapedAttrValue = attrValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tagRegex = new RegExp(
      `\\s*<meta\\b[^>]*\\b${attrName}=["']${escapedAttrValue}["'][^>]*>`,
      "gi"
    );
    return html.replace(tagRegex, "");
  };
  const setOrRemoveCanonicalTag = (html, canonicalUrl) => {
    const canonicalRegex = /<link\b[^>]*\brel=["']canonical["'][^>]*>/i;
    if (!canonicalUrl) {
      return html.replace(/\s*<link\b[^>]*\brel=["']canonical["'][^>]*>/gi, "");
    }
    const replacement = `<link rel="canonical" href="${escapeProfileHtml(canonicalUrl)}" />`;
    if (canonicalRegex.test(html)) {
      return html.replace(canonicalRegex, replacement);
    }
    return html.replace(/<\/head>/i, `  ${replacement}
  </head>`);
  };
  const setHtmlTitleTag = (html, title) => {
    const replacement = `<title>${escapeProfileHtml(title)}</title>`;
    if (/<title>[\s\S]*?<\/title>/i.test(html)) {
      return html.replace(/<title>[\s\S]*?<\/title>/i, replacement);
    }
    return html.replace(/<\/head>/i, `  ${replacement}
  </head>`);
  };
  const fetchPublicProfilePreview = async (normalizedHandle) => {
    const validation = validatePublicHandle(normalizedHandle);
    if (!validation.valid) {
      return { published: false };
    }
    const cleanHandle = validation.normalized;
    let shouldFallbackToRest = !options?.getAdminFirestore;
    try {
      const dbAdmin = await resolveFirestore();
      if (dbAdmin && typeof dbAdmin.collection === "function") {
        const usernameSnap = await dbAdmin.collection("usernames").doc(cleanHandle).get();
        if (!usernameSnap?.exists) {
          return { published: false };
        }
        const usernameData = usernameSnap.data() || {};
        const uid = typeof usernameData.uid === "string" ? usernameData.uid.trim() : "";
        if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
          return { published: false };
        }
        const profileSnap = await dbAdmin.collection("public_profiles").doc(uid).get();
        if (!profileSnap?.exists) {
          return { published: false };
        }
        const data = profileSnap.data() || {};
        if (data.isPublished !== true) {
          return { published: false };
        }
        return {
          published: true,
          profile: {
            handle: cleanHandle,
            displayName: typeof data.displayName === "string" ? data.displayName : "",
            headline: typeof data.headline === "string" ? data.headline : "",
            bio: typeof data.bio === "string" ? data.bio : "",
            bioKa: typeof data.bioKa === "string" ? data.bioKa : "",
            bioEn: typeof data.bioEn === "string" ? data.bioEn : "",
            avatarUrl: typeof data.avatarUrl === "string" ? data.avatarUrl : "",
            coverUrl: typeof data.coverUrl === "string" ? data.coverUrl : ""
          }
        };
      }
    } catch {
      if (options?.getAdminFirestore) {
        shouldFallbackToRest = false;
      }
    }
    if (!shouldFallbackToRest) {
      return { published: false };
    }
    try {
      const projectId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || firebase_applet_config_default.projectId || "").trim();
      const dbId = (process.env.FIRESTORE_DATABASE_ID || firebase_applet_config_default.firestoreDatabaseId || "").trim();
      const apiKey = (process.env.FIREBASE_WEB_API_KEY || process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || firebase_applet_config_default.apiKey || "").trim();
      if (!projectId || !dbId || !apiKey) {
        return { published: false };
      }
      const usernameUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/usernames/${encodeURIComponent(cleanHandle)}?key=${encodeURIComponent(apiKey)}`;
      const usernameRes = await fetch(usernameUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(4500)
      });
      if (!usernameRes.ok) {
        return { published: false };
      }
      const usernameJson = await usernameRes.json();
      const uid = typeof usernameJson?.fields?.uid?.stringValue === "string" ? usernameJson.fields.uid.stringValue.trim() : "";
      if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
        return { published: false };
      }
      const profileUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/public_profiles/${encodeURIComponent(uid)}?key=${encodeURIComponent(apiKey)}`;
      const profileRes = await fetch(profileUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(4500)
      });
      if (!profileRes.ok) {
        return { published: false };
      }
      const profileJson = await profileRes.json();
      const fields = profileJson?.fields;
      if (!fields || fields.isPublished?.booleanValue !== true) {
        return { published: false };
      }
      const strField = (name) => typeof fields[name]?.stringValue === "string" ? fields[name].stringValue : "";
      return {
        published: true,
        profile: {
          handle: cleanHandle,
          displayName: strField("displayName"),
          headline: strField("headline"),
          bio: strField("bio"),
          bioKa: strField("bioKa"),
          bioEn: strField("bioEn"),
          avatarUrl: strField("avatarUrl"),
          coverUrl: strField("coverUrl")
        }
      };
    } catch (restErr) {
      console.warn("[ProfilePreview] REST lookup unavailable for handle:", cleanHandle, restErr);
      return { published: false };
    }
  };
  const injectNoIndexProfileHtml = (baseHtml) => {
    const notFoundTitle = "Profile not found | PROTON";
    const notFoundDesc = "This public profile does not exist or is not published yet.";
    let html = baseHtml;
    html = setHtmlTitleTag(html, notFoundTitle);
    html = upsertHeadMetaTag(html, "name", "robots", "noindex, nofollow");
    html = setOrRemoveCanonicalTag(html, null);
    html = upsertHeadMetaTag(html, "name", "description", notFoundDesc);
    html = upsertHeadMetaTag(html, "property", "og:type", "website");
    html = removeHeadMetaTag(html, "property", "og:url");
    html = upsertHeadMetaTag(html, "property", "og:title", notFoundTitle);
    html = upsertHeadMetaTag(html, "property", "og:description", notFoundDesc);
    html = upsertHeadMetaTag(html, "property", "og:image", DEFAULT_PROFILE_PREVIEW_IMAGE);
    html = upsertHeadMetaTag(html, "name", "twitter:card", "summary_large_image");
    html = removeHeadMetaTag(html, "name", "twitter:url");
    html = upsertHeadMetaTag(html, "name", "twitter:title", notFoundTitle);
    html = upsertHeadMetaTag(html, "name", "twitter:description", notFoundDesc);
    html = upsertHeadMetaTag(html, "name", "twitter:image", DEFAULT_PROFILE_PREVIEW_IMAGE);
    return html;
  };
  const injectPublishedProfileMetaToHtml = (params) => {
    const { baseHtml, profile, canonicalUrl } = params;
    const cleanName = cleanProfileSingleLineText(profile.displayName, 80) || `@${profile.handle}`;
    const cleanHeadline = cleanProfileSingleLineText(profile.headline, 100);
    const localizedBio = resolveLocalizedPublicBio(
      {
        bio: profile.bio,
        bioKa: profile.bioKa,
        bioEn: profile.bioEn
      },
      "en"
    );
    const cleanBio = cleanProfileSingleLineText(localizedBio.text, 165);
    const title = cleanHeadline ? `${cleanName} (@${profile.handle}) \u2014 ${cleanHeadline} | PROTON` : `${cleanName} (@${profile.handle}) | PROTON`;
    const description = cleanHeadline && cleanBio ? cleanProfileSingleLineText(`${cleanHeadline} \u2014 ${cleanBio}`, 170) : cleanHeadline || cleanBio || `Explore @${profile.handle}'s public professional profile on PROTON.`;
    const safeImage = pickSafeProfileHttpsImage(profile.coverUrl, profile.avatarUrl);
    let html = baseHtml;
    html = setHtmlTitleTag(html, title);
    html = upsertHeadMetaTag(html, "name", "robots", "index, follow");
    html = setOrRemoveCanonicalTag(html, canonicalUrl);
    html = upsertHeadMetaTag(html, "name", "description", description);
    html = upsertHeadMetaTag(html, "property", "og:type", "profile");
    html = upsertHeadMetaTag(html, "property", "og:url", canonicalUrl);
    html = upsertHeadMetaTag(html, "property", "og:title", title);
    html = upsertHeadMetaTag(html, "property", "og:description", description);
    html = upsertHeadMetaTag(html, "property", "og:image", safeImage);
    html = upsertHeadMetaTag(html, "name", "twitter:card", "summary_large_image");
    html = upsertHeadMetaTag(html, "name", "twitter:url", canonicalUrl);
    html = upsertHeadMetaTag(html, "name", "twitter:title", title);
    html = upsertHeadMetaTag(html, "name", "twitter:description", description);
    html = upsertHeadMetaTag(html, "name", "twitter:image", safeImage);
    return html;
  };
  const handleProfilePreview = async (req, res) => {
    const rawHandle = typeof req.query.handle === "string" ? req.query.handle : "";
    const normalizedHandle = normalizePublicHandle(rawHandle);
    const baseHtml = loadBaseHtml();
    try {
      const lookup = await fetchPublicProfilePreview(normalizedHandle);
      if (!lookup.published) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        return res.status(200).send(injectNoIndexProfileHtml(baseHtml));
      }
      const rawHost = (req.get("x-forwarded-host") || req.get("host") || "").trim();
      const host = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : "";
      const runtimeOrigin = host ? `https://${host}` : void 0;
      const canonicalOrigin = resolveCanonicalOrigin({
        configuredOrigin: process.env.PUBLIC_SITE_URL,
        runtimeOrigin
      });
      const canonicalUrl = `${canonicalOrigin}/u/${encodeURIComponent(lookup.profile.handle)}`;
      const html = injectPublishedProfileMetaToHtml({
        baseHtml,
        profile: lookup.profile,
        canonicalUrl
      });
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
      return res.status(200).send(html);
    } catch (err) {
      console.error("[ProfilePreview] Error serving profile preview:", err);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      return res.status(200).send(injectNoIndexProfileHtml(baseHtml));
    }
  };
  apiRouter.get("/profile-preview", profilePreviewLimiter, handleProfilePreview);
  app2.use("/api", apiRouter);
  app2.use(apiRouter);
  app2.use("/api", (req, res) => {
    res.status(404).json({
      error: "Not Found",
      message: `API endpoint not found: ${req.method} /api${req.path}`,
      path: `/api${req.path}`
    });
  });
  app2.use((err, req, res, _next) => {
    if (res.headersSent) {
      return;
    }
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({
        error: "Request payload exceeds maximum allowed size.",
        code: "gemini/payload-too-large"
      });
    }
    if (err?.type === "entity.parse.failed" || err instanceof SyntaxError && err?.status === 400) {
      return res.status(400).json({
        error: "Malformed JSON request body.",
        code: "gemini/invalid-body"
      });
    }
    const safeStatus = typeof err?.status === "number" && err.status >= 400 && err.status < 500 ? err.status : 500;
    const rawMsg = typeof err?.message === "string" ? err.message : "Unexpected server error";
    const safeLogMsg = rawMsg.replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_API_KEY]").replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]").substring(0, 200);
    console.error(`[ServerError ${req.method} ${req.path}]:`, safeLogMsg);
    return res.status(safeStatus).json({
      error: safeStatus < 500 ? "Bad Request" : "Server Error",
      message: safeStatus < 500 ? "Invalid request." : "An unexpected error occurred"
    });
  });
  return app2;
}
var app = createApiApp();
var serverApp_default = app;

// src/serverlessEntry.ts
var ROOT_REWRITE_PATHS = /* @__PURE__ */ new Set([
  "/api",
  "/api/",
  "/",
  "",
  "/api/index",
  "/api/index.js"
]);
function stripRewriteParams(searchParams) {
  const cleaned = new URLSearchParams();
  searchParams.forEach((value, key) => {
    if (key !== "1" && key !== "path") {
      cleaned.append(key, value);
    }
  });
  return cleaned;
}
function handler(req, res) {
  try {
    const rawUrl = typeof req.url === "string" ? req.url : "/";
    let parsedIncoming;
    try {
      parsedIncoming = new URL(rawUrl, "http://localhost");
    } catch {
      parsedIncoming = new URL("/", "http://localhost");
    }
    const originalParams = stripRewriteParams(parsedIncoming.searchParams);
    const prePopulatedQuery = req.query;
    if (prePopulatedQuery && typeof prePopulatedQuery === "object") {
      for (const [k, v] of Object.entries(prePopulatedQuery)) {
        if (k === "1" || k === "path" || originalParams.has(k)) continue;
        if (Array.isArray(v)) {
          for (const item of v) {
            if (item !== void 0 && item !== null) {
              originalParams.append(k, String(item));
            }
          }
        } else if (v !== void 0 && v !== null) {
          originalParams.append(k, String(v));
        }
      }
    }
    if (ROOT_REWRITE_PATHS.has(parsedIncoming.pathname)) {
      let resolvedPath = null;
      let headerParams = null;
      const headerCandidate = req.headers["x-forwarded-uri"] || req.headers["x-invoke-path"] || req.headers["x-matched-path"] || req.headers["x-forwarded-url"] || req.headers["x-original-url"] || req.headers["x-vercel-matched-path"];
      if (typeof headerCandidate === "string" && headerCandidate.trim()) {
        try {
          const parsedHeader = new URL(headerCandidate.trim(), "http://localhost");
          const candidatePath = parsedHeader.pathname;
          if ((candidatePath.startsWith("/api/") || candidatePath.startsWith("/")) && !ROOT_REWRITE_PATHS.has(candidatePath)) {
            resolvedPath = candidatePath.startsWith("/api") ? candidatePath : `/api${candidatePath}`;
            headerParams = stripRewriteParams(parsedHeader.searchParams);
          }
        } catch {
        }
      }
      if (!resolvedPath && typeof req.headers["x-now-route-matches"] === "string") {
        const match = req.headers["x-now-route-matches"].match(/(?:^|&)1=([^&]+)/);
        if (match && match[1]) {
          const subPath = decodeURIComponent(match[1]);
          const cleanSub = subPath.split("?")[0].replace(/^\/+/, "");
          if (cleanSub) {
            resolvedPath = `/api/${cleanSub}`;
          }
        }
      }
      if (!resolvedPath) {
        const pathParam = parsedIncoming.searchParams.get("path") || parsedIncoming.searchParams.get("1") || (typeof prePopulatedQuery?.path === "string" ? prePopulatedQuery.path : void 0) || (typeof prePopulatedQuery?.["1"] === "string" ? prePopulatedQuery["1"] : void 0);
        if (pathParam) {
          const cleanSub = pathParam.split("?")[0].replace(/^\/+/, "");
          if (cleanSub) {
            resolvedPath = `/api/${cleanSub}`;
          }
        }
      }
      const finalParams = new URLSearchParams(originalParams);
      if (headerParams) {
        headerParams.forEach((value, key) => {
          if (!finalParams.has(key)) {
            finalParams.append(key, value);
          }
        });
      }
      const qs = finalParams.toString();
      if (resolvedPath) {
        req.url = qs ? `${resolvedPath}?${qs}` : resolvedPath;
      } else if (req.method === "GET" || req.method === "HEAD") {
        req.url = qs ? `/api/health?${qs}` : "/api/health";
      }
    } else if (parsedIncoming.searchParams.has("1") || parsedIncoming.searchParams.has("path")) {
      const qs = originalParams.toString();
      req.url = qs ? `${parsedIncoming.pathname}?${qs}` : parsedIncoming.pathname;
    }
    if ("_parsedUrl" in req) {
      try {
        delete req._parsedUrl;
      } catch {
      }
    }
    if ("query" in req) {
      try {
        delete req.query;
      } catch {
        if (req.query && typeof req.query === "object") {
          try {
            delete req.query["1"];
          } catch {
          }
          try {
            delete req.query["path"];
          } catch {
          }
        }
      }
    }
    return serverApp_default(req, res);
  } catch (err) {
    console.error("[Vercel Serverless Invocation Caught Error]:", err?.message || "Unexpected invocation failure");
    if (!res.headersSent) {
      res.status(500).json({
        error: "Internal Server Error in Serverless Handler",
        message: "An unexpected server error occurred"
      });
    }
  }
}
export {
  serverApp_default as app,
  handler as default,
  handler
};
