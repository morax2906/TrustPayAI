const DEFAULT_API_BASE = "https://trust-pay-ai-rust.vercel.app";

const form = document.getElementById("settings-form");
const apiUrlInput = document.getElementById("api-url");
const tokenInput = document.getElementById("channel-token");
const autoScanInput = document.getElementById("auto-scan");
const syncAllInput = document.getElementById("sync-all");
const testBtn = document.getElementById("test-btn");
const scanTabBtn = document.getElementById("scan-tab-btn");
const statusEl = document.getElementById("status");
const syncStatusEl = document.getElementById("sync-status");
const alertListEl = document.getElementById("alert-list");
const openInboxEl = document.getElementById("open-inbox");
const clearLogBtn = document.getElementById("clear-log");

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.className = isError ? "status status--error" : "status";
}

function saveCurrentSettings() {
  const apiBaseUrl = (apiUrlInput.value || DEFAULT_API_BASE).trim().replace(/\/+$/, "");
  const channelToken = tokenInput.value.trim();
  const autoScan = autoScanInput.checked;
  const syncAllMessages = syncAllInput.checked;
  return new Promise((resolve) => {
    chrome.storage.local.set({ apiBaseUrl, channelToken, autoScan, syncAllMessages }, () => {
      resolve({ apiBaseUrl, channelToken, autoScan, syncAllMessages });
    });
  });
}

function refreshLogView() {
  chrome.storage.local.get(["recentAlerts", "lastSyncStatus"], (res) => {
    renderAlerts(res.recentAlerts || []);
    renderLastSync(res.lastSyncStatus);
  });
}

function renderLastSync(lastSync) {
  if (!lastSync) {
    syncStatusEl.textContent = "Chưa có lần đồng bộ nào.";
    syncStatusEl.className = "sync-status";
    return;
  }
  const timeStr = lastSync.at ? new Date(lastSync.at).toLocaleTimeString("vi-VN") : "";
  if (lastSync.ok) {
    syncStatusEl.textContent =
      "Đồng bộ gần nhất (" + timeStr + "): " + lastSync.sender + " (" + lastSync.score + "/100)";
    syncStatusEl.className = "sync-status";
  } else {
    syncStatusEl.textContent = "Lỗi đồng bộ (" + timeStr + "): " + lastSync.error;
    syncStatusEl.className = "sync-status sync-status--error";
  }
}

function renderAlerts(alerts) {
  alertListEl.innerHTML = "";
  if (!Array.isArray(alerts) || alerts.length === 0) {
    const empty = document.createElement("li");
    empty.className = "alert-item";
    empty.textContent = "Chưa có tin nhắn nào được đồng bộ.";
    alertListEl.appendChild(empty);
    return;
  }
  for (const item of alerts) {
    const li = document.createElement("li");
    li.className = "alert-item";

    const top = document.createElement("div");
    top.className = "alert-item__top";
    const sender = document.createElement("span");
    sender.textContent = item.sender + " (" + item.platform + ")";
    const score = document.createElement("span");
    score.className = "badge-" + (item.level || "safe");
    score.textContent = (item.score ?? 0) + "/100";
    top.appendChild(sender);
    top.appendChild(score);

    const excerpt = document.createElement("div");
    excerpt.textContent = item.excerpt || "";

    li.appendChild(top);
    li.appendChild(excerpt);
    alertListEl.appendChild(li);
  }
}

chrome.storage.local.get(
  ["apiBaseUrl", "channelToken", "autoScan", "syncAllMessages", "recentAlerts", "lastSyncStatus"],
  (res) => {
    apiUrlInput.value = res.apiBaseUrl || DEFAULT_API_BASE;
    tokenInput.value = res.channelToken || "";
    autoScanInput.checked = typeof res.autoScan === "boolean" ? res.autoScan : true;
    syncAllInput.checked = typeof res.syncAllMessages === "boolean" ? res.syncAllMessages : true;
    renderAlerts(res.recentAlerts || []);
    renderLastSync(res.lastSyncStatus);
  }
);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  await saveCurrentSettings();
  setStatus("Đã lưu cài đặt.");
});

testBtn.addEventListener("click", async () => {
  await saveCurrentSettings();
  setStatus("Đang gửi tin kiểm tra...");
  chrome.runtime.sendMessage({ type: "TEST_CONNECTION" }, (resp) => {
    if (resp?.ok) {
      setStatus("Kết nối thành công! Đã gửi 1 tin vào Hộp thư thật.");
    } else {
      setStatus(resp?.error || "Kết nối thất bại.", true);
    }
    refreshLogView();
  });
});

scanTabBtn.addEventListener("click", async () => {
  const cfg = await saveCurrentSettings();
  if (!cfg.channelToken) {
    setStatus("Hãy dán Token kênh kết nối (tp_live_...) vào ô trên trước.", true);
    return;
  }
  setStatus("Đang quét các tab Zalo / Gmail / Messenger...");
  chrome.runtime.sendMessage({ type: "SCAN_OPEN_TABS" }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) {
      setStatus(resp?.error || "Không thể quét các tab đang mở.", true);
      refreshLogView();
      return;
    }
    if (resp.failed > 0 && resp.sent === 0) {
      setStatus(resp.lastError || "Quét được " + resp.scanned + " mục nhưng đồng bộ lỗi.", true);
    } else {
      const names = (resp.platforms || []).join(", ") || "tab";
      setStatus(
        "Đã quét " + resp.tabsCount + " tab (" + names + "): tìm thấy " + resp.scanned + " mục, đồng bộ " + resp.sent + " tin."
      );
    }
    refreshLogView();
  });
});

openInboxEl.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.sendMessage({ type: "OPEN_INBOX" });
});

clearLogBtn.addEventListener("click", () => {
  chrome.storage.local.set({ recentAlerts: [] }, () => renderAlerts([]));
});
