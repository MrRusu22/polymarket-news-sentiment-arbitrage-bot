import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function generateId() {
  return crypto.randomBytes(6).toString('hex');
}

export function loadJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function saveJsonFile(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

export function formatNumber(x, digits = 2) {
  if (x == null || Number.isNaN(x)) return '-';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(x);
}

export function formatPct(x, digits = 1) {
  if (x == null || Number.isNaN(x)) return '-';
  return `${(x * 100).toFixed(digits)}%`;
}

export function timeAgo(timestamp) {
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

export function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/[''\u2019]s\b/g, '')   // strip possessives: Trump's → Trump
    .replace(/[''\u2019]\b/g, '')     // strip trailing apostrophes
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
