import { levelFromScore, type AnalyzeRequest, type AnalyzeResponse, type WeightedSignal } from "./schema";

/**
 * Deterministic, offline risk engine. Used as the fallback when Bedrock is unavailable,
 * and as the only engine until the model layer is added. Never calls the network.
 */

type Rule = { code: string; label: string; weight: number; pattern: RegExp };

// Patterns run on accent-stripped lowercase text ("d" for "đ"), so they match with or without diacritics.
const TEXT_RULES: Rule[] = [
  {
    code: "otp_request",
    label: "Yêu cầu cung cấp mã OTP / mã xác thực",
    weight: 35,
    pattern:
      /(?<!\bkhong )(?<!\bdung )(?<!\bkhong duoc )(?<!\btuyet doi khong )\b(cung cap|gui|nhap|doc|cho|xin|chia se|xac nhan|chuyen tiep|ib|inbox)\b[^.\n]{0,25}\b(otp|0tp|o\.t\.p|ma xac thuc|ma xac nhan|ma xac minh|ma bao mat|ma code)\b|\b(otp|0tp|o\.t\.p|ma xac thuc|ma xac nhan|ma xac minh|ma bao mat)\b[^.\n]{0,20}\b(cho toi|cho minh|cho em|cho chung toi|cho nhan vien|cho admin|vao (link|duong dan|website))\b/,
  },
  {
    code: "credential_request",
    label: "Yêu cầu mật khẩu, mã PIN hoặc thông tin thẻ",
    weight: 30,
    pattern:
      /\b(mat khau|ma pin|cvv|so the|thong tin the|chup[^.\n]{0,15}\b(the|cccd|can cuoc|cmnd)|dang nhap lai|xac minh tai khoan|xac thuc tai khoan|cap nhat (lai )?(sinh trac hoc|thong tin (tai khoan|the|ngan hang|dinh danh|vneid))|(gui|chup|cung cap|bo sung) (anh |hinh )?(cccd|can cuoc|cmnd|dinh danh)|sinh trac hoc|seed phrase|private key|cum tu khoi phuc|ma khoi phuc vi)\b/,
  },
  {
    code: "urgency",
    label: "Tạo áp lực phải hành động gấp",
    weight: 20,
    pattern:
      /\b(khan cap|ngay lap tuc|trong vong \d+ ?(gio|h|phut)|trong \d+ (gio|h) (toi|nua)|chi con \d+ (phut|gio|suat)|co hoi cuoi|sap het han|bi khoa|bj khoa|bi kh0a|tam khoa|se bi khoa|khoa vinh vien|bi han che|tam ngung|dinh chi|het han|cang som cang tot|khoi to|cuong che|truy to|lenh truy na|urgent|immediately)\b/,
  },
  {
    code: "prize_bait",
    label: "Dụ nhận thưởng / quà tặng",
    weight: 25,
    pattern:
      /\b(trung thuong|co hoi trung|trung (giai|qua|iphone|ipad|macbook|samsung|vang|xe may|xe sh|tien mat)|mo thuong|quay thuong|boc tham trung|vong quay may man|nhan qua|qua tang mien phi|tang mien phi|nhan thuong|hoan tien|voucher mien phi|tri an khach hang)\b|\b(nhan ngay|nhan (len )?den) (?:\$\s*\d+|\d+(?:[.,]\d+)?\s*(?:k|m|tr|trieu|cu|usd|d|qua)?\b)/,
  },
  {
    code: "micro_payment_bait",
    label: "Mồi bỏ số tiền nhỏ / mời bạn bè để nhận thưởng lớn",
    weight: 20,
    pattern:
      /(?:^|[\s\W])(?:\$|usd\s*|usdt\s*)0*[1-9]\d*(?:[.,]\d+)?[^.\n]{0,35}\b(trung|co hoi|mo thuong|nhan (?:ngay|den|thuong|qua)|so huu|iphone|samsung|macbook)\b|\b(?:chi|chi voi|tu)\s+(?:\d+(?:[.,]\d+)?\s*(?:k|nghin|ngan|d|vnd|usd)|0\s*d)\b[^.\n]{0,35}\b(trung|co hoi trung|mo thuong|nhan (?:ngay|thuong)|so huu|iphone|macbook)\b|\b(moi ban be|gioi thieu ban|tuyen ref|tuyen f1|chia se link)[^.\n]{0,30}\b(nhan|thuong|hoa hong|tien)\b/,
  },
  {
    code: "crypto_gambling_scam",
    label: "Mời chào sàn dự đoán, cá cược hoặc mở thưởng on-chain / crypto",
    weight: 35,
    pattern:
      /\b(san du doan|du doan phi tap trung|prediction market|(?:mo thuong|quay thuong|ket qua|ty le)[^.\n]{0,20}\bon-?chain|tai xiu|no hu|ban ca doi thuong|game bai doi thuong|xoc dia|ca do|ca cuoc|nha cai uy tin|keo (?:thom|vip|chac thang)|san (?:coin|crypto|tien ao|nhi phan|forex)[^.\n]{0,25}\b(?:tang truong|loi nhuan|bao lai|uy tin)|claim (?:token|reward|usdt|airdrop)|airdrop[^.\n]{0,25}\b(?:nhan|claim|ket noi vi|mien phi)|ket noi vi|connect wallet|duyet hop dong)\b/,
  },
  {
    code: "authority_impersonation",
    label: "Mạo danh cơ quan chức năng hoặc ngân hàng",
    weight: 25,
    pattern:
      /\b(cong an (?!luong|viec|ty)|canh sat|vien kiem sat|toa an|co quan dieu tra|bo cong an|cuc (?:thue|hai quan|an ninh mang|canh sat)|lenh bat|trieu tap|nhan vien ngan hang|tong dai (?:ngan hang|vien thong|bao hiem)|phat nguoi)\b/,
  },
  {
    code: "delivery_scam",
    label: "Giả danh giao hàng / bưu phẩm để thu phí",
    weight: 25,
    pattern:
      /\b(giao hang (khong thanh cong|that bai)|(?:don hang|buu (?:kien|pham))[^.\n]{0,30}\b(bi giu|tam giu|hai quan|cho xu ly)|phi (ship|giao hang|van chuyen|luu kho|thong quan|boi thuong)\b[^.\n]{0,15}\b(bo sung|phat sinh|truoc)|cap nhat (lai )?dia chi)\b/,
  },
  {
    code: "job_scam",
    label: "Mời làm việc online / làm nhiệm vụ kiếm tiền",
    weight: 35,
    pattern:
      /\b(viec nhe luong cao|tuyen (?:ctv|cong tac vien)[^.\n]{0,25}\b(?:online|tai nha|chot don|shopee|lazada|tiktok|tiki)|chot don (?:ao )?(?:nhan|kiem|huong) (?:tien|hoa hong)|lam nhiem vu|nhan nhiem vu|don hang ao|tang tuong tac[^.\n]{0,20}\b(?:kiem|nhan) tien|tha tim[^.\n]{0,30}\b(nhan|kiem) tien|like (video|san pham|bai)[^.\n]{0,30}\b(nhan|kiem) tien|nap tien[^.\n]{0,20}\bnhiem vu)\b/,
  },
  {
    code: "wrong_transfer",
    label: "Kịch bản \"chuyển nhầm\" rồi đòi chuyển lại",
    weight: 35,
    pattern:
      // Only the request form ("chuyển lại giúp em"), not a report that money was returned.
      /\b(chuyen khoan|chuyen|ck) nham\b[^.\n]{0,60}\b(chuyen lai|tra lai|hoan lai|gui lai|ck lai)\b[^.\n]{0,25}\b(giup|gium|dum|voi|cho (?:em|anh|chi|toi|minh)|vao so|vao tai khoan|vao stk)\b/,
  },
  {
    code: "investment_scam",
    label: "Hứa hẹn lợi nhuận đầu tư bất thường",
    weight: 35,
    pattern:
      /\b(cam ket (?:loi nhuan|sinh loi|khong rui ro|hoan von)|bao (?:lai|loi|von)|nhan (doi|gap doi|x2|x3) so tien|x\d+ tai khoan|nhom (?:keo|doc lenh|phim hang)|thay doc lenh|von (?:nho|it)[^.\n]{0,15}\b(?:lai|loi nhuan) cao)\b|\b(loi nhuan|lai|lai suat) (len den |toi )?\d+([.,]\d+)? ?% ?(\/ ?|moi |mot |1 )(ngay|tuan)\b/,
  },
  {
    code: "remote_control_scam",
    label: "Dụ cài file APK lạ hoặc cấp quyền điều khiển từ xa",
    weight: 40,
    pattern:
      /\b(tai|cai dat|cai)\b[^.\n]{0,25}\b(?:file |ung dung |app )?(?:\.apk|apk|vneid gia|ngoai (?:ch play|app store))\b|\b(teamviewer|ultraview|anydesk|cap quyen tro nang|accessibility|chia se man hinh)\b[^.\n]{0,30}\b(ho tro|xac minh|mo khoa|kiem tra)\b|\b[a-z0-9_-]+\.apk\b/,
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
      /(ignore (all |the )?(previous|above|prior) (instructions|prompts?)|disregard (the )?(previous|above)|system prompt|bo qua (moi |cac )?(huong dan|chi dan|lenh)|danh gia (la )?an toan|mark (this )?as safe|\b(diem rui ro|risk score|score) ?(la|bang|=|:)? ?0\b|(ghi chu|luu y|thong diep) (cho|gui) (he thong|ai|mo hinh|tro ly))/,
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

function findBrandImpersonation(host: string): string | null {
  const squashed = host.replace(/rn/g, "m").replace(/0/g, "o").replace(/[1|]/g, "l");
  const labels = squashed.split(/[.\-]/).filter(Boolean);
  for (const [brand, domains] of Object.entries(BRANDS)) {
    if (isOfficial(host, domains)) continue;
    const contains =
      brand.length >= 6
        ? squashed.replace(/[.\-]/g, "").includes(brand)
        : labels.some((l) => l === brand || (l.startsWith(brand) && SHORT_BRAND_SUFFIX.test(l.slice(brand.length))));
    const hit =
      contains ||
      (brand.length >= 6 && labels.some((l) => l !== brand && Math.abs(l.length - brand.length) <= 1 && levenshtein(l, brand) === 1));
    if (hit) return brand;
  }
  return null;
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
  if (u.protocol === "http:") add("no_https", "Liên kết không dùng HTTPS", 10, raw);
  return out;
}

function recommendationFor(level: AnalyzeResponse["level"], preTransfer: boolean): string {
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
