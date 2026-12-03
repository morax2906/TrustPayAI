(function (global) {
  "use strict";

  const TEXT_RULES = [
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
  const BRANDS = {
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
    vcb: ["vietcombank.com.vn", "vietcombank.com"],
    acb: ["acb.com.vn"],
    sacombank: ["sacombank.com.vn", "sacombank.com"],
    hdbank: ["hdbank.com.vn"],
    vib: ["vib.com.vn"],
    shb: ["shb.com.vn"],
    ocb: ["ocb.com.vn"],
    msb: ["msb.com.vn"],
    scb: ["scb.com.vn"],
    lpbank: ["lpbank.com.vn", "lienvietpostbank.com.vn"],
    seabank: ["seabank.com.vn"],
    facebook: ["facebook.com", "fb.com", "fb.me", "messenger.com"],
    instagram: ["instagram.com", "instagr.am"],
    google: ["google.com", "google.com.vn", "gmail.com", "youtube.com", "youtu.be"],
    apple: ["apple.com", "icloud.com", "apple.co"],
    microsoft: ["microsoft.com", "live.com", "outlook.com", "office.com"],
    zalo: ["zalo.me", "zaloapp.com", "zalo.vn", "zdn.vn"],
    tiktok: ["tiktok.com"],
    telegram: ["telegram.org", "telegram.me", "t.me"],
    paypal: ["paypal.com", "paypal.me"],
    binance: ["binance.com", "binance.us"],
    lazada: ["lazada.vn", "lazada.com"],
    tiki: ["tiki.vn"],
    grab: ["grab.com", "grabtaxi.com"],
    viettel: ["viettel.vn", "viettel.com.vn", "viettelpost.vn", "viettelmoney.vn"],
    evn: ["evn.com.vn"],
  };
  const SHORT_BRAND_SUFFIX = /^(id|care|support|verify|login|secure|account|mail)$/;
  const URL_IN_TEXT = /(?:https?:\/\/|www\.)[^\s<>"')]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,10}(?:\/[^\s<>"')]*)?/gi;

  function foldText(s) {
    return s
      .normalize("NFC")
      .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase();
  }

  function isOfficial(host, domains) {
    return domains.some((d) => host === d || host.endsWith("." + d));
  }

  function findBrandImpersonation(host) {
    const squashed = host.replace(/rn/g, "m").replace(/0/g, "o").replace(/[1|]/g, "l");
    const labels = squashed.split(/[.\-]/).filter(Boolean);
    for (const [brand, domains] of Object.entries(BRANDS)) {
      if (isOfficial(host, domains)) continue;
      const hit =
        brand.length >= 6
          ? squashed.replace(/[.\-]/g, "").includes(brand)
          : labels.some((l) => l === brand || (l.startsWith(brand) && SHORT_BRAND_SUFFIX.test(l.slice(brand.length))));
      if (hit) return brand;
    }
    return null;
  }

  function extractUrls(content) {
    const found = content.match(URL_IN_TEXT) || [];
    return Array.from(new Set(found.map((u) => u.replace(/[.,;:!?]+$/, "")))).slice(0, 10);
  }

  function urlSignals(raw) {
    const out = [];
    let u;
    try {
      u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw);
    } catch {
      return out;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return out;
    const host = u.hostname.toLowerCase();
    if (host.includes("xn--")) out.push({ code: "punycode_domain", label: "Tên miền punycode giả mạo", weight: 35 });
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) out.push({ code: "ip_host", label: "Liên kết trỏ thẳng địa chỉ IP", weight: 35 });
    if (u.username) out.push({ code: "userinfo_in_url", label: "Liên kết chứa '@' đánh lạc hướng", weight: 30 });
    if (SHORTENERS.has(host)) out.push({ code: "url_shortener", label: "Liên kết rút gọn", weight: 15 });
    const tld = host.split(".").pop() || "";
    if (BAD_TLDS.has(tld)) out.push({ code: "bad_tld", label: "Đuôi tên miền hay bị lạm dụng (." + tld + ")", weight: 20 });
    const brand = findBrandImpersonation(host);
    if (brand) out.push({ code: "brand_impersonation", label: 'Tên miền giả mạo "' + brand + '"', weight: 55 });
    if (u.protocol === "http:") out.push({ code: "no_https", label: "Liên kết không dùng HTTPS", weight: 10 });
    return out;
  }

  function analyze(content) {
    const seen = new Set();
    const signals = [];
    const push = (s) => {
      if (seen.has(s.code)) return;
      seen.add(s.code);
      signals.push(s);
    };
    const folded = foldText(content);
    for (const rule of TEXT_RULES) {
      if (rule.pattern.test(folded)) push(rule);
    }
    for (const url of extractUrls(content)) {
      for (const s of urlSignals(url)) push(s);
    }
    const score = Math.min(100, signals.reduce((sum, s) => sum + s.weight, 0)) || 5;
    const level = score >= 70 ? "high" : score >= 35 ? "caution" : "safe";
    return { score, level, signals };
  }

  global.TrustPayHeuristic = { analyze };
})(typeof window !== "undefined" ? window : globalThis);
