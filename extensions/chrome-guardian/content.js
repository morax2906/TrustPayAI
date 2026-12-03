(function () {
  "use strict";

  if (typeof window.__trustpayGuardianCleanup === "function") {
    try {
      window.__trustpayGuardianCleanup();
    } catch {
      // Ignore cleanup errors from a prior invalidated instance.
    }
  }
  window.__trustpayGuardianLoaded = true;

  const ALERT_SCORE_THRESHOLD = 25;
  const MIN_TEXT_LEN = 1;
  const MAX_TEXT_LEN = 4000;
  const SCAN_DEBOUNCE_MS = 3000;
  const FALLBACK_POLL_MS = 120000;
  const DEDUP_WINDOW_MS = 15000;
  const MAX_CHAT_THREADS = 3;
  const MAX_GMAIL_EMAILS = 3;
  const GMAIL_AUTO_MAX_AGE_MS = 15 * 60 * 1000;
  const GMAIL_FORCE_MAX_AGE_MS = 30 * 60 * 1000;
  const GMAIL_FUTURE_SKEW_MS = 5 * 60 * 1000;

  const processedNodeText = new WeakMap();
  const seenHashes = new Set();
  const inFlightHashes = new Set();
  const crossSourceDedup = new Map();
  const convLastPreview = new Map();
  const messengerLastPreview = new Map();
  const gmailLastRow = new Map();
  const seenGmailViews = new Set();
  let sidebarInitialized = false;
  let openChatInitialized = false;
  let lastUrl = location.href;
  let autoScanEnabled = true;
  let syncAllMessages = true;

  const IGNORED_UI_TEXT = new Set([
    "tat ca",
    "chua doc",
    "phan loai",
    "tim kiem",
    "vai giay",
    "hom qua",
    "hom nay",
    "ban:",
    "you:",
    "chinh",
    "mang xa hoi",
    "quang cao",
    "da xem",
    "seen",
    "da gui",
    "sent",
    "dang gui",
    "dang gui...",
    "sending",
    "sending...",
    "dang nhap...",
    "typing...",
    "dang hoat dong",
    "active now",
    "doan chat",
    "tin nhan dang cho",
    "yeu cau tin nhan",
    "tin nhan chua doc:",
    "tin nhan chua doc",
    "unread message:",
    "unread message",
    "unread messages:",
    "da bay to cam xuc",
    "da thu hoi tin nhan",
    "da thu hoi mot tin nhan",
    "da gui mot anh.",
    "da gui mot anh",
    "da gui 1 anh",
    "da gui mot nhan dan",
    "da gui 1 nhan dan",
    "cuoc goi video",
    "cuoc goi thoai",
    "cuoc goi video den",
    "cuoc goi thoai den",
    "cuoc goi nho",
  ]);

  function loadSettings() {
    chrome.storage.local.get(["autoScan", "syncAllMessages"], (res) => {
      if (typeof res.autoScan === "boolean") autoScanEnabled = res.autoScan;
      if (typeof res.syncAllMessages === "boolean") syncAllMessages = res.syncAllMessages;
    });
  }

  loadSettings();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.autoScan) autoScanEnabled = Boolean(changes.autoScan.newValue);
    if (changes.syncAllMessages) syncAllMessages = Boolean(changes.syncAllMessages.newValue);
  });

  function detectPlatform() {
    const host = location.hostname.toLowerCase();
    if (host.includes("zalo")) return "zalo";
    if (host.includes("messenger")) return "messenger";
    if (host.includes("facebook") && location.pathname.startsWith("/messages")) return "messenger";
    if (host.includes("mail.google")) return "gmail";
    return "web";
  }

  function selectorForPlatform(platform) {
    if (platform === "zalo") {
      return [
        "[id^='mtc-']",
        "[data-id^='div_Message'] .text",
        "[data-component='message-text-content']",
        ".card--text .text",
        ".card .text",
        ".text-is-message",
        ".message-view__scroll .text",
        ".message-content",
        ".chat-message .text",
      ].join(", ");
    }
    if (platform === "messenger") {
      return [
        "[role='main'] div[data-scope='messages_table'] [dir='auto']",
        "[data-pagelet='MWChatTab'] [data-scope='messages_table'] [dir='auto']",
        "[role='main'] [role='row'] [dir='auto']",
        "[role='main'] [data-testid='message-container'] [dir='auto']",
      ].join(", ");
    }
    if (platform === "gmail") {
      return ".a3s.aiL, .ii.gt";
    }
    if (location.hostname.toLowerCase().includes("facebook")) {
      return "[data-pagelet='MWChatTab'] [data-scope='messages_table'] [dir='auto']";
    }
    return "";
  }

  function foldSimple(s) {
    return s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function isUiChromeText(text) {
    const folded = foldSimple(text);
    if (!folded || folded === "·" || IGNORED_UI_TEXT.has(folded)) return true;
    if (
      /^\d{1,2}:\d{2}([\s,·•-]*(t[2-7]|cn|thu\s*[2-7]|chu\s*nhat|hom qua|hom nay|mon|tue|wed|thu|fri|sat|sun|am|pm))?$/.test(
        folded
      )
    ) {
      return true;
    }
    if (
      /^(t[2-7]|cn|thu\s*[2-7]|chu\s*nhat|hom qua|hom nay|mon|tue|wed|thu|fri|sat|sun)([\s,·•-]+luc)?[\s,·•-]+\d{1,2}:\d{2}(\s*(am|pm))?$/.test(
        folded
      )
    ) {
      return true;
    }
    if (
      /^\d{1,2}\s*(thg|thang)\s*\d{1,2}(\s*,?\s*\d{4})?([\s,·•-]+(luc\s*)?\d{1,2}:\d{2}(\s*(am|pm))?)?$/.test(
        folded
      )
    ) {
      return true;
    }
    if (/^\d{1,2}[\/\-]\d{1,2}([\/\-]\d{2,4})?([\s,·•-]+\d{1,2}:\d{2})?$/.test(folded)) return true;
    if (/^[·•\s]*\d+\s*(giay|phut|gio|ngay|tuan|nam|s|m|h|d|w)$/.test(folded)) return true;
    if (/^ban da (gui|thu hoi|bay to|tra loi)\b/.test(folded)) return true;
    if (/^you (sent|unsent|reacted|replied)\b/.test(folded)) return true;
    if (/^da bay to cam xuc\b/.test(folded)) return true;
    if (/^reacted\b/.test(folded)) return true;
    if (/^.{1,40}\s+da (tra loi ban|bay to cam xuc|thu hoi mot tin nhan)\b/.test(folded)) return true;
    return false;
  }

  function isDraftPreview(text) {
    const folded = foldSimple(text);
    return (
      folded === "ban nhap:" ||
      folded === "ban nhap" ||
      folded === "draft:" ||
      folded === "draft" ||
      folded.startsWith("ban nhap:") ||
      folded.startsWith("draft:")
    );
  }

  function isOutgoingPreview(text) {
    const folded = foldSimple(text);
    return (
      folded.startsWith("ban:") ||
      folded.startsWith("you:") ||
      folded.startsWith("ban da gui") ||
      folded.startsWith("you sent")
    );
  }

  function isOutgoingBubble(node, platform) {
    if (platform === "zalo") {
      const zaloRow = node.closest(".card, [data-id^='div_Message'], .chat-item");
      if (zaloRow && /\b(me|card--me|chat-item--me|is-me)\b/i.test(zaloRow.className || "")) {
        return true;
      }
    }

    if (platform === "messenger") {
      const row = node.closest("[role='row'], [data-testid='message-container']");
      if (row) {
        const labels = row.querySelectorAll("h4, h5, span[aria-hidden='true'], [aria-label]");
        for (const el of labels) {
          const t = foldSimple(el.textContent || el.getAttribute("aria-label") || "");
          if (t === "ban da gui" || t === "you sent" || t === "dang gui" || t === "sending") {
            return true;
          }
        }
      }
    }

    const container =
      node.closest("[data-pagelet='MWChatTab']") ||
      node.closest("[role='main']") ||
      node.closest("#messageView");
    if (!container) return false;

    const cRect = container.getBoundingClientRect();
    const bRect = node.getBoundingClientRect();
    if (cRect.width > 200 && bRect.width > 0 && bRect.width < cRect.width * 0.72) {
      const cCenter = cRect.left + cRect.width / 2;
      const bCenter = bRect.left + bRect.width / 2;
      if (bRect.left > cRect.left + cRect.width * 0.35 && bCenter > cCenter + 20) {
        return true;
      }
    }

    let cur = node;
    for (let depth = 0; depth < 5 && cur && cur !== container; depth++) {
      const style = window.getComputedStyle(cur);
      if (style.justifyContent === "flex-end" || style.alignSelf === "flex-end") {
        return true;
      }
      cur = cur.parentElement;
    }

    return false;
  }

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  function extractThreadId(urlOrPath) {
    const m = /\/messages\/(?:e2ee\/)?t\/([^/?#]+)/i.exec(urlOrPath || "");
    return m ? m[1] : "";
  }

  function findMessengerActiveSidebarSender() {
    const path = location.pathname.replace(/\/+$/, "");
    const activeThreadId = extractThreadId(path);
    const links = Array.from(document.querySelectorAll("a[href*='/messages/t/'], a[href*='/messages/e2ee/t/']"));
    let match = links.find((a) => {
      const rawHref = a.getAttribute("href") || "";
      let linkPath = rawHref.split("?")[0].replace(/\/+$/, "");
      try {
        linkPath = new URL(rawHref, location.origin).pathname.replace(/\/+$/, "");
      } catch {
        // Keep raw linkPath fallback.
      }
      const linkThreadId = extractThreadId(linkPath);
      if (activeThreadId && linkThreadId && activeThreadId === linkThreadId) return true;
      return Boolean(linkPath && path && (path === linkPath || path.startsWith(linkPath + "/")));
    });
    if (!match) {
      match = links.find(
        (a) =>
          a.getAttribute("aria-current") === "page" ||
          Boolean(a.closest("[aria-current='page'], [aria-selected='true']"))
      );
    }
    if (!match) return "";
    const info = extractMessengerConversationInfo(match.closest("[role='row']") || match);
    return info.sender || "";
  }

  function detectSender(el, platform) {
    if (platform === "gmail") {
      const container = el.closest("[data-message-id], .adn, .gs") || document;
      const senderEl = container.querySelector(".gD") || document.querySelector(".gD");
      const name = senderEl?.textContent?.trim();
      const email = senderEl?.getAttribute("email")?.trim();
      if (name && email && name !== email) return (name + " <" + email + ">").slice(0, 80);
      if (name || email) return (name || email).slice(0, 80);
    }
    if (platform === "zalo") {
      const header = document.querySelector(".header-title, #header .truncate, [data-id='lbl_ConversationName']");
      if (header?.textContent?.trim()) return header.textContent.trim().slice(0, 80);
    }
    if (platform === "messenger") {
      const chatTab = el.closest("[data-pagelet='MWChatTab']");
      if (chatTab) {
        const tabHeading = chatTab.querySelector("h2, h3, a[href*='/t/'] span");
        if (tabHeading?.textContent?.trim()) return tabHeading.textContent.trim().slice(0, 80);
      }
      const sidebarSender = findMessengerActiveSidebarSender();
      if (sidebarSender) return sidebarSender.slice(0, 80);
      const headerCandidates = Array.from(
        document.querySelectorAll(
          "[role='main'] h1, [role='main'] h2, [role='main'] [role='heading'], [role='main'] a[href] span[dir='auto']"
        )
      );
      for (const h of headerCandidates) {
        if (h.closest("[data-scope='messages_table'], [role='grid']")) continue;
        const txt = h.textContent?.trim();
        if (txt && !isUiChromeText(txt) && foldSimple(txt) !== "messenger" && foldSimple(txt) !== "thong tin ve doan chat") {
          return txt.slice(0, 80);
        }
      }
    }
    const near = el.closest("[role='row']")?.querySelector("h3, strong, [data-testid]");
    if (near?.textContent?.trim()) return near.textContent.trim().slice(0, 80);
    return platform === "gmail" ? "Email đến" : "Tin nhắn " + platform;
  }

  function injectBadge(container, analysis) {
    if (!container || analysis.score < ALERT_SCORE_THRESHOLD) return;
    if (container.closest(".trustpay-guardian-pill")) return;
    const bubbleRoot =
      container.closest(
        "[role='row'], [data-testid='message-container'], [data-id^='div_Message'], .card, .msg-item, .conv-item, tr.zA"
      ) || container;
    if (container.querySelector(".trustpay-guardian-pill") || bubbleRoot.querySelector(".trustpay-guardian-pill")) {
      return;
    }
    const pill = document.createElement("button");
    pill.type = "button";
    const levelClass =
      analysis.level === "high"
        ? "trustpay-guardian-pill--high"
        : analysis.level === "caution"
          ? "trustpay-guardian-pill--caution"
          : "trustpay-guardian-pill--safe";
    pill.className = "trustpay-guardian-pill " + levelClass;
    const label =
      analysis.level === "high"
        ? "TrustPay: Nguy cơ cao (" + analysis.score + "/100)"
        : "TrustPay: Cần cẩn trọng (" + analysis.score + "/100)";
    const reason = analysis.signals.map((s) => "• " + s.label).join("\n");
    pill.textContent = label;
    pill.title = reason || "Nhấn để mở TrustPay";
    pill.addEventListener("click", (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage({ type: "OPEN_INBOX" });
    });
    container.appendChild(pill);
  }

  function queueIngest(queue, platform, sender, content, analysis, opts = {}) {
    const force = Boolean(opts.force);
    const isLiveUpdate = Boolean(opts.isLiveUpdate);
    const origin = opts.origin || "other";
    const hash = platform + ":" + simpleHash(sender + "|" + content);

    if (inFlightHashes.has(hash)) return false;
    if (!force && !isLiveUpdate && seenHashes.has(hash)) return false;
    if (!force && !syncAllMessages && analysis.score < ALERT_SCORE_THRESHOLD) return false;
    if (queue.some((q) => q.hash === hash)) return false;

    // Suppress only the paired duplicate between sidebar and open-chat for the same incoming message.
    if (!force && (origin === "sidebar" || origin === "openChat")) {
      const counterpart = crossSourceDedup.get(hash);
      if (counterpart && counterpart.origin !== origin && Date.now() - counterpart.at < DEDUP_WINDOW_MS) {
        crossSourceDedup.delete(hash);
        return false;
      }
    }

    queue.push({
      hash,
      origin,
      payload: {
        platform,
        sender: sender || "Tin nhắn " + platform,
        content,
        ...(isLiveUpdate ? { refreshTimestamp: true } : {}),
      },
    });
    return true;
  }

  async function flushIngestQueue(queue) {
    if (queue.length === 0) return { sent: 0, failed: 0, lastError: null };
    for (const item of queue) inFlightHashes.add(item.hash);

    return new Promise((resolve) => {
      try {
        const message =
          queue.length === 1
            ? { type: "SCAN_AND_INGEST", payload: queue[0].payload }
            : { type: "SCAN_AND_INGEST_BATCH", items: queue.map((q) => q.payload) };

        chrome.runtime.sendMessage(message, (resp) => {
          for (const item of queue) inFlightHashes.delete(item.hash);
          if (chrome.runtime.lastError) {
            resolve({ sent: 0, failed: queue.length, lastError: chrome.runtime.lastError.message });
            return;
          }
          if (resp?.ok) {
            const now = Date.now();
            for (const item of queue) {
              seenHashes.add(item.hash);
              if (item.origin === "sidebar" || item.origin === "openChat") {
                crossSourceDedup.set(item.hash, { origin: item.origin, at: now });
              }
            }
            resolve({ sent: queue.length, failed: 0, lastError: null });
          } else {
            resolve({ sent: 0, failed: queue.length, lastError: resp?.error || "Đồng bộ thất bại" });
          }
        });
      } catch (err) {
        for (const item of queue) inFlightHashes.delete(item.hash);
        resolve({ sent: 0, failed: queue.length, lastError: err?.message || "Extension context invalidated" });
      }
    });
  }

  function extractZaloConversationInfo(row) {
    const senderEl = row.querySelector(
      ".conv-item-title__name, [class*='title__name'], .conv-item-title .truncate, [class*='conv-title']"
    );
    const previewEl = row.querySelector(
      ".conv-message, .conv-item-body__main, [class*='conv-message'], [class*='msg-content'], .conv-item-body .truncate"
    );
    const timeEl = row.querySelector(".conv-item-title__more, [class*='time']");
    const unreadEl = row.querySelector(
      ".unread-count, .z-noti-badge, [class*='unread'], [data-id*='Unread']"
    );

    const lines = (row.innerText || row.textContent || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    let sender = senderEl?.textContent?.trim() || "";
    let preview = previewEl?.textContent?.trim() || "";
    let timeText = timeEl?.textContent?.trim() || "";

    if (!sender && lines.length >= 1) sender = lines[0];
    if (!timeText) {
      const timeCandidate = lines.find((line) => isUiChromeText(line) && line !== sender);
      if (timeCandidate) timeText = timeCandidate;
    }
    if (!preview || /^\d{1,3}$/.test(preview) || isUiChromeText(preview)) {
      const candidate = lines.find(
        (line, idx) => idx > 0 && line !== sender && !isUiChromeText(line) && !/^\d{1,3}$/.test(line)
      );
      if (candidate) preview = candidate;
    }

    if (preview && sender && preview === sender) preview = "";

    const hasUnread =
      Boolean(unreadEl && unreadEl.textContent?.trim()) ||
      /\bunread\b/i.test(row.className || "") ||
      lines.some((l) => /^\d{1,3}$/.test(l));

    // Prefer sender identity over DOM id/data-id because Zalo Web reuses static locator attributes
    // (e.g. data-id="div_Conv_*") and positional row ids across multiple sidebar conversations.
    const normalizedSender = foldSimple(sender || lines[0] || "");
    const convKey =
      normalizedSender ||
      row.getAttribute("id") ||
      row.getAttribute("data-id") ||
      row.querySelector("[id^='conv-item-'], [data-id^='div_Conv']")?.getAttribute("id") ||
      "";
    return { convKey, sender, preview, timeText, hasUnread };
  }

  function scanZaloConversations(force, queue) {
    const convSelector = [
      "[id^='conv-item-']",
      "[data-id^='div_Conv']",
      ".msg-item",
      ".conv-item",
      "#conversationListId [role='listitem']",
    ].join(", ");

    const rawRows = Array.from(document.querySelectorAll(convSelector));
    const rows = rawRows.filter((el) => !rawRows.some((other) => other !== el && other.contains(el)));

    let scanned = 0;
    const candidates = [];
    const seenKeyCounts = new Map();

    for (const row of rows) {
      const info = extractZaloConversationInfo(row);
      const { sender, preview, timeText, hasUnread } = info;
      const baseKey = info.convKey;
      if (!baseKey || !preview || preview.length < MIN_TEXT_LEN || preview.length > MAX_TEXT_LEN) continue;
      if (isDraftPreview(preview)) continue;
      if (isUiChromeText(preview) || isOutgoingPreview(preview)) continue;

      const dupCount = seenKeyCounts.get(baseKey) || 0;
      seenKeyCounts.set(baseKey, dupCount + 1);
      const convKey = dupCount === 0 ? baseKey : baseKey + "#" + dupCount;
      const rowIndex = scanned++;

      const prevSeen = convLastPreview.get(convKey);
      const isRecent = /vai giay|vua xong|1 phut|just now/i.test(foldSimple(timeText));

      if (!sidebarInitialized || force) {
        convLastPreview.set(convKey, preview);
        candidates.push({
          row,
          convKey,
          sender,
          preview,
          priority: hasUnread || isRecent ? 0 : 1,
          order: candidates.length,
        });
        continue;
      }

      if (prevSeen === undefined) {
        // Newly mounted virtualized row (e.g. scrolling down): record baseline; only sync if at top 3 AND unread/recent.
        convLastPreview.set(convKey, preview);
        if (rowIndex < MAX_CHAT_THREADS && (hasUnread || isRecent)) {
          candidates.push({
            row,
            convKey,
            sender,
            preview,
            priority: 0,
            order: candidates.length,
          });
        }
        continue;
      }

      if (prevSeen !== preview) {
        convLastPreview.set(convKey, preview);
        const local = window.TrustPayHeuristic.analyze(preview);
        if (local.score >= ALERT_SCORE_THRESHOLD) injectBadge(row, local);
        queueIngest(queue, "zalo", sender || "Zalo Web", preview, local, {
          origin: "sidebar",
          isLiveUpdate: true,
        });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
      for (const item of candidates.slice(0, MAX_CHAT_THREADS)) {
        const local = window.TrustPayHeuristic.analyze(item.preview);
        if (local.score >= ALERT_SCORE_THRESHOLD) injectBadge(item.row, local);
        queueIngest(queue, "zalo", item.sender || "Zalo Web", item.preview, local, {
          origin: "sidebar",
          force,
        });
      }
    }

    return scanned;
  }

  function extractMessengerConversationInfo(row) {
    const linkEl = row.matches("a[href]") ? row : row.querySelector("a[href*='/messages/']");
    const href = linkEl?.getAttribute("href") || "";
    const threadId = extractThreadId(href);
    const convKey = threadId ? href.split("?")[0] : "";

    const rawLines = (row.innerText || row.textContent || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const hasDraftMarker = rawLines.some((s) => isDraftPreview(s));

    let lines = rawLines.filter((s) => !isUiChromeText(s));

    if (lines.length < 2) {
      const spanTexts = Array.from(row.querySelectorAll("span, div[dir='auto']"))
        .filter((el) => el.children.length === 0)
        .map((el) => (el.textContent || "").trim())
        .filter((s) => s && !isUiChromeText(s));
      if (spanTexts.length >= 2) {
        lines = spanTexts;
      }
    }

    const sender = lines[0] || row.querySelector("img[alt]")?.getAttribute("alt")?.trim() || "";
    let preview = lines.slice(1).find((line) => line !== sender && !isUiChromeText(line)) || "";
    preview = preview
      .replace(/\s*[·•]\s*(?:vài giây|vừa xong|hôm qua|\d+\s*(?:giây|phút|giờ|ngày|tuần|s|m|h|d|w))$/i, "")
      .trim();

    const aria = row.getAttribute("aria-label") || linkEl?.getAttribute("aria-label") || "";
    const hasUnread =
      /unread|chưa đọc/i.test(aria) ||
      Boolean(row.querySelector("[aria-label*='unread' i], [aria-label*='chưa đọc' i], [data-testid='unread_badge']"));

    return {
      convKey: convKey || foldSimple(sender) || row.getAttribute("id") || "",
      sender,
      preview,
      hasUnread,
      hasDraftMarker,
    };
  }

  function scanMessengerConversations(force, queue) {
    const rawRows = Array.from(
      document.querySelectorAll(
        [
          "a[href*='/messages/t/']",
          "a[href*='/messages/e2ee/t/']",
          "[role='navigation'] [role='row']",
          "[aria-label*='Đoạn chat' i] [role='row']",
          "[aria-label*='Chats' i] [role='row']",
          "[data-testid='mwthreadlist-item']",
        ].join(", ")
      )
    );
    const rows = rawRows.filter((el) => !rawRows.some((other) => other !== el && other.contains(el)));

    let scanned = 0;
    const candidates = [];
    const seenKeyCounts = new Map();

    for (const row of rows) {
      const info = extractMessengerConversationInfo(row);
      const { sender, preview, hasUnread, hasDraftMarker } = info;
      const baseKey = info.convKey;
      if (hasDraftMarker || isDraftPreview(preview)) continue;
      if (!baseKey || !preview || preview.length < MIN_TEXT_LEN || preview.length > MAX_TEXT_LEN) continue;
      if (isUiChromeText(preview)) continue;

      const dupCount = seenKeyCounts.get(baseKey) || 0;
      seenKeyCounts.set(baseKey, dupCount + 1);
      const convKey = dupCount === 0 ? baseKey : baseKey + "#" + dupCount;

      if (isOutgoingPreview(preview)) {
        messengerLastPreview.set(convKey, preview);
        continue;
      }
      const rowIndex = scanned++;

      const prevSeen = messengerLastPreview.get(convKey);

      if (!sidebarInitialized || force) {
        messengerLastPreview.set(convKey, preview);
        candidates.push({
          row,
          convKey,
          sender,
          preview,
          priority: hasUnread ? 0 : 1,
          order: candidates.length,
        });
        continue;
      }

      if (prevSeen === undefined) {
        messengerLastPreview.set(convKey, preview);
        if (rowIndex < MAX_CHAT_THREADS && hasUnread) {
          candidates.push({
            row,
            convKey,
            sender,
            preview,
            priority: 0,
            order: candidates.length,
          });
        }
        continue;
      }

      if (prevSeen !== preview) {
        messengerLastPreview.set(convKey, preview);
        const local = window.TrustPayHeuristic.analyze(preview);
        if (local.score >= ALERT_SCORE_THRESHOLD) injectBadge(row, local);
        queueIngest(queue, "messenger", sender || "Messenger", preview, local, {
          origin: "sidebar",
          isLiveUpdate: true,
        });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
      for (const item of candidates.slice(0, MAX_CHAT_THREADS)) {
        const local = window.TrustPayHeuristic.analyze(item.preview);
        if (local.score >= ALERT_SCORE_THRESHOLD) injectBadge(item.row, local);
        queueIngest(queue, "messenger", item.sender || "Messenger", item.preview, local, {
          origin: "sidebar",
          force,
        });
      }
    }

    return scanned;
  }

  const GMAIL_MONTH_MAP = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
  };

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest("[hidden], [aria-hidden='true']")) return false;
    if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) return false;
    return true;
  }

  function isGmailIncomingView() {
    const hash = (location.hash || "").split("?")[0].toLowerCase();
    if (!hash || hash === "#") return true;
    if (/^#(?:sent|drafts|outbox|scheduled|trash|bin|chats|spam|all|imp|snoozed|starred)(?:\/|$)/i.test(hash)) {
      return false;
    }
    if (/\/p[2-9]\d*(?:\/|$)/i.test(hash)) return false;
    if (/^#(?:search|label|advsearch)(?:\/|$)/i.test(hash)) return false;
    return true;
  }

  function getGmailViewKey() {
    const hash = (location.hash || "#inbox").split("?")[0].toLowerCase();
    const activeTab = document.querySelector("[role='main'] [role='tab'][aria-selected='true']");
    const tabLabel = activeTab ? foldSimple(activeTab.textContent || "") : "";
    return hash + (tabLabel ? "::" + tabLabel : "");
  }

  function parseGmailClockMatch(folded) {
    const m = /\b(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(am|pm|sa|ch))?\b/i.exec(folded);
    if (!m) return null;
    let hour = Number(m[1]);
    const minute = Number(m[2]);
    const meridiem = (m[3] || "").toLowerCase();
    if (minute > 59) return null;
    if (meridiem) {
      if (hour < 1 || hour > 12) return null;
      if ((meridiem === "pm" || meridiem === "ch") && hour < 12) hour += 12;
      if ((meridiem === "am" || meridiem === "sa") && hour === 12) hour = 0;
    } else if (hour > 23) {
      return null;
    }
    return { hour, minute };
  }

  function parseGmailFullDateTime(raw, nowMs) {
    if (!raw) return null;
    const folded = foldSimple(raw);
    if (!folded) return null;

    const nowDate = new Date(nowMs);
    let year = nowDate.getFullYear();
    let month = 0;
    let day = 0;
    let hasExplicitYear = false;

    const viDate = /(\d{1,2})\s*(?:thg|thang)\s*(\d{1,2})(?:[\s,]+(?:nam\s*)?(\d{4}))?/i.exec(folded);
    if (viDate) {
      day = Number(viDate[1]);
      month = Number(viDate[2]);
      if (viDate[3]) {
        year = Number(viDate[3]);
        hasExplicitYear = true;
      }
    } else {
      const enMonthFirst =
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?\s+(\d{1,2})(?:[\s,]+(\d{4}))?/i.exec(
          folded
        );
      if (enMonthFirst) {
        month = GMAIL_MONTH_MAP[enMonthFirst[1]] || 0;
        day = Number(enMonthFirst[2]);
        if (enMonthFirst[3]) {
          year = Number(enMonthFirst[3]);
          hasExplicitYear = true;
        }
      } else {
        const enDayFirst =
          /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?(?:[\s,]+(\d{4}))?/i.exec(
            folded
          );
        if (enDayFirst) {
          day = Number(enDayFirst[1]);
          month = GMAIL_MONTH_MAP[enDayFirst[2]] || 0;
          if (enDayFirst[3]) {
            year = Number(enDayFirst[3]);
            hasExplicitYear = true;
          }
        } else {
          const numDate = /(?:^|[\s,(])(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?(?=$|[\s,)])/.exec(folded);
          if (numDate) {
            const p1 = Number(numDate[1]);
            const p2 = Number(numDate[2]);
            if (p1 > 12) {
              day = p1;
              month = p2;
            } else if (p2 > 12) {
              month = p1;
              day = p2;
            } else {
              const useMonthFirst =
                /^en-us\b/i.test(navigator.language || "") || /\b(am|pm)\b/i.test(folded);
              month = useMonthFirst ? p1 : p2;
              day = useMonthFirst ? p2 : p1;
            }
            if (numDate[3]) {
              year = numDate[3].length === 2 ? 2000 + Number(numDate[3]) : Number(numDate[3]);
              hasExplicitYear = true;
            }
          }
        }
      }
    }

    if (!hasExplicitYear) {
      const yearMatch = /\b(19\d{2}|20\d{2})\b/.exec(folded);
      if (yearMatch) {
        year = Number(yearMatch[1]);
        hasExplicitYear = true;
      }
    }

    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const clock = parseGmailClockMatch(folded);
    if (!clock) {
      // Gmail only displays date-without-clock for emails older than today.
      return { known: true, ms: 0, hasClock: false };
    }

    const dt = new Date(year, month - 1, day, clock.hour, clock.minute, 0, 0);
    if (dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
    if (!hasExplicitYear && dt.getTime() - nowMs > 86400000) {
      dt.setFullYear(year - 1);
    }
    return { known: true, ms: dt.getTime(), hasClock: true };
  }

  function parseGmailRelativeMs(folded, nowMs) {
    if (!folded) return null;
    if (/\b(vai giay|vua xong|just now|a few seconds|seconds ago)\b/i.test(folded)) {
      return { known: true, ms: nowMs };
    }
    const secMatch = /\b(\d+)\s*(?:giay|sec|secs|second|seconds)\b/i.exec(folded);
    if (secMatch) {
      return { known: true, ms: nowMs - Number(secMatch[1]) * 1000 };
    }
    const minMatch = /\b(\d+)\s*(?:phut|min|mins|minute|minutes)\b/i.exec(folded);
    if (minMatch) {
      return { known: true, ms: nowMs - Number(minMatch[1]) * 60 * 1000 };
    }
    if (/\b(hom qua|yesterday)\b/i.test(folded)) {
      return { known: true, ms: nowMs - 86400000 };
    }
    const hrMatch = /\b(\d+)\s*(?:gio|hr|hrs|hour|hours)\b/i.exec(folded);
    if (hrMatch) {
      return { known: true, ms: nowMs - Number(hrMatch[1]) * 3600 * 1000 };
    }
    if (/\b\d+\s*(?:ngay|day|days|tuan|week|weeks|thang|month|months|nam|year|years)\b/i.test(folded)) {
      return { known: true, ms: 0 };
    }
    return null;
  }

  function parseGmailTimestamp(container, nowMs = Date.now(), isOpenCard = false) {
    const timeEl = isOpenCard
      ? container?.querySelector("span.g3, .gH .gK span[title], .gK span[title]")
      : container?.querySelector("td.xW, .xW");
    if (!timeEl) return { known: false, ms: 0 };

    const titleStr =
      timeEl.getAttribute("title") ||
      timeEl.querySelector("[title]")?.getAttribute("title") ||
      "";
    const ariaStr =
      timeEl.getAttribute("aria-label") ||
      timeEl.querySelector("[aria-label]")?.getAttribute("aria-label") ||
      "";
    const cellText = (timeEl.textContent || "").trim();

    const fullTitle = parseGmailFullDateTime(titleStr, nowMs);
    if (fullTitle?.hasClock) return fullTitle;

    const fullAria = parseGmailFullDateTime(ariaStr, nowMs);
    if (fullAria?.hasClock) return fullAria;

    const relCell = parseGmailRelativeMs(foldSimple(cellText), nowMs);
    if (relCell) return relCell;

    const relTitle = parseGmailRelativeMs(foldSimple(titleStr), nowMs);
    if (relTitle) return relTitle;

    const fullCell = parseGmailFullDateTime(cellText, nowMs);
    if (fullCell) return fullCell;

    const clockOnly = parseGmailClockMatch(foldSimple(cellText));
    if (clockOnly) {
      const d = new Date(nowMs);
      let ms = new Date(d.getFullYear(), d.getMonth(), d.getDate(), clockOnly.hour, clockOnly.minute, 0, 0).getTime();
      if (ms - nowMs > 6 * 3600 * 1000) {
        ms -= 86400000;
      }
      return { known: true, ms };
    }

    if (cellText || titleStr) {
      return { known: true, ms: 0 };
    }
    return { known: false, ms: 0 };
  }

  function isGmailTimestampRecent(ts, maxAgeMs, nowMs = Date.now()) {
    if (!ts || !ts.known) return false;
    if (ts.ms - nowMs > GMAIL_FUTURE_SKEW_MS) return false;
    return nowMs - ts.ms <= maxAgeMs;
  }

  function extractGmailRowInfo(row, nowMs) {
    const senderCandidates = Array.from(row.querySelectorAll(".zF, .yP, [email]"));
    const nonSelfUnread = senderCandidates.find(
      (el) => el.classList.contains("zF") && !/^(?:me|toi)$/.test(foldSimple(el.textContent || ""))
    );
    const nonSelfAny = senderCandidates.find(
      (el) => !/^(?:me|toi)$/.test(foldSimple(el.textContent || ""))
    );
    const senderEl = nonSelfUnread || nonSelfAny || senderCandidates[0] || null;
    const name = senderEl?.textContent?.trim() || "";
    const email = senderEl?.getAttribute("email")?.trim() || "";
    const senderIsSelf = Boolean(senderEl) && !email && /^(?:me|toi)$/.test(foldSimple(name));
    const sender = name && email && name !== email ? name + " <" + email + ">" : name || email || "Gmail";

    const subjectEl = row.querySelector(".bqe, .bog, .y6 span");
    const snippetEl = row.querySelector(".y2");
    const subject = (subjectEl?.textContent || "").trim();
    const snippet = (snippetEl?.textContent || "").replace(/^[\s\u00a0\-–]+/, "").trim();
    const content = [subject, snippet].filter(Boolean).join(" — ").trim();

    const isUnread = row.classList.contains("zE") || Boolean(row.querySelector(".zF"));
    const timestamp = parseGmailTimestamp(row, nowMs, false);
    const rowKey =
      row.getAttribute("data-legacy-thread-id") ||
      row.querySelector("[data-thread-id]")?.getAttribute("data-thread-id") ||
      row.getAttribute("id") ||
      (sender + "|" + subject).slice(0, 120);

    return {
      rowKey,
      sender,
      content,
      isUnread,
      senderIsSelf,
      timestamp,
      badgeTarget: row.querySelector(".a4W, .xY.a4W") || row,
    };
  }

  function scanGmailInbox(force, queue) {
    if (!isGmailIncomingView()) return 0;

    const allRows = Array.from(document.querySelectorAll("tr.zA, [role='main'] tr[role='row']"));
    const visibleRows = allRows.filter((row) => isElementVisible(row));
    const tableHasTimestamps = visibleRows.some((row) => Boolean(row.querySelector("td.xW, .xW")));
    const viewKey = getGmailViewKey();
    const isBaselineScan = !sidebarInitialized || !seenGmailViews.has(viewKey);
    const nowMs = Date.now();
    const maxAgeMs = force ? GMAIL_FORCE_MAX_AGE_MS : GMAIL_AUTO_MAX_AGE_MS;

    let scanned = 0;
    const candidates = [];
    const seenKeyCounts = new Map();

    for (const row of visibleRows) {
      const info = extractGmailRowInfo(row, nowMs);
      const { sender, content, isUnread, senderIsSelf, timestamp, badgeTarget } = info;
      const baseKey = info.rowKey;
      if (senderIsSelf) continue;
      if (!baseKey || !content || content.length < MIN_TEXT_LEN || content.length > MAX_TEXT_LEN) continue;
      if (isUiChromeText(content)) continue;

      const dupCount = seenKeyCounts.get(baseKey) || 0;
      seenKeyCounts.set(baseKey, dupCount + 1);
      const rowKey = dupCount === 0 ? baseKey : baseKey + "#" + dupCount;
      const rowIndex = scanned++;

      const prevContent = gmailLastRow.get(rowKey);
      const isRecent = timestamp.known
        ? isGmailTimestampRecent(timestamp, maxAgeMs, nowMs)
        : !tableHasTimestamps;

      if (!isRecent) {
        gmailLastRow.set(rowKey, content);
        continue;
      }

      if (force) {
        gmailLastRow.set(rowKey, content);
        candidates.push({
          rowKey,
          sender,
          content,
          badgeTarget,
          timestampMs: timestamp.known ? timestamp.ms : 0,
          priority: isUnread ? 0 : 1,
          order: candidates.length,
        });
        continue;
      }

      if (isBaselineScan) {
        gmailLastRow.set(rowKey, content);
        if (isUnread) {
          candidates.push({
            rowKey,
            sender,
            content,
            badgeTarget,
            timestampMs: timestamp.known ? timestamp.ms : 0,
            priority: 0,
            order: candidates.length,
          });
        }
        continue;
      }

      if (prevContent === undefined) {
        gmailLastRow.set(rowKey, content);
        if (rowIndex < MAX_GMAIL_EMAILS && isUnread) {
          candidates.push({
            rowKey,
            sender,
            content,
            badgeTarget,
            timestampMs: timestamp.known ? timestamp.ms : 0,
            priority: 0,
            order: candidates.length,
          });
        }
        continue;
      }

      if (prevContent !== content) {
        gmailLastRow.set(rowKey, content);
        if (isUnread) {
          const local = window.TrustPayHeuristic.analyze(content);
          if (local.score >= ALERT_SCORE_THRESHOLD) injectBadge(badgeTarget, local);
          queueIngest(queue, "gmail", sender, content, local, { isLiveUpdate: true });
        }
      }
    }

    seenGmailViews.add(viewKey);

    if (candidates.length > 0) {
      candidates.sort(
        (a, b) => a.priority - b.priority || b.timestampMs - a.timestampMs || a.order - b.order
      );
      for (const item of candidates.slice(0, MAX_GMAIL_EMAILS)) {
        const local = window.TrustPayHeuristic.analyze(item.content);
        if (local.score >= ALERT_SCORE_THRESHOLD) injectBadge(item.badgeTarget, local);
        queueIngest(queue, "gmail", item.sender, item.content, local, { force });
      }
    }

    return scanned;
  }

  function extractCleanNodeText(node) {
    if (!node) return "";
    if (!node.querySelector?.(".trustpay-guardian-pill")) {
      return (node.innerText || node.textContent || "").trim();
    }
    const clone = node.cloneNode(true);
    for (const pill of clone.querySelectorAll(".trustpay-guardian-pill")) {
      pill.remove();
    }
    return (clone.textContent || "").trim();
  }

  function scanOpenChatNodes(platform, force, queue) {
    const selector = selectorForPlatform(platform);
    if (!selector) return 0;
    const targetPlatform =
      platform === "web" && location.hostname.toLowerCase().includes("facebook") ? "messenger" : platform;
    if (targetPlatform === "gmail" && !isGmailIncomingView()) return 0;

    const rawNodes = Array.from(document.querySelectorAll(selector));
    const nodes = rawNodes.filter(
      (el) =>
        isElementVisible(el) &&
        !el.closest(".trustpay-guardian-pill") &&
        !rawNodes.some((other) => other !== el && other.contains(el))
    );
    let scanned = 0;
    const nowMs = Date.now();
    const gmailOpenMaxAgeMs = force ? GMAIL_FORCE_MAX_AGE_MS : GMAIL_AUTO_MAX_AGE_MS;

    // On initial mount, seed all visible nodes. Afterwards, only process nodes strictly after
    // the bottom-most known bubble (or nodes whose text changed in place), so scrolling up never sends old history.
    let ordered = nodes;
    if (openChatInitialized && !force) {
      let lastKnownIdx = -1;
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (processedNodeText.has(nodes[i])) {
          lastKnownIdx = i;
          break;
        }
      }
      if (lastKnownIdx >= 0) {
        ordered = nodes.filter((n, idx) => idx > lastKnownIdx || processedNodeText.has(n));
      } else {
        ordered = nodes.slice(-MAX_CHAT_THREADS);
      }
    } else if (force) {
      ordered = nodes.slice(-MAX_CHAT_THREADS);
    }

    for (const node of ordered) {
      if (node.closest("[contenteditable='true'], textarea, input, .trustpay-guardian-pill")) continue;

      const text = extractCleanNodeText(node);
      if (text.length < MIN_TEXT_LEN || text.length > MAX_TEXT_LEN || isUiChromeText(text)) continue;

      const prevNodeText = processedNodeText.get(node);
      if (!force && prevNodeText === text) continue;
      processedNodeText.set(node, text);

      if (isOutgoingBubble(node, targetPlatform)) continue;

      if (targetPlatform === "gmail") {
        const msgCard = node.closest(".adn, .gs, [data-message-id]") || node.parentElement;
        const senderEl = msgCard?.querySelector(".gD");
        const senderText = foldSimple(senderEl?.textContent || "");
        const senderEmail = senderEl?.getAttribute("email")?.trim();
        if (senderEl && !senderEmail && (senderText === "me" || senderText === "toi")) {
          continue;
        }
        scanned++;
        const local = window.TrustPayHeuristic.analyze(text);
        if (local.score >= ALERT_SCORE_THRESHOLD) {
          injectBadge(node.parentElement || node, local);
        }
        const sender = detectSender(node, targetPlatform);
        const cardTs = msgCard ? parseGmailTimestamp(msgCard, nowMs, true) : { known: false, ms: 0 };
        if (cardTs.known && !isGmailTimestampRecent(cardTs, gmailOpenMaxAgeMs, nowMs)) {
          seenHashes.add(targetPlatform + ":" + simpleHash(sender + "|" + text));
          continue;
        }
        if (!openChatInitialized && !force && local.score < ALERT_SCORE_THRESHOLD) {
          seenHashes.add(targetPlatform + ":" + simpleHash(sender + "|" + text));
          continue;
        }
        queueIngest(queue, targetPlatform, sender, text, local, {
          force,
          origin: "openChat",
          isLiveUpdate: false,
        });
        continue;
      }

      scanned++;

      const local = window.TrustPayHeuristic.analyze(text);
      if (local.score >= ALERT_SCORE_THRESHOLD) {
        injectBadge(node.parentElement || node, local);
      }

      const sender = detectSender(node, targetPlatform);
      if (!openChatInitialized && !force && local.score < ALERT_SCORE_THRESHOLD) {
        seenHashes.add(targetPlatform + ":" + simpleHash(sender + "|" + text));
        continue;
      }

      queueIngest(queue, targetPlatform, sender, text, local, {
        force,
        origin: "openChat",
        isLiveUpdate: false,
      });
    }

    return scanned;
  }

  async function scanAll(force = false) {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      openChatInitialized = false;
    }
    if ((!autoScanEnabled && !force) || !window.TrustPayHeuristic) {
      return { platform: detectPlatform(), scanned: 0, sent: 0, failed: 0, lastError: null };
    }
    const platform = detectPlatform();
    const queue = [];
    let totalScanned = 0;

    if (platform === "zalo") {
      totalScanned += scanZaloConversations(force, queue);
    }
    if (platform === "messenger") {
      totalScanned += scanMessengerConversations(force, queue);
    }
    if (platform === "gmail") {
      totalScanned += scanGmailInbox(force, queue);
    }
    totalScanned += scanOpenChatNodes(platform, force, queue);

    sidebarInitialized = true;
    openChatInitialized = true;

    const { sent, failed, lastError } = await flushIngestQueue(queue);
    return {
      platform,
      scanned: totalScanned,
      sent,
      failed,
      lastError,
    };
  }

  let debounceTimer = null;
  function scheduleScan(mutations) {
    if (
      Array.isArray(mutations) &&
      mutations.every((m) => m.target?.nodeType === 1 && m.target.closest?.(".trustpay-guardian-pill"))
    ) {
      return;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      void scanAll(false);
    }, SCAN_DEBOUNCE_MS);
  }

  const runtimeMessageListener = (msg, _sender, sendResponse) => {
    if (msg?.type === "FORCE_SCAN_TAB") {
      scanAll(true)
        .then((result) => sendResponse({ ok: true, ...result }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || "Scan error" }));
      return true;
    }
    return false;
  };
  chrome.runtime.onMessage.addListener(runtimeMessageListener);

  const observer = document.body ? new MutationObserver(scheduleScan) : null;
  if (observer && document.body) {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  const initTimerId = setTimeout(() => {
    if (!chrome.runtime?.id) {
      cleanup();
      return;
    }
    void scanAll(false);
  }, 2000);

  const pollTimerId = setInterval(() => {
    if (!chrome.runtime?.id) {
      cleanup();
      return;
    }
    if (document.visibilityState === "visible" || detectPlatform() !== "web") {
      void scanAll(false);
    }
  }, FALLBACK_POLL_MS);

  function cleanup() {
    if (debounceTimer) clearTimeout(debounceTimer);
    clearTimeout(initTimerId);
    clearInterval(pollTimerId);
    if (observer) observer.disconnect();
    try {
      chrome.runtime?.onMessage?.removeListener?.(runtimeMessageListener);
    } catch {
      // Extension context already invalidated.
    }
  }
  window.__trustpayGuardianCleanup = cleanup;
})();
