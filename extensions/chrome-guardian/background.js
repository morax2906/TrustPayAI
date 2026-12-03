const DEFAULT_API_BASE = "https://trust-pay-ai-rust.vercel.app";
const MENU_ID = "trustpay-scan-selection";
const TARGET_URL_PATTERNS = [
  "https://*.zalo.me/*",
  "https://*.zalo.vn/*",
  "https://*.facebook.com/messages/*",
  "https://*.messenger.com/*",
  "https://mail.google.com/*",
];

chrome.runtime.onInstalled.addListener((details) => {
  chrome.storage.local.get(["apiBaseUrl", "migratedDefaultApiUrl"], (res) => {
    if (
      details?.reason === "update" &&
      !res.migratedDefaultApiUrl &&
      (!res.apiBaseUrl || res.apiBaseUrl === "http://localhost:3000")
    ) {
      chrome.storage.local.set({ apiBaseUrl: DEFAULT_API_BASE, migratedDefaultApiUrl: true });
    } else if (!res.apiBaseUrl) {
      chrome.storage.local.set({ apiBaseUrl: DEFAULT_API_BASE });
    }
  });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Kiểm tra lừa đảo bằng TrustPay AI",
      contexts: ["selection", "link"],
    });
  });
  // Inject updated scripts into already-open target tabs when the extension is installed or reloaded.
  chrome.tabs.query({ url: TARGET_URL_PATTERNS }, (tabs) => {
    for (const tab of tabs || []) {
      if (!tab.id) continue;
      chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content.css"] }).catch(() => undefined);
      chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: ["heuristic-lite.js", "content.js"] })
        .catch(() => undefined);
    }
  });
});

async function getConfig() {
  const res = await chrome.storage.local.get(["apiBaseUrl", "channelToken", "autoScan", "syncAllMessages"]);
  return {
    apiBaseUrl: (res.apiBaseUrl || DEFAULT_API_BASE).replace(/\/+$/, ""),
    channelToken: (res.channelToken || "").trim(),
    autoScan: typeof res.autoScan === "boolean" ? res.autoScan : true,
    syncAllMessages: typeof res.syncAllMessages === "boolean" ? res.syncAllMessages : true,
  };
}

async function appendAlertLog(entry) {
  const res = await chrome.storage.local.get(["recentAlerts"]);
  const list = Array.isArray(res.recentAlerts) ? res.recentAlerts : [];
  const next = [entry, ...list.filter((item) => item.id !== entry.id)].slice(0, 20);
  await chrome.storage.local.set({ recentAlerts: next });
}

function showNotification(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    priority: 2,
  });
}

function formatHttpError(status, body) {
  if (status === 401 || body?.error === "invalid_token") {
    return "Token không hợp lệ hoặc đã bị thu hồi. Hãy tạo lại token ở /inbox.";
  }
  return body?.error ? String(body.error) : "HTTP " + status;
}

async function sendToTrustPay(payload) {
  const { apiBaseUrl, channelToken } = await getConfig();
  if (!channelToken) {
    const err = "Chưa cấu hình Token kênh kết nối (tp_live_...).";
    await chrome.storage.local.set({ lastSyncStatus: { ok: false, error: err, at: new Date().toISOString() } });
    return { ok: false, error: err };
  }
  try {
    const res = await fetch(apiBaseUrl + "/api/inbox/ingest", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + channelToken,
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = formatHttpError(res.status, body);
      await chrome.storage.local.set({ lastSyncStatus: { ok: false, error: err, at: new Date().toISOString() } });
      return { ok: false, error: err };
    }
    const sender = body.event?.senderLabel || payload.sender;
    const score = body.verdict?.score ?? 0;
    await chrome.storage.local.set({
      lastSyncStatus: { ok: true, sender, score, at: new Date().toISOString() },
    });
    await appendAlertLog({
      id: body.event?.id || String(Date.now()),
      sender,
      platform: payload.platform,
      excerpt: body.event?.excerpt || "",
      score,
      level: body.verdict?.level || "safe",
      at: new Date().toISOString(),
    });
    if (body.shouldAlert) {
      showNotification(
        "Cảnh báo TrustPay (" + score + "/100)",
        sender + ": " + (body.verdict?.recommendation || "Có dấu hiệu rủi ro.")
      );
    }
    return { ok: true, data: body };
  } catch (err) {
    const msg = "Không kết nối được tới " + apiBaseUrl + " (" + (err?.message || "network error") + ")";
    await chrome.storage.local.set({ lastSyncStatus: { ok: false, error: msg, at: new Date().toISOString() } });
    return { ok: false, error: msg };
  }
}

async function sendBatchToTrustPay(items) {
  if (!Array.isArray(items) || items.length === 0) return { ok: true, count: 0 };
  if (items.length === 1) {
    const single = await sendToTrustPay(items[0]);
    return single.ok ? { ok: true, count: 1, data: single.data } : single;
  }
  const { apiBaseUrl, channelToken } = await getConfig();
  if (!channelToken) {
    const err = "Chưa cấu hình Token kênh kết nối (tp_live_...).";
    await chrome.storage.local.set({ lastSyncStatus: { ok: false, error: err, at: new Date().toISOString() } });
    return { ok: false, error: err };
  }
  try {
    const res = await fetch(apiBaseUrl + "/api/inbox/ingest", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + channelToken,
      },
      body: JSON.stringify({ items }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = formatHttpError(res.status, body);
      await chrome.storage.local.set({ lastSyncStatus: { ok: false, error: err, at: new Date().toISOString() } });
      return { ok: false, error: err };
    }
    const results = Array.isArray(body.results) ? body.results : [];
    const nowIso = new Date().toISOString();
    for (let i = 0; i < results.length; i++) {
      const itemRes = results[i];
      const src = items[i] || {};
      const sender = itemRes.event?.senderLabel || src.sender || "Không rõ";
      const score = itemRes.verdict?.score ?? 0;
      await appendAlertLog({
        id: itemRes.event?.id || String(Date.now() + i),
        sender,
        platform: src.platform || "web",
        excerpt: itemRes.event?.excerpt || "",
        score,
        level: itemRes.verdict?.level || "safe",
        at: nowIso,
      });
      if (itemRes.shouldAlert) {
        showNotification(
          "Cảnh báo TrustPay (" + score + "/100)",
          sender + ": " + (itemRes.verdict?.recommendation || "Có dấu hiệu rủi ro.")
        );
      }
    }
    const last = results[0];
    if (last) {
      await chrome.storage.local.set({
        lastSyncStatus: {
          ok: true,
          sender: last.event?.senderLabel || items[0]?.sender || "",
          score: last.verdict?.score ?? 0,
          at: nowIso,
        },
      });
    }
    return { ok: true, count: results.length, data: body };
  } catch (err) {
    const msg = "Không kết nối được tới " + apiBaseUrl + " (" + (err?.message || "network error") + ")";
    await chrome.storage.local.set({ lastSyncStatus: { ok: false, error: msg, at: new Date().toISOString() } });
    return { ok: false, error: msg };
  }
}

async function sendForceScanToTab(tabId) {
  const trySend = () =>
    new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, { type: "FORCE_SCAN_TAB" }, (resp) => {
        if (chrome.runtime.lastError || !resp) {
          resolve(null);
        } else {
          resolve(resp);
        }
      });
    });

  let resp = await trySend();
  if (resp) return resp;

  // Tab may have been open before extension install/reload: inject content scripts automatically.
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["content.css"] }).catch(() => undefined);
    await chrome.scripting.executeScript({ target: { tabId }, files: ["heuristic-lite.js", "content.js"] });
    await new Promise((r) => setTimeout(r, 250));
    resp = await trySend();
  } catch {
    return null;
  }
  return resp;
}

async function scanAllOpenTargetTabs() {
  const tabs = await chrome.tabs.query({ url: TARGET_URL_PATTERNS });
  if (!tabs || tabs.length === 0) {
    return { ok: false, error: "Chưa mở tab Zalo Web, Facebook Messages (facebook.com/messages) hoặc Gmail nào." };
  }

  let scanned = 0;
  let sent = 0;
  let failed = 0;
  let lastError = null;
  const platforms = [];

  for (const tab of tabs) {
    if (!tab.id) continue;
    const resp = await sendForceScanToTab(tab.id);
    if (!resp?.ok) continue;
    scanned += resp.scanned || 0;
    sent += resp.sent || 0;
    failed += resp.failed || 0;
    if (!lastError && resp.lastError) lastError = resp.lastError;
    if (resp.platform && !platforms.includes(resp.platform)) platforms.push(resp.platform);
  }

  return {
    ok: true,
    tabsCount: tabs.length,
    platforms,
    scanned,
    sent,
    failed,
    lastError,
  };
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const content = (info.selectionText || info.linkUrl || "").trim();
  if (!content) return;
  const host = tab?.url ? new URL(tab.url).hostname : "Trình duyệt";
  const path = tab?.url ? new URL(tab.url).pathname : "";
  const result = await sendToTrustPay({
    platform: host.includes("zalo")
      ? "zalo"
      : host.includes("messenger") || (host.includes("facebook") && path.startsWith("/messages"))
        ? "messenger"
        : host.includes("mail.google")
          ? "gmail"
          : "web",
    sender: host,
    content,
    runAi: true,
  });
  if (result.ok && !result.data?.shouldAlert) {
    showNotification(
      "TrustPay AI (" + (result.data?.verdict?.score ?? 5) + "/100)",
      result.data?.verdict?.recommendation || "Đã lưu kết quả vào Hộp thư bảo vệ."
    );
  } else if (!result.ok) {
    showNotification("TrustPay AI", result.error);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "SCAN_AND_INGEST") {
    sendToTrustPay(msg.payload).then(sendResponse);
    return true;
  }
  if (msg?.type === "SCAN_AND_INGEST_BATCH") {
    sendBatchToTrustPay(msg.items).then(sendResponse);
    return true;
  }
  if (msg?.type === "SCAN_OPEN_TABS") {
    scanAllOpenTargetTabs().then(sendResponse);
    return true;
  }
  if (msg?.type === "TEST_CONNECTION") {
    sendToTrustPay({
      platform: "web",
      sender: "Chrome Extension Test",
      content: "Kiểm tra kết nối TrustPay Guardian: cảnh báo thử nghiệm link http://vcb-xacthuc.top OTP 123456.",
      runAi: false,
    }).then(sendResponse);
    return true;
  }
  if (msg?.type === "OPEN_INBOX") {
    getConfig().then(({ apiBaseUrl }) => {
      chrome.tabs.create({ url: apiBaseUrl + "/inbox" });
    });
  }
  return false;
});
