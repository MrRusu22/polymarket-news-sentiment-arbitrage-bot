# NewsEdge

**Automated news sentiment arbitrage engine for prediction markets.**

NewsEdge monitors breaking news in real-time, matches headlines to active Polymarket event markets using IDF-weighted keyword indexing, analyzes directional sentiment via LLM, and executes simulated trades with built-in risk management.

## How It Works

```
RSS Feeds (7 sources)          Polymarket Gamma API
        │                              │
        ▼                              ▼
   News Fetcher ──────────► Market Scanner
        │                    (IDF keyword index)
        │                              │
        ▼                              ▼
   Headline ◄─── Match ──► Active Markets
        │
        ▼
   Groq LLM (Llama 3.3 70B)
   Sentiment Analysis
        │
        ▼
   Signal: YES/NO + Confidence
        │
        ▼
   Trader (risk checks)
        │
        ▼
   Broker (position tracking)
        │
        ▼
   WebSocket Dashboard (live)
```

**Core insight:** Binary event markets (politics, sports, policy) react to news with clear directional impact. NewsEdge identifies these opportunities before market odds adjust.

## Features

- **Multi-source news aggregation** — Polls 7 RSS feeds (NYT, AP, CNN, Al Jazeera, NBC) every 60 seconds plus optional Currents API
- **IDF-weighted market matching** — Rare keywords score higher than generic ones, preventing false matches across 300+ markets
- **LLM sentiment analysis** — Groq API with Llama 3.3 70B at 0.1 temperature for deterministic binary sentiment calls
- **Confidence-based position sizing** — 5% at 65%+ confidence, 10% at 85%+, 15% at 95%+
- **Risk management** — Max 4 concurrent positions, $75 daily loss limit, minimum 1 hour to market close
- **Automatic resolution** — Monitors market outcomes and settles positions with full P&L tracking
- **Real-time dashboard** — Glassmorphism WebSocket UI with live stats, news feed, positions, equity curve, and trade log
- **Headline deduplication** — Rolling set of 500 normalized titles prevents duplicate analysis
- **Market categorization** — Auto-categorizes markets into politics, crypto, finance, sports, tech, world, science

## Quick Start

```bash
# Clone and install
git clone https://github.com/MrRusu22/newsedge.git
cd newsedge
npm install

# Configure
cp .env.example .env
# Edit .env with your API keys

# Run
npm start
```

The dashboard will be available at `http://localhost:3847`.

## Usage

```bash
# Start the full engine (news fetcher + market scanner + trader + dashboard)
npm start

# Start dashboard only (standalone mode)
npm run dashboard
```

## Project Structure

```
newsEdge/
├── orchestrator.js           # Main entry — coordinates all modules
├── engine/
│   ├── news-fetcher.js       # RSS + Currents API polling & dedup
│   ├── market-scanner.js     # Polymarket API, keyword index, matching
│   ├── sentiment.js          # Groq LLM sentiment analysis
│   └── trader.js             # Signal evaluation & position sizing
├── shared/
│   ├── config.js             # Configuration from environment
│   ├── broker.js             # Portfolio state, positions, settlement
│   └── utils.js              # JSON I/O, text normalization, helpers
├── dashboard/
│   ├── server.js             # Express + WebSocket server
│   └── public/
│       └── index.html        # Single-page dashboard UI
├── state/                    # Runtime state (gitignored)
│   └── broker.json           # Portfolio persistence
├── .env.example              # Environment template
└── package.json
```

## Configuration

| Variable | Default | Description |
|---|---|---|
| `GROQ_API_KEY` | — | Groq API key for LLM sentiment analysis |
| `CURRENTS_API_KEY` | — | Optional Currents API key for additional news |
| `STARTING_BALANCE` | `500` | Initial simulated portfolio balance ($) |
| `DASHBOARD_PORT` | `3847` | Port for the web dashboard |

### Internal Parameters

| Parameter | Value | Description |
|---|---|---|
| `minConfidence` | 65% | Minimum sentiment confidence to trade |
| `maxDailyLoss` | $75 | Stop trading if daily losses exceed this |
| `maxConcurrentPositions` | 4 | Maximum open trades at once |
| `maxPositionPct` | 15% | Largest single bet as % of balance |
| `groqMaxDailyRequests` | 900 | Daily LLM request budget |
| `groqMinIntervalMs` | 2000 | Minimum ms between LLM requests |
| `newsPollIntervalMs` | 60000 | RSS polling frequency |
| `marketScanIntervalMs` | 300000 | Market refresh interval |
| `minMarketVolume` | $10,000 | Minimum market liquidity to consider |
| `minHoursToClose` | 1 | Don't trade markets closing within 1 hour |

## Tech Stack

- **Node.js** (ES modules)
- **Express 5** — HTTP server + static files
- **WebSocket (ws)** — Real-time dashboard updates
- **Groq API** — Llama 3.3 70B inference
- **Polymarket Gamma API** — Market data (public, no key needed)
- **fast-xml-parser** — RSS/Atom feed parsing
- **Chart.js** — Dashboard visualizations

## Contact

- Discord: [MrRusu22](https://discord.com/users/265179128200691713)
- Telegram: [@MrRusu22](https://t.me/MrRusu22)

Open to freelance work, collaborations, and consulting.
