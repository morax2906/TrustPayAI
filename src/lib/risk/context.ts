/**
 * Cheap, deterministic context features of a message. They never decide a verdict. The router uses them to
 * pick a path, and the decision policy uses `unnegatedRequest` as a hard stop before any downgrade.
 * All patterns run on accent-stripped lowercase text, like the rules in heuristic.ts.
 */

/** Same folding as heuristic.ts: NFC, no zero-width characters, no accents, "d" for "đ", lowercase. */
export function foldText(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
}

export type ContextFlags = {
  /** Wording of a warning, an anti-scam notice, education, or a victim telling a story. */
  warning: boolean;
  /**
   * Some clause asks the reader to send a code, credentials or money, or to install something, and that clause
   * is neither negated ("không bao giờ yêu cầu...") nor reported ("đối tượng giả danh yêu cầu...").
   */
  unnegatedRequest: boolean;
  /** Asks for a code without the word OTP, for example "mã gồm 6 số". */
  indirectCodeHint: boolean;
  /** Money, a way to pay or move to another channel, and an offer, all in one text. Used when no rule fired. */
  semanticSuspect: boolean;
};

const WARNING =
  /\b(canh bao|khuyen cao|luu y|khong bao gio|tuyet doi khong|can than|canh giac|phong tranh|bi lua|da bi lua|nan nhan|thu doan|nhieu doi tuong|gia danh|mao danh|hoi thao|rui ro|nhac nho|dung (cung cap|chia se|bam|gui|chuyen|nhap)|khong (cung cap|chia se|chuyen))\b/;

const INDIRECT_CODE =
  /\bma\b[^.\n]{0,12}\b(gom )?\d ?(so|chu so)\b|\bma (vua|da) (gui|nhan)\b|\bma (xac nhan|xac thuc|dang nhap|kich hoat)\b/;

const AMOUNT = /\d[\d.,]*\s?(k|tr|trieu|nghin|ngan|d|vnd|dong|%)(?![a-z])/;
const PAY_ACTION =
  /\b(ung truoc|chuyen truoc|nap|nop|dong phi|dong tien|dong coc|dat coc|coc|phi (bao hiem|xu ly|giai ngan|dong phuc)|chuyen (khoan|tien)|ck|thanh toan truoc)\b/;
const CHANNEL_PIVOT = /\b(zalo|telegram|inbox|nhom kin|cu phap|nhan tin|soan tin|8\d{3}|8xxx)\b/;
const OFFER =
  /\b(tuyen|luong|viec|hoa hong|lai|loi nhuan|cam ket|gap doi|nhan doi|voucher|qua tang|trung|duoc duyet|vay|giai ngan|uu dai|hoan tien|tri an|thu nhap|kiem tien)\b/;

// A request aimed at the reader. Applied to one clause at a time.
const REQUESTS: readonly RegExp[] = [
  /\b(cung cap|gui|nhap|doc|cho|chia se|xac nhan|ib|inbox|cap nhat)\b.{0,40}?\b(otp|0tp|ma xac thuc|ma xac nhan|ma bao mat|ma pin|mat khau|cvv|so the|thong tin the|cccd|cmnd|can cuoc|ma (gom )?\d{1,2} ?(so|chu so))\b/,
  /\b(chuyen khoan|chuyen tien|chuyen truoc|chuyen lai|hoan lai|ck|nop phi|nop tien|dong phi|dong tien|dat coc|nap tien|ung truoc)\b/,
  /\b(cai (dat )?(ung dung|app|phan mem)|tai (ve )?(ung dung|app|phan mem))\b/,
  /\b(bam|nhap|truy cap|click|mo)\b.{0,15}?\b(link|duong dan|lien ket)\b/,
];

// Negation attached to the verb: a negation word followed by at most 5 words before the request starts.
// "dung" alone is also the folded form of "dùng" and "đúng", so it only counts right before the verb ("đừng gửi OTP").
const NEGATION =
  /\b(khong bao gio|chua bao gio|tuyet doi khong|khong duoc|khong nen|khong can|khong the|khong(?! (sao|co|phai|biet)))\b(?:\s+\S+){0,5}\s*$|\bdung\s*$/;

// The clause talks about what someone else asks, or about a past event, rather than asking the reader.
const REPORTED =
  /\b(doi tuong|ke gian|ke lua dao|ke xau|thu doan|gia danh|mao danh|tu xung|bi lua|da bi lua|nan nhan|neu ai|khi ai|neu co ai|co nguoi|nhieu nguoi|goi dien yeu cau|yeu cau (khach hang|nguoi dung|nguoi dan)|(ai do|nguoi la|nguoi ta)\b.{0,20}?\b(nho|bao|yeu cau|doi|hoi|xin))\b/;

/**
 * Splits at sentence ends, colons and commas, and at words that turn the sentence around or start a new
 * statement ("nhưng", "thì", "nên", "rồi"), so a negation or a "he was scammed" marker cannot leak across them.
 */
function clauses(folded: string): string[] {
  return folded
    .split(/(?<!\d)\.|\.(?!\d)|[!?\n;,:]|\b(?:nhung|tuy nhien|tuy vay|con neu|song|thi|nen|roi)\b/)
    .map((c) => c.trim())
    .filter(Boolean);
}

function hasUnnegatedRequest(folded: string): boolean {
  for (const clause of clauses(folded)) {
    for (const re of REQUESTS) {
      const all = new RegExp(re.source, "g");
      for (let m = all.exec(clause); m !== null; m = all.exec(clause)) {
        const before = clause.slice(0, m.index);
        if (REPORTED.test(before) || REPORTED.test(m[0])) continue;
        if (NEGATION.test(before)) continue;
        return true;
      }
    }
  }
  return false;
}

export function extractContext(content: string): ContextFlags {
  const t = foldText(content);
  return {
    warning: WARNING.test(t),
    unnegatedRequest: hasUnnegatedRequest(t),
    indirectCodeHint: INDIRECT_CODE.test(t),
    semanticSuspect: AMOUNT.test(t) && (PAY_ACTION.test(t) || CHANNEL_PIVOT.test(t)) && OFFER.test(t),
  };
}
