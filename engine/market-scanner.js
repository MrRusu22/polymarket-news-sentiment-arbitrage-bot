import { CONFIG } from '../shared/config.js';
import { normalizeText } from '../shared/utils.js';

let watchedMarkets = [];
let keywordIndex = new Map(); // keyword → [marketId, ...]

// Stop words to exclude from keyword indexing
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'will', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'can', 'could', 'would', 'should',
  'may', 'might', 'shall', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by',
  'from', 'as', 'into', 'about', 'between', 'through', 'during', 'before', 'after',
  'above', 'below', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further',
  'then', 'once', 'and', 'but', 'or', 'nor', 'not', 'so', 'yet', 'both', 'either',
  'neither', 'each', 'every', 'all', 'any', 'few', 'more', 'most', 'other', 'some',
  'such', 'no', 'only', 'own', 'same', 'than', 'too', 'very', 'just', 'because',
  'if', 'when', 'where', 'how', 'what', 'which', 'who', 'whom', 'this', 'that',
  'these', 'those', 'it', 'its', 'he', 'she', 'they', 'we', 'you', 'i', 'me',
  'him', 'her', 'us', 'them', 'my', 'your', 'his', 'our', 'their',
  // Common short words that cause false matches
  'van', 'der', 'von', 'den', 'das', 'del', 'des', 'new', 'old', 'big',
  'get', 'got', 'set', 'let', 'put', 'say', 'said', 'says', 'also',
  'one', 'two', 'first', 'last', 'next', 'back', 'make', 'made',
  'many', 'much', 'year', 'years', 'day', 'days', 'time', 'way',
  'part', 'take', 'come', 'came', 'know', 'think', 'see', 'look',
  'want', 'give', 'use', 'find', 'tell', 'ask', 'work', 'seem',
  'try', 'leave', 'call', 'keep', 'still', 'long', 'high', 'start',
  'might', 'show', 'people', 'country', 'number',
  'become', 'becomes', 'least', 'than', 'more', 'less', 'much',
  'before', 'after', 'during', 'while', 'until', 'since',
  // Too generic - cause false matches across many markets
  'world', 'states', 'united', 'national', 'international',
  'will', 'wins', 'able', 'likely', 'above', 'below', 'reach',
  'million', 'billion', 'percent', 'rate', 'price', 'cost',
  'march', 'april', 'june', 'july', 'august', 'september',
  'october', 'november', 'december', 'january', 'february', '2025', '2026', '2027', '2028',
]);

// Category inference from market question keywords
const CATEGORY_PATTERNS = {
  politics: /\b(trump|biden|harris|election|vote|poll|congress|senate|house|democrat|republican|gop|president|governor|mayor|party|impeach|legislation|bill passes|executive order|cabinet|political|supreme court|scotus)\b/i,
  crypto: /\b(bitcoin|btc|ethereum|eth|crypto|blockchain|defi|nft|solana|dogecoin|token|coin|mining|halving|binance|coinbase)\b/i,
  finance: /\b(fed|interest rate|inflation|gdp|stock|s&p|nasdaq|dow|market crash|recession|treasury|bond|fomc|tariff|trade war|oil price|opec|revenue|budget|deficit|debt)\b/i,
  sports: /\b(nba|nfl|mlb|nhl|fifa|premier league|championship|super bowl|world cup|playoffs|mvp|draft|lakers|yankees|olympics|medal|athlete)\b/i,
  tech: /\b(ai|artificial intelligence|openai|google|apple|microsoft|meta|tesla|spacex|tiktok|ban|antitrust|tech regulation|gta|gaming)\b/i,
  world: /\b(ukraine|russia|china|taiwan|iran|israel|gaza|nato|un|war|conflict|ceasefire|sanctions|missile|nuclear|europe|asia|middle east|africa)\b/i,
  science: /\b(climate|weather|hurricane|earthquake|pandemic|virus|vaccine|fda|health|medical|nasa|space|mars|moon)\b/i,
};

function inferCategory(question) {
  for (const [cat, pattern] of Object.entries(CATEGORY_PATTERNS)) {
    if (pattern.test(question)) return cat;
  }
  return 'other';
}

function extractKeywords(text) {
  return normalizeText(text)
    .split(' ')
    .filter(w => w.length > 3 && !STOP_WORDS.has(w));
}

// Track how many markets each keyword appears in (for IDF-like weighting)
let keywordMarketCount = new Map(); // keyword → number of markets it appears in

function buildKeywordIndex(markets) {
  keywordIndex = new Map();
  keywordMarketCount = new Map();

  for (const market of markets) {
    const keywords = [...new Set(extractKeywords(market.question))]; // unique per market
    for (const kw of keywords) {
      if (!keywordIndex.has(kw)) keywordIndex.set(kw, []);
      keywordIndex.get(kw).push(market.id);
      keywordMarketCount.set(kw, (keywordMarketCount.get(kw) || 0) + 1);
    }
  }
}

/**
 * Fetch markets from Gamma API with pagination.
 */
async function fetchMarketPage(offset = 0) {
  const url = `${CONFIG.gammaBaseUrl}/markets?closed=false&active=true&limit=100&offset=${offset}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gamma API ${res.status}: ${res.statusText}`);
  return res.json();
}

export async function scanMarkets() {
  try {
    // Fetch multiple pages to get more markets
    const pages = await Promise.all([
      fetchMarketPage(0),
      fetchMarketPage(100),
      fetchMarketPage(200),
    ]);
    const allMarkets = pages.flat();

    // Filter for suitable markets
    watchedMarkets = allMarkets
      .filter(m => {
        const volume = parseFloat(m.volume || '0');
        if (volume < CONFIG.minMarketVolume) return false;
        if (m.closed || m.archived) return false;

        if (m.endDate) {
          const hoursLeft = (new Date(m.endDate) - Date.now()) / (1000 * 60 * 60);
          if (hoursLeft < CONFIG.minHoursToClose) return false;
        }

        if (!m.outcomes || m.outcomes.length < 2) return false;
        return true;
      })
      .map(m => {
        const prices = m.outcomePrices ? JSON.parse(m.outcomePrices) : [0.5, 0.5];
        return {
          id: m.id,
          conditionId: m.conditionId,
          question: m.question,
          category: inferCategory(m.question),
          outcomes: m.outcomes,
          outcomePrices: prices,
          yesPrice: parseFloat(prices[0]) || 0.5,
          volume: parseFloat(m.volume || '0'),
          endDate: m.endDate,
          slug: m.slug,
          closed: m.closed,
          resolved: m.resolved,
        };
      })
      // Filter out markets with extreme odds (essentially settled)
      .filter(m => m.yesPrice >= 0.03 && m.yesPrice <= 0.97);

    // Deduplicate by ID (in case pages overlap)
    const seen = new Set();
    watchedMarkets = watchedMarkets.filter(m => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });

    buildKeywordIndex(watchedMarkets);

    console.log(`  [Scanner] Watching ${watchedMarkets.length} markets (${allMarkets.length} total fetched)`);
    return watchedMarkets;
  } catch (err) {
    console.error(`  [Scanner] Error fetching markets:`, err.message);
    return watchedMarkets;
  }
}

export function getWatchedMarkets() {
  return watchedMarkets;
}

/**
 * Match a news headline to watched markets.
 * Uses IDF-weighted scoring: rare keywords (specific names, topics) count more
 * than common ones (country names shared across many markets).
 * Returns markets sorted by relevance score (best first).
 */
export function matchNewsToMarkets(headline) {
  const newsKeywords = extractKeywords(headline);
  if (newsKeywords.length === 0) return [];

  const totalMarkets = watchedMarkets.length || 1;

  // Score each market using IDF-weighted keyword overlap
  const scores = new Map(); // marketId → { rawCount, weightedScore }
  for (const kw of newsKeywords) {
    const marketIds = keywordIndex.get(kw) || [];
    if (marketIds.length === 0) continue;

    // IDF: keywords appearing in fewer markets are worth more
    // A keyword in 1 market is very specific; in 100 markets it's generic
    const idf = Math.log(totalMarkets / marketIds.length);

    for (const id of marketIds) {
      if (!scores.has(id)) scores.set(id, { rawCount: 0, weightedScore: 0 });
      const s = scores.get(id);
      s.rawCount++;
      s.weightedScore += idf;
    }
  }

  // Filter: require at least 2 keyword matches AND minimum weighted score
  const matches = [];
  for (const [marketId, { rawCount, weightedScore }] of scores) {
    if (rawCount >= 2) {
      const market = watchedMarkets.find(m => m.id === marketId);
      if (!market) continue;

      // Normalize score by market question length (shorter questions = less keyword opportunity)
      const marketKeywords = extractKeywords(market.question);
      const coverage = rawCount / Math.max(marketKeywords.length, 1);

      matches.push({ market, rawCount, weightedScore, coverage });
    }
  }

  // Sort by weighted score (IDF-based), then by coverage as tiebreaker
  matches.sort((a, b) => b.weightedScore - a.weightedScore || b.coverage - a.coverage);

  // Only return top matches (max 3)
  return matches.slice(0, 3).map(m => m.market);
}

/**
 * Check if any markets have resolved.
 */
export async function checkResolutions() {
  const resolved = [];
  for (const market of watchedMarkets) {
    try {
      const res = await fetch(`${CONFIG.gammaBaseUrl}/markets/${market.id}`);
      if (!res.ok) continue;
      const data = await res.json();
      if (data.resolved && data.outcome) {
        resolved.push({
          marketId: market.id,
          question: market.question,
          outcome: data.outcome,
        });
      }
    } catch {
      // skip failures silently
    }
  }
  return resolved;
}
