import 'dotenv/config';

export const TRADING_ENABLED = false;

export const CONFIG = {
  // Dashboard
  dashboardPort: parseInt(process.env.DASHBOARD_PORT || '3847', 10),

  // Trading
  startingBalance: parseFloat(process.env.STARTING_BALANCE || '500'),
  maxPositionPct: 0.15,
  minConfidence: 65,
  maxDailyLoss: 75,
  maxConcurrentPositions: 4,

  // Groq LLM
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: 'llama-3.3-70b-versatile',
  groqBaseUrl: 'https://api.groq.com/openai/v1',
  groqMaxDailyRequests: 900,
  groqMinIntervalMs: 2_000,

  // Currents API
  currentsApiKey: process.env.CURRENTS_API_KEY || '',
  currentsBaseUrl: 'https://api.currentsapi.services/v1',

  // Polymarket
  gammaBaseUrl: 'https://gamma-api.polymarket.com',

  // RSS feeds
  rssFeeds: [
    'https://rss.nytimes.com/services/xml/rss/nyt/World.xml',
    'https://rss.nytimes.com/services/xml/rss/nyt/Politics.xml',
    'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml',
    'https://rss.app/feeds/v1.1/tcrYJTNPYjMhIrEh.xml',  // AP News
    'http://rss.cnn.com/rss/edition.rss',
    'https://www.aljazeera.com/xml/rss/all.xml',
    'https://feeds.nbcnews.com/nbcnews/public/news',
  ],

  // Timing
  newsPollIntervalMs: 60_000,
  marketScanIntervalMs: 5 * 60_000,
  currentsPollIntervalMs: 5 * 60_000,
  resolutionCheckIntervalMs: 5 * 60_000,

  // Market filters
  minMarketVolume: 10_000,
  minHoursToClose: 1,
};
