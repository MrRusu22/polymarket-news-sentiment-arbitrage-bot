import { XMLParser } from 'fast-xml-parser';
import { CONFIG } from '../shared/config.js';
import { normalizeText } from '../shared/utils.js';

const parser = new XMLParser({ ignoreAttributes: false });
const seenHeadlines = new Set(); // rolling dedup (normalized titles)
const MAX_SEEN = 500;

function addSeen(title) {
  const key = normalizeText(title);
  if (seenHeadlines.has(key)) return false;
  seenHeadlines.add(key);
  // Trim to max size
  if (seenHeadlines.size > MAX_SEEN) {
    const first = seenHeadlines.values().next().value;
    seenHeadlines.delete(first);
  }
  return true;
}

function extractSource(url) {
  try {
    const host = new URL(url).hostname;
    if (host.includes('bbc')) return 'BBC';
    if (host.includes('reuters')) return 'Reuters';
    if (host.includes('cnn')) return 'CNN';
    if (host.includes('ap') || host.includes('rss.app')) return 'AP News';
    return host.split('.').slice(-2, -1)[0]?.toUpperCase() || 'RSS';
  } catch {
    return 'RSS';
  }
}

async function fetchRSSFeed(feedUrl) {
  const articles = [];
  try {
    const res = await fetch(feedUrl, {
      headers: { 'User-Agent': 'NewsEdge/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return articles;

    const xml = await res.text();
    const parsed = parser.parse(xml);

    // Handle both RSS 2.0 and Atom formats
    const items = parsed?.rss?.channel?.item
      || parsed?.feed?.entry
      || [];

    const itemList = Array.isArray(items) ? items : [items];
    const source = extractSource(feedUrl);

    for (const item of itemList) {
      const title = item.title || '';
      const description = item.description || item.summary || '';
      const link = item.link?.['@_href'] || item.link || '';
      const pubDate = item.pubDate || item.published || item.updated || '';

      if (!title || typeof title !== 'string') continue;

      // Only include articles from last 24 hours
      if (pubDate) {
        const articleAge = Date.now() - new Date(pubDate).getTime();
        if (articleAge > 24 * 60 * 60 * 1000) continue;
      }

      if (addSeen(title)) {
        articles.push({
          title: title.trim(),
          description: typeof description === 'string' ? description.replace(/<[^>]*>/g, '').trim().slice(0, 300) : '',
          source,
          link: typeof link === 'string' ? link : '',
          pubDate: pubDate ? new Date(pubDate).getTime() : Date.now(),
          fetchedAt: Date.now(),
          origin: 'rss',
        });
      }
    }
  } catch (err) {
    console.error(`  [News] RSS error for ${feedUrl}:`, err.message);
  }
  return articles;
}

async function fetchCurrentsAPI() {
  if (!CONFIG.currentsApiKey) return [];

  const articles = [];
  try {
    const url = `${CONFIG.currentsBaseUrl}/latest-news?apiKey=${CONFIG.currentsApiKey}&language=en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return articles;

    const data = await res.json();
    const items = data.news || [];

    for (const item of items) {
      const title = item.title || '';
      if (!title) continue;

      if (addSeen(title)) {
        articles.push({
          title: title.trim(),
          description: (item.description || '').slice(0, 300),
          source: item.author || 'Currents',
          link: item.url || '',
          pubDate: item.published ? new Date(item.published).getTime() : Date.now(),
          fetchedAt: Date.now(),
          origin: 'currents',
        });
      }
    }
  } catch (err) {
    console.error(`  [News] Currents API error:`, err.message);
  }
  return articles;
}

/**
 * Start the news fetcher. Calls onArticles(articles[]) with new batches.
 * Returns a stop function.
 */
export function startNewsFetcher(onArticles) {
  let running = true;

  // RSS polling
  const rssPoll = async () => {
    while (running) {
      const allArticles = [];
      const results = await Promise.allSettled(
        CONFIG.rssFeeds.map(url => fetchRSSFeed(url))
      );
      for (const result of results) {
        if (result.status === 'fulfilled') allArticles.push(...result.value);
      }

      if (allArticles.length > 0) {
        // Sort newest first
        allArticles.sort((a, b) => b.pubDate - a.pubDate);
        console.log(`  [News] Fetched ${allArticles.length} new articles from RSS`);
        onArticles(allArticles);
      }

      await new Promise(r => setTimeout(r, CONFIG.newsPollIntervalMs));
    }
  };

  // Currents API polling (less frequent)
  const currentsPoll = async () => {
    while (running) {
      const articles = await fetchCurrentsAPI();
      if (articles.length > 0) {
        console.log(`  [News] Fetched ${articles.length} new articles from Currents`);
        onArticles(articles);
      }
      await new Promise(r => setTimeout(r, CONFIG.currentsPollIntervalMs));
    }
  };

  rssPoll();
  if (CONFIG.currentsApiKey) currentsPoll();

  return () => { running = false; };
}
