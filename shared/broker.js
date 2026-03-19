import path from 'node:path';
import { fileURLToPath } from 'url';
import { loadJsonFile, saveJsonFile, generateId } from './utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.resolve(__dirname, '..', 'state', 'broker.json');

function defaultState(startingBalance) {
  return {
    balance: startingBalance,
    startingBalance,
    positions: [],
    tradeHistory: [],
    stats: {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      totalPnl: 0,
    },
    dailyLoss: 0,
    dailyLossDate: new Date().toISOString().slice(0, 10),
    plHistory: [],
  };
}

export class Broker {
  constructor(startingBalance = 500) {
    this.state = loadJsonFile(STATE_FILE) || defaultState(startingBalance);
    this._resetDailyLossIfNewDay();
  }

  _save() {
    saveJsonFile(STATE_FILE, this.state);
  }

  _resetDailyLossIfNewDay() {
    const today = new Date().toISOString().slice(0, 10);
    if (this.state.dailyLossDate !== today) {
      this.state.dailyLoss = 0;
      this.state.dailyLossDate = today;
      this._save();
    }
  }

  getState() {
    return { ...this.state };
  }

  getBalance() {
    return this.state.balance;
  }

  getPositions() {
    return [...this.state.positions];
  }

  getTradeHistory() {
    return [...this.state.tradeHistory];
  }

  getStats() {
    return { ...this.state.stats };
  }

  getNetPnl() {
    return this.state.stats.totalPnl;
  }

  getOpenPositionForMarket(marketId) {
    return this.state.positions.find((p) => p.marketId === marketId) || null;
  }

  /**
   * Buy shares in a YES/NO binary market.
   * @param {object} opts
   * @param {string} opts.marketId
   * @param {string} opts.marketQuestion - human-readable market name
   * @param {string} opts.direction - 'YES' or 'NO'
   * @param {number} opts.amount - dollar amount to spend
   * @param {number} opts.price - current price (0-1) of the direction
   * @param {number} opts.confidence - sentiment confidence (0-100)
   * @param {string} opts.reasoning - why we're trading
   * @returns {{ success: boolean, position?: object, error?: string }}
   */
  buy({ marketId, marketQuestion, direction, amount, price, confidence, reasoning, endDate }) {
    if (amount > this.state.balance) {
      return { success: false, error: `Insufficient balance: need $${amount.toFixed(2)}, have $${this.state.balance.toFixed(2)}` };
    }

    if (price <= 0 || price >= 1) {
      return { success: false, error: `Invalid price: ${price}` };
    }

    if (amount <= 0) {
      return { success: false, error: `Invalid amount: ${amount}` };
    }

    if (this.getOpenPositionForMarket(marketId)) {
      return { success: false, error: 'Already have position in this market' };
    }

    const shares = amount / price;
    const position = {
      id: generateId(),
      marketId,
      marketQuestion,
      direction,
      shares,
      entryPrice: price,
      amount,
      confidence,
      reasoning,
      endDate: endDate || null,
      timestamp: Date.now(),
    };

    this.state.balance -= amount;
    this.state.positions.push(position);
    this.state.stats.totalTrades++;

    this.state.plHistory.push({
      timestamp: Date.now(),
      balance: this.state.balance,
      pnl: this.state.stats.totalPnl,
    });

    this._save();
    return { success: true, position };
  }

  /**
   * Resolve a market. Winner gets $1/share, loser gets $0.
   * @param {string} marketId
   * @param {string} outcome - 'YES' or 'NO'
   */
  resolveMarket(marketId, outcome) {
    const resolved = [];
    const remaining = [];

    for (const pos of this.state.positions) {
      if (pos.marketId === marketId) {
        const won = pos.direction === outcome;
        const payout = won ? pos.shares : 0;
        const pnl = payout - pos.amount;

        this.state.balance += payout;
        if (won) this.state.stats.wins++;
        else this.state.stats.losses++;
        this.state.stats.totalPnl += pnl;

        if (pnl < 0) {
          this._resetDailyLossIfNewDay();
          this.state.dailyLoss += Math.abs(pnl);
        }

        const trade = {
          ...pos,
          outcome,
          won,
          payout,
          pnl,
          resolvedAt: Date.now(),
        };
        this.state.tradeHistory.push(trade);
        resolved.push(trade);
      } else {
        remaining.push(pos);
      }
    }

    this.state.positions = remaining;

    if (resolved.length > 0) {
      this.state.plHistory.push({
        timestamp: Date.now(),
        balance: this.state.balance,
        pnl: this.state.stats.totalPnl,
      });
    }

    this._save();
    return resolved;
  }

  /**
   * Expire a position that's been open too long.
   * Returns the invested amount at a penalty (simulates selling at a loss).
   * @param {string} marketId
   * @param {number} recoveryPct - how much of the investment to recover (0-1)
   */
  expirePosition(marketId, recoveryPct = 0.5) {
    const expired = [];
    const remaining = [];

    for (const pos of this.state.positions) {
      if (pos.marketId === marketId) {
        const recovered = pos.amount * recoveryPct;
        const pnl = recovered - pos.amount;

        this.state.balance += recovered;
        this.state.stats.losses++;
        this.state.stats.totalPnl += pnl;

        this._resetDailyLossIfNewDay();
        this.state.dailyLoss += Math.abs(pnl);

        const trade = {
          ...pos,
          outcome: 'EXPIRED',
          won: false,
          payout: recovered,
          pnl,
          resolvedAt: Date.now(),
        };
        this.state.tradeHistory.push(trade);
        expired.push(trade);
      } else {
        remaining.push(pos);
      }
    }

    this.state.positions = remaining;

    if (expired.length > 0) {
      this.state.plHistory.push({
        timestamp: Date.now(),
        balance: this.state.balance,
        pnl: this.state.stats.totalPnl,
      });
    }

    this._save();
    return expired;
  }

  getDailyLoss() {
    this._resetDailyLossIfNewDay();
    return this.state.dailyLoss;
  }

  reset(startingBalance = 500) {
    this.state = defaultState(startingBalance);
    this._save();
  }
}
