// OnceTab Popup Controller
const $ = (id) => document.getElementById(id);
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

let toastTimer = null;
function toast(m) {
  const t = $("toast");
  t.textContent = m;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1900);
}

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

function parseDomainInput(raw = "") {
  return raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
}

async function getCfg() {
  const { cfg } = await chrome.storage.local.get("cfg");
  return { ...DEFAULT_CFG, ...(cfg || {}) };
}

async function saveCfg(patch) {
  const next = { ...(await getCfg()), ...patch };
  await chrome.storage.local.set({ cfg: next });
  render();
}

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

async function render() {
  const cfg = await getCfg();
  document.documentElement.dataset.theme = cfg.theme;
  $("autoToggle").checked = cfg.autoGuard;
  $("stripToggle").checked = cfg.stripTrackers;
  $("totalCleaned").textContent = `${cfg.totalCleaned || 0} prevented lifetime`;

  document.querySelectorAll("#modeGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === cfg.matchMode));
  document.querySelectorAll("#scopeGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.scope === cfg.scope));
  document.querySelectorAll("#keepGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.keep === cfg.keepPolicy));

  const paused = Date.now() < (cfg.pauseUntil || 0);
  $("pauseBtn").textContent = paused ? "Resume Guard" : "Allow 15m";

  const query = cfg.scope === "window" ? { currentWindow: true } : {};
  const tabs = await chrome.tabs.query(query);
  const buckets = new Map();
  for (const t of tabs) {
    if (!t.url || isWhitelisted(t.url, cfg.whitelistDomains)) continue;
    const key = normalizeUrl(t.url, cfg.matchMode, cfg.stripTrackers, cfg.singletonDomains);
    if (!key) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }

  const dupRows = [];
  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    const keeper = pickTabToKeep(group, cfg.keepPolicy);
    for (const t of group) {
      if (t.id !== keeper.id) dupRows.push({ dup: t, keeper });
    }
  }

  $("statusText").textContent = dupRows.length
    ? `${dupRows.length} duplicate tab(s) open`
    : "All clean — zero duplicate tabs!";

  $("dupesCard").classList.toggle("hidden", dupRows.length === 0);
  $("dupesCountBadge").textContent = dupRows.length;
  const dupesList = $("dupesList");
  dupesList.textContent = "";
  for (const { dup } of dupRows) {
    const row = document.createElement("div");
    row.className = "list-item";

    const title = document.createElement("span");
    title.className = "dupe-title truncate";
    title.textContent = dup.title || dup.url;
    title.title = dup.url;

    const actions = document.createElement("div");
    actions.className = "dupe-actions";

    const goBtn = document.createElement("button");
    goBtn.className = "btn btn-xs";
    goBtn.textContent = "Focus";
    goBtn.addEventListener("click", async () => {
      await chrome.windows.update(dup.windowId, { focused: true }).catch(() => {});
      await chrome.tabs.update(dup.id, { active: true }).catch(() => {});
    });

    const closeBtn = document.createElement("button");
    closeBtn.className = "btn btn-ghost btn-xs";
    closeBtn.textContent = "×";
    closeBtn.title = "Close duplicate tab";
    closeBtn.addEventListener("click", async () => {
      await chrome.tabs.remove(dup.id).catch(() => {});
      toast("Closed duplicate tab");
      render();
    });

    actions.append(goBtn, closeBtn);
    row.append(title, actions);
    dupesList.appendChild(row);
  }

  const wl = $("whiteList");
  wl.textContent = "";
  if (!(cfg.whitelistDomains || []).length) {
    const em = document.createElement("span");
    em.className = "empty-inline";
    em.textContent = "No whitelisted domains.";
    wl.appendChild(em);
  } else {
    cfg.whitelistDomains.forEach((dom) => {
      const p = document.createElement("span");
      p.className = "pill muted";
      p.textContent = dom + " ×";
      p.style.cursor = "pointer";
      p.addEventListener("click", () => saveCfg({ whitelistDomains: cfg.whitelistDomains.filter((d) => d !== dom) }));
      wl.appendChild(p);
    });
  }

  const sl = $("singleList");
  sl.textContent = "";
  if (!(cfg.singletonDomains || []).length) {
    const em = document.createElement("span");
    em.className = "empty-inline";
    em.textContent = "None enabled (opt-in: add e.g. notion.so).";
    sl.appendChild(em);
  } else {
    cfg.singletonDomains.forEach((dom) => {
      const p = document.createElement("span");
      p.className = "pill accent";
      p.textContent = dom + " ×";
      p.style.cursor = "pointer";
      p.addEventListener("click", () => saveCfg({ singletonDomains: cfg.singletonDomains.filter((d) => d !== dom) }));
      sl.appendChild(p);
    });
  }
}

async function addWhitelistDomain() {
  const h = parseDomainInput($("whiteInp").value);
  if (!h) return toast("Enter a domain");
  const cfg = await getCfg();
  if (!cfg.whitelistDomains.includes(h)) {
    await saveCfg({ whitelistDomains: [...cfg.whitelistDomains, h] });
    $("whiteInp").value = "";
    toast(`Whitelisted ${h}`);
  } else {
    toast(`${h} already whitelisted`);
  }
}

async function addSingletonDomain() {
  const h = parseDomainInput($("singleInp").value);
  if (!h) return toast("Enter a domain");
  const cfg = await getCfg();
  if (!cfg.singletonDomains.includes(h)) {
    await saveCfg({ singletonDomains: [...cfg.singletonDomains, h] });
    $("singleInp").value = "";
    toast(`Singleton mode: ${h}`);
  } else {
    toast(`${h} already singleton`);
  }
}

$("autoToggle").addEventListener("change", (e) => saveCfg({ autoGuard: e.target.checked }));
$("stripToggle").addEventListener("change", (e) => saveCfg({ stripTrackers: e.target.checked }));
document.querySelectorAll("#modeGroup .seg-btn").forEach((b) => b.addEventListener("click", () => saveCfg({ matchMode: b.dataset.mode })));
document.querySelectorAll("#scopeGroup .seg-btn").forEach((b) => b.addEventListener("click", () => saveCfg({ scope: b.dataset.scope })));
document.querySelectorAll("#keepGroup .seg-btn").forEach((b) => b.addEventListener("click", () => saveCfg({ keepPolicy: b.dataset.keep })));

$("sweepBtn").addEventListener("click", async () => {
  const win = await chrome.windows.getCurrent();
  const res = await chrome.runtime.sendMessage({ type: "SWEEP_ALL", windowId: win.id });
  toast(res?.removed ? `Swept ${res.removed} duplicate(s)!` : "Already spotless!");
  render();
});

$("pauseBtn").addEventListener("click", async () => {
  const cfg = await getCfg();
  const paused = Date.now() < (cfg.pauseUntil || 0);
  await saveCfg({ pauseUntil: paused ? 0 : Date.now() + 15 * 60000 });
  toast(paused ? "Auto-Guard resumed" : "Paused for 15 minutes");
});

$("addWhiteBtn").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const u = new URL(tab.url);
    if (!/^https?:$/i.test(u.protocol)) throw new Error("not web");
    const h = u.hostname.replace(/^www\./, "").toLowerCase();
    const cfg = await getCfg();
    if (!cfg.whitelistDomains.includes(h)) {
      await saveCfg({ whitelistDomains: [...cfg.whitelistDomains, h] });
      toast(`Whitelisted ${h}`);
    } else {
      toast(`${h} already whitelisted`);
    }
  } catch {
    toast("Not a web URL");
  }
});

$("addWhiteDomBtn").addEventListener("click", addWhitelistDomain);
$("whiteInp").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addWhitelistDomain();
  }
});

$("addSingleBtn").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const u = new URL(tab.url);
    if (!/^https?:$/i.test(u.protocol)) throw new Error("not web");
    const h = u.hostname.replace(/^www\./, "").toLowerCase();
    const cfg = await getCfg();
    if (!cfg.singletonDomains.includes(h)) {
      await saveCfg({ singletonDomains: [...cfg.singletonDomains, h] });
      toast(`Singleton mode: ${h}`);
    } else {
      toast(`${h} already singleton`);
    }
  } catch {
    toast("Not a web URL");
  }
});

$("addSingleDomBtn").addEventListener("click", addSingletonDomain);
$("singleInp").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addSingletonDomain();
  }
});

$("resetCountBtn").addEventListener("click", async () => {
  await saveCfg({ totalCleaned: 0 });
  toast("Prevented counter reset");
});

$("clearWhiteBtn").addEventListener("click", async () => {
  await saveCfg({ whitelistDomains: [] });
  toast("Whitelist cleared");
});

$("clearSingleBtn").addEventListener("click", async () => {
  await saveCfg({ singletonDomains: [] });
  toast("Singletons cleared");
});

$("resetCfgBtn").addEventListener("click", async () => {
  const cfg = await getCfg();
  await chrome.storage.local.set({
    cfg: { ...DEFAULT_CFG, totalCleaned: cfg.totalCleaned || 0 }
  });
  toast("Settings restored to defaults");
  render();
});

$("themeBtn").addEventListener("click", async () => {
  const cfg = await getCfg();
  const next = cfg.theme === "dark" ? "light" : cfg.theme === "light" ? "auto" : "dark";
  await saveCfg({ theme: next });
});

render();
