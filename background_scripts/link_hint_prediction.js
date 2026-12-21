const historyKey = "linkHintPrediction";
const sessionKey = "linkHintPredictionContext";
const recentContextMs = 10 * 60 * 1000;
const recentObservationMs = 30 * 24 * 60 * 60 * 1000;
const maxContexts = 100;
const maxObservations = 12;
const minimumObservations = 4;
const minimumShare = 0.8;
let pendingWrite = Promise.resolve();

function contextFor(page, previous, now) {
  return JSON.stringify([
    page,
    previous && now - previous.at <= recentContextMs ? [previous.page, previous.target] : null,
  ]);
}

export async function suggestion(tabId, page) {
  await pendingWrite;
  const [session, history] = await Promise.all([
    chrome.storage.session.get(sessionKey),
    chrome.storage.local.get(historyKey),
  ]);
  const now = Date.now();
  const context = contextFor(page, session[sessionKey]?.[tabId], now);
  const observations = (history[historyKey]?.[context]?.observations || [])
    .filter(({ at }) => now - at <= recentObservationMs);
  const counts = new Map();
  for (const { target } of observations) {
    counts.set(target, (counts.get(target) || 0) + 1);
  }
  const confident = Array.from(counts).find(([, count]) =>
    count >= minimumObservations && count / observations.length >= minimumShare
  );
  return { context, target: confident?.[0] };
}

export function record(tabId, page, target, context, acceptedSuggestion = false) {
  pendingWrite = pendingWrite.then(async () => {
    const now = Date.now();
    const contexts = (await chrome.storage.session.get(sessionKey))[sessionKey] || {};
    // Mouse clicks may happen before hint mode opens. Resolve their context in click order.
    const observationContext = context ?? contextFor(page, contexts[tabId], now);
    if (target) {
      contexts[tabId] = { page, target, at: now };
    } else {
      delete contexts[tabId];
    }
    await chrome.storage.session.set({
      [sessionKey]: Object.fromEntries(
        Object.entries(contexts).filter(([, entry]) => now - entry.at <= recentContextMs)
          .sort(([, a], [, b]) => b.at - a.at).slice(0, maxContexts),
      ),
    });

    // Acceptance updates the previous action, but only explicit selections train the predictor.
    if (acceptedSuggestion) {
      return;
    }
    const history = (await chrome.storage.local.get(historyKey))[historyKey] || {};
    const observations = (history[observationContext]?.observations || [])
      .filter(({ at }) => now - at <= recentObservationMs);
    // An unidentifiable selection still counts against the predicted target's share.
    observations.push({ target: target || null, at: now });
    history[observationContext] = {
      observations: observations.slice(-maxObservations),
      lastUsed: now,
    };
    await chrome.storage.local.set({
      [historyKey]: Object.fromEntries(
        Object.entries(history).filter(([, entry]) => now - entry.lastUsed <= recentObservationMs)
          .sort(([, a], [, b]) => b.lastUsed - a.lastUsed).slice(0, maxContexts),
      ),
    });
  }).catch((error) => Utils.debugLog("Could not save link hint prediction:", error));
  return pendingWrite;
}
