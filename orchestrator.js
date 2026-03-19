import { CONFIG } from './shared/config.js';
import { Broker } from './shared/broker.js';
import { sleep } from './shared/utils.js';
import { scanMarkets, matchNewsToMarkets, getWatchedMarkets, checkResolutions } from './engine/market-scanner.js';
import { startNewsFetcher } from './engine/news-fetcher.js';
import { analyzeSentiment, getSentimentStats } from './engine/sentiment.js';
import { evaluateSignal } from './engine/trader.js';
import { startDashboard } from './dashboard/server.js';

let wsBroadcast = null;

function broadcast(type, data) {
  if (wsBroadcast) wsBroadcast(JSON.stringify({ type, data, timestamp: Date.now() }));
}

let totalNewsScanned = 0;
let signalsToday = 0;
let signalsResetDate = new Date().toISOString().slice(0, 10);

function resetSignalsIfNewDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (signalsResetDate !== today) {
    signalsToday = 0;
    signalsResetDate = today;
  }
}

function broadcastStats(broker) {
  const state = broker.getState();
  const stats = broker.getStats();
  const winRate = stats.totalTrades > 0
    ? Math.round((stats.wins / (stats.wins + stats.losses)) * 100) || 0
    : 0;

  broadcast('stats_update', {
    balance: state.balance,
    startingBalance: state.startingBalance,
    netPnl: stats.totalPnl,
    pnlPct: stats.totalPnl / state.startingBalance,
    winRate,
    wins: stats.wins,
    losses: stats.losses,
    totalTrades: stats.totalTrades,
    activePositions: state.positions.length,
    deployedAmount: state.positions.reduce((sum, p) => sum + p.amount, 0),
    newsScanned: totalNewsScanned,
    signalsToday,
    plHistory: state.plHistory,
    positions: state.positions,
    tradeHistory: state.tradeHistory.slice(-15),
  });
}

async function handleNewArticles(articles, broker) {
  totalNewsScanned += articles.length;
  resetSignalsIfNewDay();

  for (const article of articles) {
    // Match to markets using title + description for broader coverage
    const matchText = article.description
      ? `${article.title} ${article.description}`
      : article.title;
    const matchedMarkets = matchNewsToMarkets(matchText);

    if (matchedMarkets.length === 0) {
      // Still broadcast to dashboard (latest 10 unmatched headlines for context)
      broadcast('news_item', {
        title: article.title,
        source: article.source,
        pubDate: article.pubDate,
      });
      continue;
    }

    // Analyze sentiment for best match
    const market = matchedMarkets[0];
    console.log(`  [Match] "${article.title.slice(0, 60)}..." → "${market.question.slice(0, 50)}..."`);

    const sentiment = await analyzeSentiment(article.title, market.question);

    // Broadcast with match info (even if sentiment failed)
    broadcast('news_item', {
      title: article.title,
      source: article.source,
      pubDate: article.pubDate,
      sentiment: sentiment ? (sentiment.direction === 'YES' ? 'bullish' : 'bearish') : 'neutral',
      confidence: sentiment ? sentiment.confidence : 0,
      market: market.question,
    });

    if (!sentiment) continue;

    signalsToday++;

    // Get current price for the direction
    const priceIndex = sentiment.direction === 'YES' ? 0 : 1;
    const currentPrice = parseFloat(market.outcomePrices[priceIndex]) || 0.5;

    // Evaluate trading signal
    const result = evaluateSignal({
      marketId: market.id,
      marketQuestion: market.question,
      direction: sentiment.direction,
      confidence: sentiment.confidence,
      reasoning: sentiment.reasoning,
      currentPrice,
      endDate: market.endDate,
    }, broker);

    if (result.traded) {
      broadcast('trade_executed', {
        action: 'BUY',
        direction: sentiment.direction,
        market: market.question,
        amount: result.position.amount,
        price: currentPrice,
        confidence: sentiment.confidence,
        reasoning: sentiment.reasoning,
        timestamp: Date.now(),
      });

      broadcast('position_update', {
        positions: broker.getPositions(),
      });
    } else {
      console.log(`  [Trader] Skip: ${result.reason}`);
    }

    broadcastStats(broker);
  }
}

async function resolutionLoop(broker) {
  while (true) {
    try {
      // Check for market resolutions
      const resolved = await checkResolutions();
      for (const { marketId, question, outcome } of resolved) {
        const trades = broker.resolveMarket(marketId, outcome);
        if (trades.length > 0) {
          console.log(`  [Resolve] "${question}" → ${outcome} | ${trades.map(t => `${t.won ? 'WIN' : 'LOSS'} $${t.pnl.toFixed(2)}`).join(', ')}`);

          for (const trade of trades) {
            broadcast('trade_executed', {
              action: 'RESOLVE',
              direction: trade.direction,
              market: trade.marketQuestion,
              amount: trade.amount,
              pnl: trade.pnl,
              won: trade.won,
              outcome,
              timestamp: Date.now(),
            });
          }

          broadcast('position_update', { positions: broker.getPositions() });
          broadcastStats(broker);
        }
      }

      // Expire positions older than 30 days with no known end date
      // Markets with end dates will resolve naturally via Polymarket
      const MAX_POSITION_AGE_MS = 30 * 24 * 60 * 60 * 1000;
      for (const pos of broker.getPositions()) {
        const hasEndDate = pos.endDate && new Date(pos.endDate).getTime() > 0;
        if (!hasEndDate && Date.now() - pos.timestamp > MAX_POSITION_AGE_MS) {
          const expired = broker.expirePosition(pos.marketId, 0.5);
          if (expired.length > 0) {
            console.log(`  [Expire] "${pos.marketQuestion}" held 7+ days → closed at 50% recovery, PnL: $${expired[0].pnl.toFixed(2)}`);

            broadcast('trade_executed', {
              action: 'EXPIRE',
              direction: pos.direction,
              market: pos.marketQuestion,
              amount: pos.amount,
              pnl: expired[0].pnl,
              won: false,
              timestamp: Date.now(),
            });

            broadcast('position_update', { positions: broker.getPositions() });
            broadcastStats(broker);
          }
        }
      }
    } catch (err) {
      console.error(`  [Resolve] Error:`, err.message);
    }
    await sleep(CONFIG.resolutionCheckIntervalMs);
  }
}

async function marketScanLoop(broker) {
  while (true) {
    const markets = await scanMarkets();
    // Sort: categorized markets first, then by volume
    const sorted = [...markets].sort((a, b) => {
      const aCat = a.category !== 'other' ? 1 : 0;
      const bCat = b.category !== 'other' ? 1 : 0;
      if (aCat !== bCat) return bCat - aCat;
      return b.volume - a.volume;
    });
    broadcast('market_update', {
      markets: sorted.slice(0, 12).map(m => ({
        id: m.id,
        question: m.question,
        category: m.category,
        yesPrice: parseFloat(m.outcomePrices[0]) || 0.5,
        volume: m.volume,
        endDate: m.endDate,
      })),
    });
    broadcastStats(broker);
    await sleep(CONFIG.marketScanIntervalMs);
  }
}

export async function start() {
  console.log('\n  =============================================');
  console.log('    NewsEdge - Sentiment Arbitrage Engine');
  console.log('  =============================================\n');

  // Start dashboard
  const dashboard = await startDashboard();
  wsBroadcast = dashboard.broadcast;

  // Init broker
  const broker = new Broker(CONFIG.startingBalance);
  const state = broker.getState();
  console.log(`  Balance: $${state.balance.toFixed(2)} | Positions: ${state.positions.length} | Trades: ${state.stats.totalTrades}\n`);

  // Initial market scan
  console.log('  [1/3] Scanning Polymarket for active markets...');
  await scanMarkets();
  const markets = getWatchedMarkets();
  console.log(`  [2/3] Watching ${markets.length} markets\n`);

  // Broadcast initial state
  broadcastStats(broker);

  // Start background loops
  marketScanLoop(broker);
  resolutionLoop(broker);

  // Start news fetcher
  console.log('  [3/3] Starting news fetcher...\n');
  console.log('  ─────────────────────────────────────────────');
  console.log('  Engine running. Waiting for news signals...');
  console.log('  ─────────────────────────────────────────────\n');

  const sentimentStats = getSentimentStats();
  console.log(`  Groq API: ${sentimentStats.remaining} requests remaining today\n`);

  startNewsFetcher((articles) => handleNewArticles(articles, broker));

  return broker;
}

// Direct execution
const entryFile = process.argv[1] || '';
if (import.meta.url === `file:///${entryFile.replace(/\\/g, '/')}`) {
  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n  Shutting down gracefully...');
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    console.log('\n  Shutting down gracefully...');
    process.exit(0);
  });

  start().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}
