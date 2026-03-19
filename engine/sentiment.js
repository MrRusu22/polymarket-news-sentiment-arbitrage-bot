import { CONFIG, TRADING_ENABLED } from '../shared/config.js';
import { sleep } from '../shared/utils.js';

let dailyRequestCount = 0;
let dailyResetDate = new Date().toISOString().slice(0, 10);
let lastRequestTime = 0;

function resetDailyCountIfNeeded() {
  const today = new Date().toISOString().slice(0, 10);
  if (dailyResetDate !== today) {
    dailyRequestCount = 0;
    dailyResetDate = today;
  }
}

/**
 * Analyze sentiment of a news headline against a market question.
 * Returns { direction, confidence, reasoning } or null if skipped.
 */
export async function analyzeSentiment(headline, marketQuestion) {
  if (!TRADING_ENABLED) {
    return null;
  }

  resetDailyCountIfNeeded();

  // Check daily budget
  if (dailyRequestCount >= CONFIG.groqMaxDailyRequests) {
    console.log(`  [Sentiment] Daily limit reached (${dailyRequestCount}/${CONFIG.groqMaxDailyRequests})`);
    return null;
  }

  if (!CONFIG.groqApiKey) {
    console.log(`  [Sentiment] No Groq API key configured`);
    return null;
  }

  // Rate limit: min 2s between requests
  const elapsed = Date.now() - lastRequestTime;
  if (elapsed < CONFIG.groqMinIntervalMs) {
    await sleep(CONFIG.groqMinIntervalMs - elapsed);
  }

  try {
    lastRequestTime = Date.now();
    dailyRequestCount++;

    const prompt = `You are a prediction market analyst. Given a news headline and a prediction market question, determine how this news impacts the market.

Market question: "${marketQuestion}"
News headline: "${headline}"

Does this news make YES or NO more likely? Respond ONLY in this exact format:
DIRECTION: YES or NO
CONFIDENCE: number from 0 to 100
REASONING: one sentence explanation

If the news is unrelated to the market question, respond with:
DIRECTION: NONE
CONFIDENCE: 0
REASONING: News is not related to this market`;

    const res = await fetch(`${CONFIG.groqBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${CONFIG.groqApiKey}`,
      },
      body: JSON.stringify({
        model: CONFIG.groqModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        max_tokens: 150,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error(`  [Sentiment] Groq API ${res.status}: ${body.slice(0, 200)}`);
      return null;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';

    return parseResponse(content);
  } catch (err) {
    console.error(`  [Sentiment] Error:`, err.message);
    return null;
  }
}

function parseResponse(content) {
  try {
    const dirMatch = content.match(/DIRECTION:\s*(YES|NO|NONE)/i);
    const confMatch = content.match(/CONFIDENCE:\s*(\d+)/i);
    const reasonMatch = content.match(/REASONING:\s*(.+)/i);

    if (!dirMatch || !confMatch) return null;

    const direction = dirMatch[1].toUpperCase();
    const confidence = parseInt(confMatch[1], 10);
    const reasoning = reasonMatch ? reasonMatch[1].trim() : '';

    if (direction === 'NONE' || confidence === 0) return null;
    if (confidence < 0 || confidence > 100) return null;

    return { direction, confidence, reasoning };
  } catch {
    return null;
  }
}

export function getSentimentStats() {
  resetDailyCountIfNeeded();
  return {
    dailyRequestCount,
    dailyLimit: CONFIG.groqMaxDailyRequests,
    remaining: CONFIG.groqMaxDailyRequests - dailyRequestCount,
  };
}
