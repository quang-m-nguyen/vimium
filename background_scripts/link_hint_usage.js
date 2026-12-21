const storageKey = "linkHintUsage";
const maxPages = 100;
const maxTargets = 30;
const day = 24 * 60 * 60 * 1000;
let pendingWrite = Promise.resolve();

export function pageKey(tab) {
  if (!tab.incognito && /^https?:\/\//i.test(tab.url)) {
    const url = new URL(tab.url);
    return url.origin + url.pathname;
  }
  return null;
}

function scoreAt(entry, now) {
  return entry.score * 0.5 ** ((now - entry.lastUsed) / (14 * day));
}

export async function rankedTargets(page) {
  await pendingWrite;
  const stored = (await chrome.storage.local.get(storageKey))[storageKey] || {};
  const now = Date.now();
  return Object.entries(stored[page]?.targets || {})
    .filter(([, entry]) => entry.count >= 2 && now - entry.lastUsed < 90 * day)
    .sort(([, a], [, b]) => scoreAt(b, now) - scoreAt(a, now) || b.lastUsed - a.lastUsed)
    .map(([target]) => target);
}

export function record(page, target) {
  pendingWrite = pendingWrite.then(async () => {
    const stored = (await chrome.storage.local.get(storageKey))[storageKey] || {};
    const now = Date.now();
    const targets = stored[page]?.targets || {};
    const previous = targets[target];
    targets[target] = {
      count: (previous?.count || 0) + 1,
      score: (previous ? scoreAt(previous, now) : 0) + 1,
      lastUsed: now,
    };
    stored[page] = {
      lastUsed: now,
      targets: Object.fromEntries(
        Object.entries(targets).sort(([, a], [, b]) => b.lastUsed - a.lastUsed).slice(
          0,
          maxTargets,
        ),
      ),
    };
    await chrome.storage.local.set({
      [storageKey]: Object.fromEntries(
        Object.entries(stored).sort(([, a], [, b]) => b.lastUsed - a.lastUsed).slice(0, maxPages),
      ),
    });
  }).catch((error) => Utils.debugLog("Could not save link hint usage:", error));
  return pendingWrite;
}
