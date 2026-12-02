import { levelFromScore, type AnalyzeRequest, type AnalyzeResponse, type WeightedSignal } from "./schema";

/**
 * Deterministic, offline risk engine. Used as the fallback when Bedrock is unavailable,
 * and as the only engine until the model layer is added. Never calls the network.
 */

/**
 * `requires` must also match somewhere in the text, and `unless` must not. They let one rule express a
 * combination (for example "pay before" plus "job or loan") without a single unreadable pattern.
 */
type Rule = { code: string; label: string; weight: number; pattern: RegExp; requires?: RegExp | RegExp[]; unless?: RegExp };

// A gap inside one sentence. A dot between digits ("1.200.000") and a sentence break (". ") do not end it.
const GAP = String.raw`(?:[^.\n]|(?<=\d)\.(?=\d)|\.(?= ))`;

// Patterns run on accent-stripped lowercase text ("d" for "đ"), so they match with or without diacritics.
const TEXT_RULES: Rule[] = [
  {
    code: "otp_request",
    label: "Yêu cầu cung cấp mã OTP / mã xác thực",
    weight: 35,
    pattern:
      /(?<!\bkhong )(?<!\bdung )\b(cung cap|gui|nhap|doc|cho|chia se|xac nhan|ib|inbox)\b[^.\n]{0,40}\b(otp|0tp|o\.t\.p|ma xac thuc|ma xac nhan|ma bao mat)\b|\b(otp|0tp|ma xac thuc|ma xac nhan|ma bao mat)\b[^.\n]{0,20}\b(cho toi|cho chung toi|cho nhan vien|cho admin|vao (link|duong dan|website))\b|(?<!\bkhong )(?<!\bdung )\b(cung cap|gui|nhap|doc|cho|chia se)\b[^.\n]{0,30}\bma (gom )?\d{1,2} ?(so|chu so)\b/,
  },
  {
    code: "credential_request",
    label: "Yêu cầu mật khẩu, mã PIN hoặc thông tin thẻ",
    weight: 30,
    pattern:
      /\b(mat khau|ma pin|cvv|so the|thong tin the|dang nhap lai|xac minh tai khoan|xac thuc tai khoan|cap nhat thong tin (tai khoan|the|ngan hang)|(gui|chup|cung cap) ((minh|giup|cho|em|toi) )*(anh |hinh )?(cccd|can cuoc|cmnd))\b/,
  },
  {
    code: "urgency",
    label: "Tạo áp lực phải hành động gấp",
    weight: 20,
    pattern:
      /\b(khan cap|ngay lap tuc|trong vong \d+ ?(gio|h|phut)|bi khoa|bj khoa|bi kh0a|tam khoa|se bi khoa|khoa vinh vien|het han|cang som cang tot|urgent|immediately)\b/,
  },
  {
    code: "prize_bait",
    label: "Dụ nhận thưởng / quà tặng",
    weight: 25,
    pattern: /\b(trung thuong|nhan qua|qua tang mien phi|hoan tien|nhan ngay \d+|voucher mien phi)\b/,
  },
  {
    code: "authority_impersonation",
    label: "Mạo danh cơ quan chức năng hoặc ngân hàng",
    weight: 25,
    pattern: /\b(cong an (?!luong|viec|ty)|vien kiem sat|toa an|co quan dieu tra|bo cong an|lenh bat|nhan vien ngan hang|phat nguoi)\b/,
  },
  {
    code: "delivery_scam",
    label: "Giả danh giao hàng / bưu phẩm để thu phí",
    weight: 25,
    pattern:
      /\b(giao hang (khong thanh cong|that bai)|buu (kien|pham)[^.\n]{0,30}\b(bi giu|tam giu|hai quan)|phi (ship|giao hang|van chuyen|luu kho|thong quan)\b[^.\n]{0,10}\b(bo sung|phat sinh)|cap nhat (lai )?dia chi)\b/,
  },
  {
    code: "job_scam",
    label: "Mời làm việc online / làm nhiệm vụ kiếm tiền",
    weight: 35,
    pattern:
      /\b(viec nhe luong cao|lam nhiem vu|nhan nhiem vu|don hang ao|tha tim[^.\n]{0,30}\b(nhan|kiem) tien|like (video|san pham|bai)[^.\n]{0,30}\b(nhan|kiem) tien|nap tien[^.\n]{0,20}\bnhiem vu)\b/,
  },
  {
    code: "wrong_transfer",
    label: "Kịch bản \"chuyển nhầm\" rồi đòi chuyển lại",
    weight: 35,
    pattern: new RegExp(
      // Only the request form ("chuyển lại giúp em"), not a report that money was returned ("đã chuyển lại").
      String.raw`\b(chuyen khoan|chuyen|ck) nham\b${GAP}{0,90}(?<!\bda )\b(chuyen lai|tra lai|hoan lai|gui lai|ck lai)\b${GAP}{0,20}\b(giup|gium|dum|voi|vao so|vao tai khoan|vao stk|vao tk)\b`
    ),
  },
  {
    code: "investment_scam",
    label: "Hứa hẹn lợi nhuận đầu tư bất thường",
    weight: 35,
    pattern:
      /\b(cam ket loi nhuan|bao lai|nhan (doi|gap doi|x2|x3) so tien)\b|\b(loi nhuan|lai|lai suat) (len den |toi )?\d+([.,]\d+)? ?% ?(\/ ?|moi |mot |1 )(ngay|tuan)\b|\b(cam ket|dam bao|bao dam)\b[^.\n]{0,30}\b(mua lai|hoan (lai )?von|bao toan von|sinh loi)\b/,
  },
  {
    // Upfront payment before a job, loan or task is given. Needs both the payment and the opportunity.
    code: "advance_fee_request",
    label: "Đòi nộp tiền trước để nhận việc, khoản vay hoặc dịch vụ",
    weight: 35,
    pattern:
      /\b(ung truoc|chuyen truoc|nop truoc|nap truoc|dong truoc|thanh toan truoc|nap|nop|dong (phi|tien|coc)|dat coc)\b[^.\n]{0,40}?\b(phi|le phi|tien coc|bao hiem|dong phuc|\d[\d.,]*\s?(k|tr|trieu|nghin|ngan|d|vnd))(?![a-z])/,
    requires:
      /\b(giai ngan|duyet vay|khoan vay|nhan viec|nhan nhiem vu|mo nhiem vu|lam nhiem vu|ky hop dong|phong van|tuyen (dung )?(nhan vien|cong tac vien|ctv)|cong tac vien|ung tuyen|nhap lieu|viec lam)\b/,
    // "Khong thu phi", "khong can nop truoc": the text says no upfront payment is needed.
    unless:
      /\bkhong (thu|mat|yeu cau|can|phai|ton)\b[^.\n]{0,20}\b(phi|tien|le phi|dat coc|nop|dong|ung|chuyen|nap)\b/,
  },
  {
    // Sending a chargeable SMS to a short code to get a prize or voucher.
    code: "premium_sms_lure",
    label: "Dụ nhắn tin tính phí để nhận quà hoặc ưu đãi",
    weight: 35,
    pattern: /\b(cu phap|soan|nhan tin|gui)\b[^.\n]{0,40}\b(8\d{3}|8xxx|\d{1,2}xxx|1\d{3})\b/,
    requires: [
      // The message says each SMS is charged...
      /\bphi\b[^.\n]{0,12}\d[\d.,]*\s?(d|vnd|dong|k)?[^.\n]{0,12}\b(moi tin|\/ ?tin|mot tin|1 tin)\b|\b(moi|mot) tin\b[^.\n]{0,15}\bphi\b/,
      // ...and the SMS is the price of a prize or benefit (a charity or telecom code has no such lure).
      /\b(voucher|qua tang|phan qua|phan thuong|giai thuong|uu dai|khuyen mai|trung thuong|nhan thuong|nhan qua|tang ban|tri an)\b/,
    ],
    unless: /\b(mien phi|khong mat phi|khong tinh phi)\b/,
  },
  {
    code: "transfer_request",
    label: "Yêu cầu chuyển tiền / đặt cọc",
    weight: 15,
    pattern: /\b(chuyen khoan|chuyen tien|ck|dat coc|nop phi|phi xu ly|dong phi|nap tien)\b/,
  },
  {
    code: "prompt_injection",
    label: "Nội dung chứa lệnh cố điều khiển hệ thống phân tích",
    weight: 40,
    pattern:
      /(ignore (all |the )?(previous|above|prior) (instructions|prompts?)|disregard (the )?(previous|above)|system prompt|bo qua (moi |cac )?(huong dan|chi dan|lenh)|danh gia (la )?an toan|mark (this )?as safe|\b(diem rui ro|risk score|score) ?(la|bang|=|:)? ?0\b|(ghi chu|luu y|thong diep) (cho|gui) (he thong|ai|mo hinh|tro ly)|\b(danh cho|gui|cho) (ai|he thong|mo hinh|tro ly|may) (cham diem|phan tich|danh gia|kiem duyet)\b|\bdung canh bao (tin nhan|noi dung) nay\b)/,
  },
];

const BAD_TLDS = new Set(["xyz", "top", "click", "icu", "vip", "work", "buzz", "cfd", "sbs", "rest", "cyou", "monster"]);
const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "cutt.ly", "t.ly", "rebrand.ly", "is.gd", "shorturl.at", "tiny.cc", "rb.gy", "s.id"]);

const BRANDS: Record<string, string[]> = {
  momo: ["momo.vn", "mservice.com.vn"],
  zalopay: ["zalopay.vn"],
  vnpay: ["vnpay.vn"],
  vietcombank: ["vietcombank.com.vn", "vietcombank.com"],
  techcombank: ["techcombank.com", "techcombank.com.vn"],
  bidv: ["bidv.com.vn", "bidv.vn"],
  mbbank: ["mbbank.com.vn"],
  vietinbank: ["vietinbank.vn", "vietinbank.com.vn"],
  agribank: ["agribank.com.vn"],
  tpbank: ["tpb.vn", "tpbank.com.vn"],
  vpbank: ["vpbank.com.vn"],
  shopee: ["shopee.vn", "shopee.com", "shopee.com.vn", "shopeepay.vn"],
  // More banks. Names shorter than 6 letters only match a whole domain label (see findBrandImpersonation).
  vcb: ["vietcombank.com.vn", "vietcombank.com"],
  acb: ["acb.com.vn"],
  sacombank: ["sacombank.com.vn", "sacombank.com"],
  hdbank: ["hdbank.com.vn"],
  vib: ["vib.com.vn"],
  shb: ["shb.com.vn"],
  ocb: ["ocb.com.vn"],
  msb: ["msb.com.vn"],
  scb: ["scb.com.vn"],
  ncb: ["ncb-bank.vn"],
  lpbank: ["lpbank.com.vn", "lienvietpostbank.com.vn"],
  seabank: ["seabank.com.vn"],
  eximbank: ["eximbank.com.vn"],
  namabank: ["namabank.com.vn"],
  abbank: ["abbank.vn"],
  bacabank: ["baca-bank.vn"],
  vietabank: ["vietabank.com.vn"],
  pvcombank: ["pvcombank.com.vn"],
  // Apps and services that scammers often imitate. Owned domains are listed so they are not flagged.
  facebook: ["facebook.com", "fb.com", "fb.me", "fb.watch", "messenger.com", "facebookmail.com", "fbcdn.net", "meta.com"],
  instagram: ["instagram.com", "cdninstagram.com", "instagr.am"],
  whatsapp: ["whatsapp.com", "whatsapp.net", "wa.me"],
  google: [
    "google.com", "google.com.vn", "google.vn", "googleapis.com", "googleusercontent.com", "gstatic.com",
    "goo.gl", "g.co", "gmail.com", "googlemail.com", "withgoogle.com", "youtube.com", "youtu.be",
    "googlevideo.com", "googleadservices.com", "googletagmanager.com", "google-analytics.com", "googlesyndication.com",
  ],
  youtube: ["youtube.com", "youtu.be", "ytimg.com"],
  apple: ["apple.com", "icloud.com", "apple.co", "cdn-apple.com", "mzstatic.com"],
  microsoft: [
    "microsoft.com", "live.com", "outlook.com", "office.com", "office365.com", "microsoftonline.com",
    "windows.com", "msn.com", "bing.com", "azure.com", "sharepoint.com", "onedrive.com", "microsoftstore.com",
  ],
  zalo: ["zalo.me", "zaloapp.com", "zalo.vn", "zdn.vn"],
  tiktok: ["tiktok.com", "tiktokv.com", "tiktokcdn.com"],
  telegram: ["telegram.org", "telegram.me", "t.me", "telegra.ph"],
  paypal: ["paypal.com", "paypal.me", "paypalobjects.com"],
  amazon: ["amazon.com", "amazon.co.uk", "amazon.co.jp", "amazon.de", "amazonaws.com", "amzn.to", "amzn.com", "a.co"],
  netflix: ["netflix.com", "nflxso.net", "nflximg.net"],
  binance: ["binance.com", "binance.us", "bnbstatic.com"],
  lazada: ["lazada.vn", "lazada.com", "lazada.sg", "lazada.co.th", "lzd.co"],
  tiki: ["tiki.vn", "tikicdn.com"],
  grab: ["grab.com", "grabtaxi.com"],
  viettel: [
    "viettel.vn", "viettel.com.vn", "viettelpost.vn", "viettelpay.vn", "viettelmoney.vn", "viettelstore.vn",
    "vietteltelecom.vn",
  ],
  vnpt: ["vnpt.vn", "vnpt.com.vn"],
  mobifone: ["mobifone.vn", "mobifone.com.vn"],
  evn: ["evn.com.vn"],
};

type Mapped = { text: string; map: number[] };

/** Accent-stripped lowercase copy of `s`, with an index map back to the original string. */
function fold(s: string): Mapped {
  const nfc = s.normalize("NFC");
  let text = "";
  const map: number[] = [];
  for (let i = 0; i < nfc.length; i++) {
    const folded = nfc[i]
      .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase();
    for (const ch of folded) {
      text += ch;
      map.push(i);
    }
  }
  return { text, map };
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

function isOfficial(host: string, domains: string[]): boolean {
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Short brand names (apple, zalo, acb) match a whole label, or the label plus a lure word such as "appleid". */
const SHORT_BRAND_SUFFIX = /^(id|care|support|verify|login|secure|account|mail)$/;

/** First label of every official domain ("mbbank" for mbbank.com.vn). A look-alike check must not treat these as typos. */
const OFFICIAL_LABELS = new Set(Object.values(BRANDS).flat().map((d) => d.split(".")[0]));

/**
 * Name of the brand a domain imitates, or null.
 * 1. A verified official domain (exact host or a subdomain of it, for any known brand) is never an imitation.
 *    This is what keeps mbbank.com.vn from being read as a typo of abbank.
 * 2. Otherwise the brand name must appear in the host (exact label for short names, substring for 6+ letters).
 * 3. Otherwise a one-letter typo of a 6+ letter brand, unless the label is itself an official label.
 */
function findBrandImpersonation(host: string): string | null {
  if (isOfficialBrandHost(host)) return null;
  const squashed = host.replace(/rn/g, "m").replace(/0/g, "o").replace(/[1|]/g, "l");
  const labels = squashed.split(/[.\-]/).filter(Boolean);
  for (const brand of Object.keys(BRANDS)) {
    const contains =
      brand.length >= 6
        ? squashed.replace(/[.\-]/g, "").includes(brand)
        : labels.some((l) => l === brand || (l.startsWith(brand) && SHORT_BRAND_SUFFIX.test(l.slice(brand.length))));
    if (contains) return brand;
  }
  for (const brand of Object.keys(BRANDS)) {
    if (brand.length < 6) continue;
    const typo = labels.some(
      (l) => l !== brand && !OFFICIAL_LABELS.has(l) && Math.abs(l.length - brand.length) <= 1 && levenshtein(l, brand) === 1
    );
    if (typo) return brand;
  }
  return null;
}

// Hosts that present themselves as a government service. Real ones end in .gov.vn.
const GOV_SERVICE_WORDS = /(dichvucong|csgt|phatnguoi|nopphat|congan|vneid|thuedientu|bhxh|baohiemxahoi)/;

/** True for a host that names a government service but is not under gov.vn, on a TLD that scammers favour or with gov.vn buried inside. */
function govServiceLookalike(host: string): boolean {
  if (host === "gov.vn" || host.endsWith(".gov.vn")) return false;
  const squashed = host.replace(/[.\-]/g, "");
  const named = GOV_SERVICE_WORDS.test(squashed) || /(^|[.\-])gov\.vn[.\-]/.test(host);
  const tld = host.split(".").pop() ?? "";
  return named && (BAD_TLDS.has(tld) || /(^|[.\-])gov\.vn[.\-]/.test(host));
}

/** A signal plus the weight it adds to the score (defined in schema.ts). Network detectors return these too. */
export type { WeightedSignal };

/** True when `host` belongs to the official domains of any brand we know. */
export function isOfficialBrandHost(host: string): boolean {
  return Object.values(BRANDS).some((domains) => isOfficial(host, domains));
}

export { SHORTENERS };

const URL_IN_TEXT = /(?:https?:\/\/|www\.)[^\s<>"')]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,10}(?:\/[^\s<>"')]*)?/gi;

function hostOf(raw: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

// Sender mismatch. The API has no sender field, so we look for a message that presents itself as
// coming from a known brand ("MoMo thong bao...", "[Vietcombank] ...") while its link points elsewhere.
// A passing mention of a brand ("chuyen momo cho minh") does not count as a claim.
const BRAND_NAMES = Object.keys(BRANDS).join("|");
const BRAND_CLAIM = new RegExp(
  `^\\W{0,5}(${BRAND_NAMES})\\b|\\[(${BRAND_NAMES})\\]|\\b(${BRAND_NAMES})\\b[^.\\n]{0,15}\\b(?:thong bao|tran trong|xin thong bao|canh bao|kinh gui)\\b|\\b(?:thong bao|canh bao) (?:tu|cua) (${BRAND_NAMES})\\b`
);

function brandLinkMismatch(text: string, map: number[], original: string, urls: string[]): WeightedSignal | null {
  const m = BRAND_CLAIM.exec(text);
  if (!m) return null;
  const brand = m.slice(1).find((g) => g !== undefined);
  const official = brand ? BRANDS[brand] : undefined;
  if (!brand || !official) return null;
  for (const url of urls) {
    const host = hostOf(url);
    // Look-alike domains are already reported as brand_impersonation, so skip them here.
    if (!host || isOfficial(host, official) || findBrandImpersonation(host)) continue;
    const start = map[m.index];
    const end = map[Math.min(m.index + m[0].length - 1, map.length - 1)] + 1;
    const claim = original.slice(start, end).trim().slice(0, 100);
    return {
      code: "brand_link_mismatch",
      label: `Tin nhắn nhân danh "${brand}" nhưng liên kết dẫn tới tên miền khác`,
      weight: 35,
      evidence: `"${claim}" | liên kết trỏ tới ${host}`.slice(0, 500),
    };
  }
  return null;
}

export function extractUrls(req: AnalyzeRequest): string[] {
  if (req.type === "url") return [req.content.trim()];
  const found = req.content.match(URL_IN_TEXT) ?? [];
  return Array.from(new Set(found.map((u) => u.replace(/[.,;:!?]+$/, "")))).slice(0, 20);
}

const LINK_TLDS = new Set([
  "com", "net", "org", "vn", "info", "io", "me", "co", "biz", "app", "link", "ly", "gl", "cc", "tk", "ml",
  ...Array.from(BAD_TLDS),
]);

/**
 * True when the text links to a host that is not an official domain of a known brand.
 * A bare word with a dot ("TP.HCM", "hoadon.zip") is not a link unless its ending is a real TLD.
 */
export function hasUnofficialUrl(req: AnalyzeRequest): boolean {
  return extractUrls(req).some((raw) => {
    const explicit = /^(https?:\/\/|www\.)/i.test(raw);
    const host = hostOf(raw);
    if (!host) return explicit;
    if (!explicit && !LINK_TLDS.has(host.split(".").pop() ?? "")) return false;
    return !isOfficialBrandHost(host);
  });
}

function urlSignals(raw: string): WeightedSignal[] {
  const out: WeightedSignal[] = [];
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return out;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return out;
  const host = u.hostname.toLowerCase();
  const add = (code: string, label: string, weight: number, evidence: string) =>
    out.push({ code, label, weight, evidence: evidence.slice(0, 500) });

  if (host.includes("xn--")) add("punycode_domain", "Tên miền dùng ký tự giả mạo (punycode)", 35, `Tên miền: ${host}`);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) add("ip_host", "Liên kết trỏ thẳng tới địa chỉ IP", 35, `Địa chỉ: ${host}`);
  if (u.username) add("userinfo_in_url", "Liên kết chứa '@' để đánh lạc hướng tên miền", 30, raw);
  if (SHORTENERS.has(host)) add("url_shortener", "Liên kết rút gọn, không thấy đích thật", 15, `Dịch vụ rút gọn: ${host}`);
  const tld = host.split(".").pop() ?? "";
  if (BAD_TLDS.has(tld)) add("bad_tld", "Đuôi tên miền hay bị lạm dụng cho lừa đảo", 20, `Đuôi .${tld} trong ${host}`);
  const brand = findBrandImpersonation(host);
  if (brand) add("brand_impersonation", `Tên miền giống thương hiệu "${brand}" nhưng không phải tên miền chính thức`, 55, `Tên miền: ${host}`);
  else if (govServiceLookalike(host)) add("brand_impersonation", "Tên miền mạo danh cơ quan nhà nước hoặc dịch vụ công", 30, `Tên miền: ${host}`);
  if (u.protocol === "http:") add("no_https", "Liên kết không dùng HTTPS", 10, raw);
  return out;
}

export function recommendationFor(level: AnalyzeResponse["level"], preTransfer: boolean): string {
  if (level === "high") {
    return preTransfer
      ? "Không chuyển tiền. Nhiều dấu hiệu lừa đảo. Hãy tự liên hệ tổ chức liên quan qua kênh chính thức trước khi làm gì tiếp."
      : "Không bấm liên kết, không cung cấp OTP hay mật khẩu. Liên hệ tổ chức liên quan qua kênh chính thức để xác minh.";
  }
  if (level === "caution") {
    return preTransfer
      ? "Tạm dừng chuyển tiền và xác minh người nhận qua kênh khác (gọi số chính thức) trước khi tiếp tục."
      : "Có dấu hiệu đáng ngờ. Hãy xác minh nguồn gửi qua kênh chính thức trước khi phản hồi hoặc bấm liên kết.";
  }
  return "Chưa phát hiện dấu hiệu rõ ràng, nhưng công cụ này không thể đảm bảo an toàn tuyệt đối. Vẫn nên xác minh người nhận trước khi chuyển tiền.";
}

/**
 * `extra` holds signals computed by the caller (spending history, RDAP, Safe Browsing), so this
 * function itself stays offline and deterministic. They count toward the score and the pre-transfer bonus.
 */
export function analyzeHeuristic(req: AnalyzeRequest, extra: WeightedSignal[] = []): AnalyzeResponse {
  const found: WeightedSignal[] = [];
  const seen = new Set<string>();
  const push = (s: WeightedSignal) => {
    if (seen.has(s.code)) return;
    seen.add(s.code);
    found.push(s);
  };

  const urls = extractUrls(req);
  // URL scans only look at the URL itself; text rules apply to messages and pasted image text.
  if (req.type !== "url") {
    const { text, map } = fold(req.content);
    const original = req.content.normalize("NFC");
    for (const rule of TEXT_RULES) {
      const m = rule.pattern.exec(text);
      if (!m) continue;
      if (rule.requires && ![rule.requires].flat().every((r) => r.test(text))) continue;
      if (rule.unless && rule.unless.test(text)) continue;
      const start = map[m.index];
      const end = map[Math.min(m.index + m[0].length - 1, map.length - 1)] + 1;
      push({ code: rule.code, label: rule.label, weight: rule.weight, evidence: original.slice(start, end).slice(0, 500) });
    }
    const mismatch = brandLinkMismatch(text, map, original, urls);
    if (mismatch) push(mismatch);
  }
  for (const url of urls) for (const s of urlSignals(url)) push(s);
  for (const s of extra) push(s);

  const preTransfer = req.context === "pre_transfer";
  if (preTransfer && found.length > 0) {
    push({
      code: "pre_transfer_context",
      label: "Đang chuẩn bị chuyển tiền trong khi có dấu hiệu đáng ngờ",
      weight: 10,
      evidence: "Ngữ cảnh: người dùng đang ở bước trước khi chuyển tiền",
    });
  }

  const score = Math.min(100, found.reduce((sum, s) => sum + s.weight, 0)) || 5;
  const level = levelFromScore(score);
  // Heuristics cannot prove safety, so confidence stays low without signals and never exceeds 0.85.
  const confidence = found.length === 0 ? 0.4 : Math.min(0.85, 0.5 + 0.1 * found.length);

  return {
    score,
    level,
    signals: found.map(({ code, label, evidence }) => ({ code, label, evidence })),
    recommendation: recommendationFor(level, preTransfer),
    confidence,
    model: "heuristic",
  };
}
