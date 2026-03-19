import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { CONFIG } from '../shared/config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(join(__dirname, 'public')));

// Track connected clients + cache last message per type for replay
const clients = new Set();
const messageCache = new Map(); // type → message string
const newsCache = [];           // recent news items (up to 100)
const tradeCache = [];          // recent trades (up to 20)

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log(`  [WS] Client connected (${clients.size} total)`);

  // Replay cached state to new client
  for (const msg of messageCache.values()) {
    ws.send(msg);
  }
  // Replay cached news items
  for (const msg of newsCache) {
    ws.send(msg);
  }
  // Replay cached trades
  for (const msg of tradeCache) {
    ws.send(msg);
  }

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`  [WS] Client disconnected (${clients.size} total)`);
  });

  ws.on('error', () => clients.delete(ws));
});

/**
 * Broadcast a message to all connected WebSocket clients.
 * Also caches the last message per type for replay on new connections.
 */
export function broadcast(message) {
  // Cache by message type
  try {
    const parsed = JSON.parse(message);
    if (parsed.type === 'news_item') {
      newsCache.push(message);
      if (newsCache.length > 100) newsCache.shift();
    } else if (parsed.type === 'trade_executed') {
      tradeCache.unshift(message);
      if (tradeCache.length > 20) tradeCache.pop();
    } else if (parsed.type) {
      messageCache.set(parsed.type, message);
    }
  } catch { /* ignore parse errors */ }

  for (const client of clients) {
    if (client.readyState === 1) {
      client.send(message);
    }
  }
}

const PORT = CONFIG.dashboardPort;

export function startDashboard() {
  return new Promise((resolve) => {
    server.listen(PORT, () => {
      console.log(`\n  Dashboard → http://localhost:${PORT}\n`);
      resolve({ broadcast, server, wss });
    });
  });
}

// Direct execution (standalone dashboard mode)
const entryFile = process.argv[1] || '';
if (import.meta.url === `file:///${entryFile.replace(/\\/g, '/')}`) {
  startDashboard();
}
