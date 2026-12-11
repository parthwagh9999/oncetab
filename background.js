// OnceTab — MV3 Service Worker
const TRACKERS = /^(utm_|fbclid|gclid|yclid|mc_cid|mc_eid|igshid|si|ref|ref_src)$/i;
const OAUTH_OR_COMPOSE = /(\/oauth|\/auth\/|accounts\.google\.com|view=cm|popup=1)/i;

const DEFAULT_CFG = {
  autoGuard: true,
  scope: "all",
  matchMode: "ignore_hash",
  keepPolicy: "older",
  stripTrackers: true,
  pauseUntil: 0,
  singletonDomains: [],
  whitelistDomains: ["localhost"],
  totalCleaned: 0,
  theme: "auto"
};

function normalizeUrl(raw, mode, stripTrackers, singletons = []) {
  try {
    const u = new URL(raw);
    if (!/^https?:$/i.test(u.protocol)) return "";
    if (OAUTH_OR_COMPOSE.test(raw)) {
      return `${u.origin}${u.pathname}${u.search}`;
    }
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (singletons.some((s) => host === s.toLowerCase() || host.endsWith("." + s.toLowerCase()))) {
      return `domain://${host}`;
    }
    if (mode === "domain") return `domain://${host}`;
    if (stripTrackers) {
      for (const k of [...u.searchParams.keys()]) {
        if (TRACKERS.test(k)) u.searchParams.delete(k);
      }
    }
    if (mode === "ignore_query") {
      u.search = "";
      u.hash = "";
    } else if (mode === "ignore_hash") {
      u.hash = "";
    }
    return `${u.origin}${u.pathname.replace(/\/$/, "")}${u.search}${u.hash}`;
  } catch {
    return "";
  }
}

function isWhitelisted(url, list = []) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    return list.some((d) => {
      const clean = String(d || "").trim().toLowerCase();
      return clean && (h === clean || h.endsWith("." + clean));
    });
  } catch {
    return true;
  }
}

async function getCfg() {
  const { cfg } = await chrome.storage.local.get("cfg");
  return { ...DEFAULT_CFG, ...(cfg || {}) };
}

async function isPopupWindow(windowId) {
  try {
    const win = await chrome.windows.get(windowId);
    return win?.type !== "normal";
  } catch {
    return false;
  }
}

let badgeQueue = Promise.resolve();
function updateBadge() {
  badgeQueue = badgeQueue.then(async () => {
    try {
      const cfg = await getCfg();
      let tabs;
      if (cfg.scope === "window") {
        const win = await chrome.windows.getLastFocused().catch(() => null);
        tabs = win ? await chrome.tabs.query({ windowId: win.id }) : await chrome.tabs.query({});
      } else {
        tabs = await chrome.tabs.query({});
      }

      const seen = new Set();
      let dupes = 0;
      for (const t of tabs) {
        if (!t.url || isWhitelisted(t.url, cfg.whitelistDomains)) continue;
        const key = normalizeUrl(t.url, cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains);
        if (!key) continue;
        if (seen.has(key)) dupes++;
        else seen.add(key);
      }
      await chrome.action.setBadgeText({ text: dupes > 0 ? String(dupes) : "" });
      await chrome.action.setBadgeBackgroundColor({ color: "#0284C7" });
    } catch {}
  });
  return badgeQueue;
}

async function injectUndoToast(tabId, dupUrl, isDiscarded = false) {
  if (isDiscarded) {
    chrome.action.setBadgeBackgroundColor({ color: "#0EA5E9" });
    chrome.action.setBadgeText({ text: "JUMP" });
    setTimeout(() => updateBadge(), 1800);
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      args: [dupUrl],
      func: (url) => {
        const id = "oncetab-undo-host";
        document.getElementById(id)?.remove();
        const host = document.createElement("div");
        host.id = id;
        const sh = host.attachShadow({ mode: "open" });
        const style = document.createElement("style");
        style.textContent =
          ".bar{position:fixed;bottom:20px;right:20px;z-index:2147483647;background:#0F172A;color:#F8FAFC;" +
          "font:600 12.5px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;padding:10px 14px;border-radius:9999px;" +
          "box-shadow:0 12px 32px rgba(0,0,0,0.35);display:flex;align-items:center;gap:10px;}" +
          "button{background:#38BDF8;color:#0F172A;border:none;border-radius:9999px;padding:4px 10px;font-weight:700;cursor:pointer;font-size:11.5px;}";
        const bar = document.createElement("div");
        bar.className = "bar";
        const txt = document.createElement("span");
        txt.textContent = "OnceTab jumped to existing tab";
        const btn = document.createElement("button");
        btn.textContent = "Open copy anyway";
        btn.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "BYPASS_OPEN", url }).catch(() => {});
          host.remove();
        });
        bar.append(txt, btn);
        sh.append(style, bar);
        document.documentElement.appendChild(host);
        setTimeout(() => host.remove(), 4200);
      }
    });
  } catch {
    chrome.action.setBadgeBackgroundColor({ color: "#0EA5E9" });
    chrome.action.setBadgeText({ text: "JUMP" });
    setTimeout(() => updateBadge(), 1800);
  }
}

async function consumeBypass(rawUrl, tabId, cfg) {
  const { bypasses = {} } = await chrome.storage.session.get("bypasses");
  const now = Date.now();
  const next = {};
  let matched = false;
  const norm = normalizeUrl(rawUrl, cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains);

  for (const [k, entry] of Object.entries(bypasses)) {
    if (!entry || entry.until <= now) continue;
    if (k === `tab:${tabId}` || (norm && k === `url:${norm}`) || k === `raw:${rawUrl}`) {
      matched = true;
    } else {
      next[k] = entry;
    }
  }
  await chrome.storage.session.set({ bypasses: next });
  return matched;
}

chrome.runtime.onInstalled.addListener(async () => {
  const cfg = await getCfg();
  await chrome.storage.local.set({ cfg });
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.cfg) updateBadge();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  const cfg = await getCfg();
  updateBadge();
  if (!cfg.autoGuard || Date.now() < (cfg.pauseUntil || 0)) return;
  if (isWhitelisted(changeInfo.url, cfg.whitelistDomains)) return;
  if (await isPopupWindow(tab.windowId)) return;

  if (await consumeBypass(changeInfo.url, tabId, cfg)) return;

  const key = normalizeUrl(changeInfo.url, cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains);
  if (!key) return;

  const query = cfg.scope === "window" ? { windowId: tab.windowId } : {};
  const all = await chrome.tabs.query(query);
  const existing = all.find(
    (t) => t.id !== tabId && normalizeUrl(t.url || "", cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains) === key
  );
  if (!existing) return;

  let keepExisting = true;
  if (existing.pinned && !tab.pinned) {
    keepExisting = true;
  } else if (tab.pinned && !existing.pinned) {
    keepExisting = false;
  } else if (cfg.keepPolicy === "newer") {
    keepExisting = false;
  } else if (cfg.keepPolicy === "active") {
    keepExisting = tab.active ? false : true;
  } else {
    keepExisting = true;
  }

  if (keepExisting) {
    const wasDiscarded = Boolean(existing.discarded);
    await chrome.tabs.remove(tabId).catch(() => {});
    await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
    await chrome.tabs.update(existing.id, { active: true }).catch(() => {});
    await injectUndoToast(existing.id, changeInfo.url, wasDiscarded);
  } else {
    await chrome.tabs.remove(existing.id).catch(() => {});
  }
  cfg.totalCleaned = (cfg.totalCleaned || 0) + 1;
  await chrome.storage.local.set({ cfg });
  updateBadge();
});

chrome.tabs.onRemoved.addListener(() => updateBadge());
chrome.windows.onFocusChanged.addListener(() => updateBadge());

function pickTabToKeep(group, keepPolicy) {
  const pinned = group.filter((t) => t.pinned);
  const pool = pinned.length ? pinned : group;
  if (keepPolicy === "active") {
    const active = pool.find((t) => t.active);
    if (active) return active;
  }
  if (keepPolicy === "newer") {
    return pool.reduce((best, t) => (t.id > best.id ? t : best), pool[0]);
  }
  return pool.reduce((best, t) => (t.id < best.id ? t : best), pool[0]);
}

async function sweepAll(explicitWindowId = null) {
  const cfg = await getCfg();
  let query = {};
  if (cfg.scope === "window") {
    if (explicitWindowId) {
      query = { windowId: explicitWindowId };
    } else {
      const win = await chrome.windows.getLastFocused().catch(() => null);
      if (win) query = { windowId: win.id };
    }
  }

  const tabs = await chrome.tabs.query(query);
  const buckets = new Map();
  for (const t of tabs) {
    if (!t.url || isWhitelisted(t.url, cfg.whitelistDomains)) continue;
    const key = normalizeUrl(t.url, cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains);
    if (!key) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }

  let removed = 0;
  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    const keeper = pickTabToKeep(group, cfg.keepPolicy);
    for (const t of group) {
      if (t.id === keeper.id) continue;
      try {
        await chrome.tabs.remove(t.id);
        removed++;
      } catch {}
    }
  }

  if (removed) {
    cfg.totalCleaned = (cfg.totalCleaned || 0) + removed;
    await chrome.storage.local.set({ cfg });
  }
  await updateBadge();
  return removed;
}

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  (async () => {
    if (msg.type === "SWEEP_ALL") {
      sendResponse({ removed: await sweepAll(msg.windowId || null) });
    } else if (msg.type === "BYPASS_OPEN" && msg.url) {
      const cfg = await getCfg();
      const { bypasses = {} } = await chrome.storage.session.get("bypasses");
      const until = Date.now() + 15000;
      const norm = normalizeUrl(msg.url, cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains);
      if (norm) bypasses[`url:${norm}`] = { until };
      bypasses[`raw:${msg.url}`] = { until };
      const created = await chrome.tabs.create({ url: msg.url }).catch(() => null);
      if (created?.id) bypasses[`tab:${created.id}`] = { until };
      await chrome.storage.session.set({ bypasses });
      sendResponse({ ok: Boolean(created) });
    }
  })();
  return true;
});

chrome.commands.onCommand.addListener((cmd) => {
  if (cmd === "sweep-duplicates") sweepAll();
});
