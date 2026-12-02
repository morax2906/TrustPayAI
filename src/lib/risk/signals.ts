/**
 * Classes of risk signals. Routing and the downgrade policy depend on them, so they live in one place.
 * Unknown codes (for example new ones added later) belong to no class and are never treated as safe to downgrade.
 */

/** Verified, structural evidence: exact checks against known facts, or answers from external lookups. */
export const HARD_SIGNALS: ReadonlySet<string> = new Set([
  "punycode_domain",
  "ip_host",
  "userinfo_in_url",
  "brand_link_mismatch", // exact comparison with the brand's official domain list
  "safe_browsing_match", // Google Safe Browsing answer (network.ts)
  "new_domain", // RDAP registration date (network.ts)
]);

/**
 * URL findings from pattern matching. They count toward the score but are not verified evidence:
 * `brand_impersonation` includes fuzzy name matching.
 */
export const URL_PATTERN_SIGNALS: ReadonlySet<string> = new Set([
  "brand_impersonation",
  "bad_tld",
  "no_https",
  "url_shortener",
]);

/** Security flag about the analysis itself, not evidence of financial fraud. */
export const AI_SECURITY_SIGNALS: ReadonlySet<string> = new Set(["prompt_injection"]);

/**
 * Wording-based signals. Only these may be overruled by a validated benign reading (warning, victim story,
 * education, routine notice). The same words appear in legitimate anti-scam messages.
 */
export const LEXICAL_SOFT_SIGNALS: ReadonlySet<string> = new Set([
  "otp_request",
  "credential_request",
  "urgency",
  "prize_bait",
  "authority_impersonation",
  "delivery_scam",
  "job_scam",
  "wrong_transfer",
  "investment_scam",
  "transfer_request",
  "advance_fee_request",
  "premium_sms_lure",
]);

/** Codes the model may attach to a quote. A subset of what heuristic.ts can emit from text. */
export const MODEL_SIGNAL_CODES = [
  "otp_request",
  "credential_request",
  "urgency",
  "prize_bait",
  "authority_impersonation",
  "delivery_scam",
  "job_scam",
  "wrong_transfer",
  "investment_scam",
  "transfer_request",
  "advance_fee_request",
  "premium_sms_lure",
] as const;
export type ModelSignalCode = (typeof MODEL_SIGNAL_CODES)[number];

/** Vietnamese labels for signals added by the model. Fixed here so model text never becomes a label. */
export const MODEL_SIGNAL_LABELS: Record<ModelSignalCode, string> = {
  otp_request: "Yêu cầu cung cấp mã OTP / mã xác thực",
  credential_request: "Yêu cầu mật khẩu, mã PIN hoặc thông tin thẻ",
  urgency: "Tạo áp lực phải hành động gấp",
  prize_bait: "Dụ nhận thưởng / quà tặng",
  authority_impersonation: "Mạo danh cơ quan chức năng hoặc ngân hàng",
  delivery_scam: "Giả danh giao hàng / bưu phẩm để thu phí",
  job_scam: "Mời làm việc online / làm nhiệm vụ kiếm tiền",
  wrong_transfer: "Kịch bản \"chuyển nhầm\" rồi đòi chuyển lại",
  investment_scam: "Hứa hẹn lợi nhuận đầu tư bất thường",
  transfer_request: "Yêu cầu chuyển tiền / đặt cọc",
  advance_fee_request: "Đòi nộp tiền trước để nhận việc, khoản vay hoặc dịch vụ",
  premium_sms_lure: "Dụ nhắn tin tính phí để nhận quà hoặc ưu đãi",
};

export const hasHardSignal = (codes: readonly string[]): boolean => codes.some((c) => HARD_SIGNALS.has(c));
export const hasInjectionSignal = (codes: readonly string[]): boolean => codes.some((c) => AI_SECURITY_SIGNALS.has(c));
export const allLexicalSoft = (codes: readonly string[]): boolean =>
  codes.length > 0 && codes.every((c) => LEXICAL_SOFT_SIGNALS.has(c));
