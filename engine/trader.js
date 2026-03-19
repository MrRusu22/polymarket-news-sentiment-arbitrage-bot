import { CONFIG, TRADING_ENABLED } from '../shared/config.js';

/**
 * Evaluate a trading signal and execute if appropriate.
 * @param {object} signal
 * @param {string} signal.marketId
 * @param {string} signal.marketQuestion
 * @param {string} signal.direction - 'YES' or 'NO'
 * @param {number} signal.confidence - 0-100
 * @param {string} signal.reasoning
 * @param {number} signal.currentPrice - current price of the direction (0-1)
 * @param {string} signal.endDate - market end date
 * @param {object} broker - Broker instance
 * @returns {{ traded: boolean, position?: object, reason?: string }}
 */
export function evaluateSignal(signal, broker) {
  if (!TRADING_ENABLED) {
    return { traded: false, reason: 'Trading is disabled in this build' };
  }
  const { marketId, marketQuestion, direction, confidence, reasoning, currentPrice, endDate } = signal;

  // Check minimum confidence
  if (confidence < CONFIG.minConfidence) {
    return { traded: false, reason: `Confidence ${confidence}% below threshold ${CONFIG.minConfidence}%` };
  }

  // Check daily loss limit
  if (broker.getDailyLoss() >= CONFIG.maxDailyLoss) {
    return { traded: false, reason: `Daily loss limit reached ($${broker.getDailyLoss().toFixed(2)}/$${CONFIG.maxDailyLoss})` };
  }

  // Check max concurrent positions
  const positions = broker.getPositions();
  if (positions.length >= CONFIG.maxConcurrentPositions) {
    return { traded: false, reason: `Max concurrent positions (${CONFIG.maxConcurrentPositions}) reached` };
  }

  // Check if already positioned in this market
  if (broker.getOpenPositionForMarket(marketId)) {
    return { traded: false, reason: 'Already have position in this market' };
  }

  // Check market isn't closing too soon
  if (endDate) {
    const hoursLeft = (new Date(endDate) - Date.now()) / (1000 * 60 * 60);
    if (hoursLeft < CONFIG.minHoursToClose) {
      return { traded: false, reason: `Market closes in ${hoursLeft.toFixed(1)}h (min ${CONFIG.minHoursToClose}h)` };
    }
  }

  // Position sizing based on confidence
  const balance = broker.getBalance();
  let positionPct;
  if (confidence >= 95) positionPct = 0.15;
  else if (confidence >= 85) positionPct = 0.10;
  else positionPct = 0.05;

  const amount = Math.floor(balance * positionPct * 100) / 100; // round down to cents

  if (amount < 1) {
    return { traded: false, reason: `Position too small ($${amount.toFixed(2)})` };
  }

  // Execute the trade
  const result = broker.buy({
    marketId,
    marketQuestion,
    direction,
    amount,
    price: currentPrice,
    confidence,
    reasoning,
    endDate,
  });

  if (result.success) {
    console.log(`  [Trader] BUY ${direction} on "${marketQuestion}" | $${amount.toFixed(2)} @ ${currentPrice.toFixed(2)} | conf: ${confidence}%`);
    return { traded: true, position: result.position };
  } else {
    return { traded: false, reason: result.error };
  }
}
