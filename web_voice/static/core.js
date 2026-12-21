/* 可在 Node 測試與瀏覽器共用的核心：設定驗證、SIP 判定、錯誤分類、文案與格式化。
 *
 * 不碰 DOM、window、navigator，因此 test/ 能直接 require 同一份產品程式碼。
 * 瀏覽器端由 app.js 讀 window.SWP_CORE；Node 端走 module.exports。
 */
(() => {
  "use strict";

  const REQUIRED_KEYS = ["sipUri", "password", "wssUrl", "destination"];
  const FIELD_ERRORS = new Set([
    "required",
    "connectionRequired",
    "invalidSipUri",
    "invalidWssUrl",
    "invalidDestination",
    "authConflict",
    "invalidHa1",
    "missingHa1Realm",
  ]);
  const AUTH_STATUS = new Set([401, 403, 407]);
  const AUTH_CAUSES = new Set(["Authentication Error", "Rejected"]);
  const MEDIA_PERMISSION_CAUSES = new Set([
    "User Denied Media Access",
    "NotAllowedError",
    "PermissionDeniedError",
    "SecurityError",
  ]);
  const MEDIA_CAUSES = new Set([
    "WebRTC Error",
    "Bad Media Description",
    "RTP Timeout",
    "Incompatible SDP",
    "Missing SDP",
  ]);
  // 來電未接聽即消逝：對方 CANCEL（cause "Canceled"）或 no_answer_timeout 逾時
  //（cause "No Answer"）。不是錯誤，UI 靜默回到待命。
  const WITHDRAWN_CAUSES = new Set(["Canceled", "No Answer"]);
  // 真實電話撥盤：與 I18N.pad 同序；數字／符號不翻譯。
  const PAD_LETTERS = ["", "ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ", "", "+", ""];

  const THEMES = ["paper", "industrial", "glass"];
  const LANGUAGES = ["zh-Hant", "en"];

  const I18N = {
    "zh-Hant": {
      title: "網頁 SIP 話機",
      eyebrow: "WEB PHONE",
      callSubtitle: "一通電話，即刻開始。",
      dialerTitle: "開始一通電話",
      dialerSubtitle: "輸入目的 URI，或使用下方撥盤。",
      settingsTitle: "連線設定",
      privacy: "憑證僅存在於此頁面，重新整理即清除。",
      heading: {
        idle: "準備通話",
        registering: "正在註冊",
        dialing: "正在撥打",
        incoming: "來電中",
        inCall: "通話中",
        ended: "通話已結束",
        failed: "通話失敗",
      },
      status: {
        idle: "待命",
        registered: "已註冊",
        registering: "註冊中",
        dialing: "撥號中",
        incoming: "來電",
        inCall: "通話中",
        muted: "靜音中",
        ended: "已結束",
        failed: "失敗",
      },
      action: {
        start: "開始撥打",
        hangup: "掛斷",
        accept: "接聽",
        reject: "拒絕",
        mute: "靜音",
        unmute: "取消靜音",
        backspace: "退格",
        clear: "清除",
        register: "註冊",
      },
      timer: {
        idle: "--:--",
        label: "通話計時",
      },
      dockLabel: "通話控制",
      destinationSummary: "目的地已設定",
      destinationEmpty: "尚未設定目的地",
      fields: {
        sipUri: "SIP URI",
        password: "密碼",
        wssUrl: "WSS URL",
        destination: "目的 URI／號碼",
        stunUrl: "STUN URL（選填）",
      },
      hints: {
        sipUri: "sip:user@example.org",
        password: "",
        wssUrl: "wss://sip.example.org:8081",
        destination: "sip:echo@example.org 或 710",
        stunUrl: "stun:stun.example.org:3478",
      },
      pad: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"],
      prefs: {
        themeAria: "切換主題",
        langAria: "切換語言",
      },
      error: {
        required:
          "缺少必填欄位：SIP URI、密碼、WSS URL 與目的 URI 皆為必填。請補齊後再試一次。",
        connectionRequired:
          "缺少必填欄位：SIP URI、密碼與 WSS URL 皆為必填。請補齊後再試一次。",
        invalidSipUri:
          "SIP URI 格式無效：需以 sip: 或 sips: 開頭，並包含非空的帳號與主機，且不得有空白。請修正 SIP URI 後再試一次。",
        invalidWssUrl:
          "WSS URL 格式無效：需為 wss:// 開頭的完整網址。請修正 WSS URL 後再試一次。",
        invalidDestination:
          "目的 URI 無效：請輸入完整 SIP URI（例如 sip:user@example.org），或 0–9 組成的號碼（可有開頭 +，例如 710、+886912345678）。不可含空白或其他符號。請修正後再試一次。",
        authConflict:
          "憑證設定衝突：password 與 ha1 不可同時填寫，請擇一使用（ha1 需搭配 realm）。請修正 config.js 後重新載入頁面。",
        invalidHa1:
          "HA1 格式無效：需為 32 個十六進位字元（MD5 輸出）。請重新計算後修正 config.js，再重新載入頁面。",
        missingHa1Realm:
          "realm 缺漏或含前後空白：使用 ha1 時須填寫與伺服器 401 挑戰逐字一致的 realm，且不得含前後空白。請修正 config.js 後重新載入頁面。",
        authFailed:
          "註冊認證失敗：伺服器拒絕了帳號或密碼。請確認 SIP URI 與密碼後再試一次。",
        registerNetworkFailed:
          "無法完成註冊：連線 SIP 伺服器失敗。請確認網路與 WSS URL 後再試一次。",
        destinationFailed:
          "撥號失敗：目的地拒絕或無法接通。請確認目的 URI 後再試一次。",
        mediaPermissionDenied:
          "麥克風權限被拒：瀏覽器未允許使用麥克風。請允許麥克風權限後再試一次。",
        mediaFailed:
          "媒體連線失敗：麥克風或網路連線中斷。請確認裝置與網路後再試一次。",
        libraryMissing:
          "找不到 JsSIP：通話函式庫未載入。請重新載入頁面；若持續發生，請聯絡管理員。",
        insecureContext:
          "非安全連線：此頁面無法使用麥克風。請改用 HTTPS 或 localhost 開啟後再試一次。",
      },
    },
    en: {
      title: "Web SIP Phone",
      eyebrow: "WEB PHONE",
      callSubtitle: "One call, and you're connected.",
      dialerTitle: "Start a call",
      dialerSubtitle: "Enter a destination URI, or use the dial pad below.",
      settingsTitle: "Connection settings",
      privacy: "Credentials live only in this page and are cleared on reload.",
      heading: {
        idle: "Ready to call",
        registering: "Registering",
        dialing: "Dialing",
        incoming: "Incoming call",
        inCall: "In call",
        ended: "Call ended",
        failed: "Call failed",
      },
      status: {
        idle: "Idle",
        registered: "Registered",
        registering: "Registering",
        dialing: "Dialing",
        incoming: "Incoming",
        inCall: "In call",
        muted: "Muted",
        ended: "Ended",
        failed: "Failed",
      },
      action: {
        start: "Call",
        hangup: "Hang up",
        accept: "Answer",
        reject: "Reject",
        mute: "Mute",
        unmute: "Unmute",
        backspace: "Backspace",
        clear: "Clear",
        register: "Register",
      },
      timer: {
        idle: "--:--",
        label: "Call timer",
      },
      dockLabel: "Call controls",
      destinationSummary: "Destination set",
      destinationEmpty: "No destination set",
      fields: {
        sipUri: "SIP URI",
        password: "Password",
        wssUrl: "WSS URL",
        destination: "Destination URI",
        stunUrl: "STUN URL (optional)",
      },
      hints: {
        sipUri: "sip:user@example.org",
        password: "",
        wssUrl: "wss://sip.example.org:8081",
        destination: "sip:echo@example.org or 710",
        stunUrl: "stun:stun.example.org:3478",
      },
      pad: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"],
      prefs: {
        themeAria: "Theme",
        langAria: "Language",
      },
      error: {
        required:
          "Missing required fields: SIP URI, password, WSS URL, and destination URI are all required. Fill them in and try again.",
        connectionRequired:
          "Missing required fields: SIP URI, password, and WSS URL are all required. Fill them in and try again.",
        invalidSipUri:
          "Invalid SIP URI: it must start with sip: or sips:, include a non-empty account and host, and contain no spaces. Fix the SIP URI and try again.",
        invalidWssUrl:
          "Invalid WSS URL: it must be a full URL starting with wss://. Fix the WSS URL and try again.",
        invalidDestination:
          "Invalid destination URI: enter a full SIP URI (for example sip:user@example.org), or a number made of 0-9 (an optional leading + is allowed, for example 710 or +886912345678). Spaces and other symbols are not allowed. Fix it and try again.",
        authConflict:
          "Credential conflict: password and ha1 cannot both be set; provide either one (ha1 also requires realm). Fix config.js and reload the page.",
        invalidHa1:
          "Invalid HA1: it must be 32 hexadecimal characters (an MD5 output). Recalculate it, fix config.js, and reload the page.",
        missingHa1Realm:
          "Realm missing or has leading/trailing spaces: when ha1 is used, realm must match the server's 401 challenge exactly and must not have leading or trailing spaces. Fix config.js and reload the page.",
        authFailed:
          "Registration authentication failed: the server rejected the account or password. Check the SIP URI and password and try again.",
        registerNetworkFailed:
          "Registration failed: could not connect to the SIP server. Check the network and WSS URL and try again.",
        destinationFailed:
          "Call failed: the destination rejected the call or could not be reached. Check the destination URI and try again.",
        mediaPermissionDenied:
          "Microphone permission denied: the browser did not allow microphone access. Allow microphone permission and try again.",
        mediaFailed:
          "Media connection failed: the microphone or network connection was interrupted. Check the device and network and try again.",
        libraryMissing:
          "JsSIP not found: the calling library was not loaded. Reload the page; if this keeps happening, contact your administrator.",
        insecureContext:
          "Insecure connection: microphone is unavailable on this page. Open it over HTTPS or localhost and try again.",
      },
    },
  };

  // 點路徑取值；不存在的 path 回 undefined，不拋錯。
  const t = (lang, path) => {
    const dict = I18N[lang];
    if (!dict) return undefined;
    return path
      .split(".")
      .reduce((node, key) => (node == null ? undefined : node[key]), dict);
  };

  const isModeAConfig = (value) => {
    if (!value || typeof value !== "object") return false;
    const baseKeys = ["sipUri", "wssUrl", "destination"];
    if (!baseKeys.every((key) => typeof value[key] === "string" && value[key].trim() !== "")) {
      return false;
    }
    const hasPassword = typeof value.password === "string" && value.password.trim() !== "";
    const hasHa1 = typeof value.ha1 === "string" && value.ha1.trim() !== "";
    if (!hasPassword && !hasHa1) return false;
    return value.stunUrl == null || typeof value.stunUrl === "string";
  };

  const HA1_PATTERN = /^[0-9a-f]{32}$/i;

  // 模式 A 憑證形狀：明文 password 或（ha1 + realm）二擇一；ha1 是機器產生的 hex，
  // 驗證用 trim 後的值；realm 必須與伺服器 401 challenge 逐字一致，不做 trim，
  // 因此前後空白直接擋下，但保留內部空白（如 "My Company VoIP"）。
  const validateModeACredentials = (raw) => {
    const read = (key) => {
      const value = raw ? raw[key] : undefined;
      return typeof value === "string" ? value : "";
    };
    const password = read("password");
    const ha1 = read("ha1").trim();
    const realm = read("realm");
    const hasPassword = password.trim() !== "";
    const hasHa1 = ha1 !== "";
    if (hasPassword && hasHa1) {
      return { ok: false, key: "authConflict", field: "ha1" };
    }
    if (hasHa1) {
      if (!HA1_PATTERN.test(ha1)) {
        return { ok: false, key: "invalidHa1", field: "ha1" };
      }
      if (realm.trim() === "" || realm !== realm.trim()) {
        return { ok: false, key: "missingHa1Realm", field: "realm" };
      }
      return { ok: true };
    }
    if (hasPassword) return { ok: true };
    return { ok: false, key: "required", field: "password" };
  };

  // SIP URI 只做形狀檢查：scheme、非空 user、非空 host，且不含空白。
  const SIP_URI_PATTERN = /^(sips?):([^@\s]+)@([^\s@]+)$/i;
  const BARE_NUMBER_PATTERN = /^\+?[0-9]+$/;

  const isValidSipUri = (value) => SIP_URI_PATTERN.test(value);

  // 帳號 URI 已通過 isValidSipUri，取 @ 之後全部作為 host（含 port）。
  const sipAccountHost = (sipUri) => {
    const at = sipUri.indexOf("@");
    return at === -1 ? "" : sipUri.slice(at + 1);
  };

  // 完整 SIP URI 原樣返回；裸號碼補上帳號 host 後仍需符合 SIP URI 形狀。
  const resolveDestination = (value, sipUri) => {
    if (isValidSipUri(value)) return value;
    if (!BARE_NUMBER_PATTERN.test(value)) return null;
    const host = sipAccountHost(sipUri);
    if (!host) return null;
    const resolved = `sip:${value}@${host}`;
    return isValidSipUri(resolved) ? resolved : null;
  };

  const isValidWssUrl = (value) => {
    try {
      const url = new URL(value);
      return url.protocol === "wss:" && url.hostname !== "";
    } catch (_) {
      return false;
    }
  };

  // 與原 getConfig 的逐欄驗證同序同義；password 不 trim，但空白視為缺欄。
  const validateConfig = (raw) => {
    const read = (key, trim = true) => {
      const value = raw ? raw[key] : undefined;
      if (typeof value !== "string") return "";
      return trim ? value.trim() : value;
    };
    const config = {
      sipUri: read("sipUri"),
      password: read("password", false),
      wssUrl: read("wssUrl"),
      destination: read("destination"),
      stunUrl: read("stunUrl"),
    };

    const missing = REQUIRED_KEYS.find((key) => config[key].trim() === "");
    if (missing) return { ok: false, key: "required", field: missing };
    if (!isValidSipUri(config.sipUri)) {
      return { ok: false, key: "invalidSipUri", field: "sipUri" };
    }
    if (!isValidWssUrl(config.wssUrl)) {
      return { ok: false, key: "invalidWssUrl", field: "wssUrl" };
    }
    const destination = resolveDestination(config.destination, config.sipUri);
    if (!destination) {
      return { ok: false, key: "invalidDestination", field: "destination" };
    }
    config.destination = destination;
    return { ok: true, config };
  };

  // 註冊用驗證：只檢查連線欄位（sipUri／password／wssUrl，stunUrl 選填），
  // 不含 destination——註冊待命收來電不需要目的地。
  const CONNECTION_KEYS = ["sipUri", "password", "wssUrl"];
  const validateConnectionConfig = (raw) => {
    const read = (key, trim = true) => {
      const value = raw ? raw[key] : undefined;
      if (typeof value !== "string") return "";
      return trim ? value.trim() : value;
    };
    const config = {
      sipUri: read("sipUri"),
      password: read("password", false),
      wssUrl: read("wssUrl"),
      stunUrl: read("stunUrl"),
    };
    const missing = CONNECTION_KEYS.find((key) => config[key].trim() === "");
    if (missing) return { ok: false, key: "connectionRequired", field: missing };
    if (!isValidSipUri(config.sipUri)) {
      return { ok: false, key: "invalidSipUri", field: "sipUri" };
    }
    if (!isValidWssUrl(config.wssUrl)) {
      return { ok: false, key: "invalidWssUrl", field: "wssUrl" };
    }
    return { ok: true, config };
  };

  const classifyRegistrationFailure = (data) => {
    const status = data && data.response ? data.response.status_code : null;
    const cause = data ? data.cause : null;
    if (AUTH_STATUS.has(status) || AUTH_CAUSES.has(cause)) return "authFailed";
    return "registerNetworkFailed";
  };

  const classifySessionFailure = (data) => {
    const cause = data ? data.cause : null;
    const name = cause && typeof cause === "object" ? cause.name : cause;
    if (WITHDRAWN_CAUSES.has(name)) return "withdrawn";
    if (MEDIA_PERMISSION_CAUSES.has(name)) return "mediaPermissionDenied";
    if (MEDIA_CAUSES.has(name)) return "mediaFailed";
    return "destinationFailed";
  };

  const formatElapsed = (totalSeconds) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (value) => String(value).padStart(2, "0");
    if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    return `${pad(minutes)}:${pad(seconds)}`;
  };

  const api = {
    REQUIRED_KEYS,
    FIELD_ERRORS,
    AUTH_STATUS,
    AUTH_CAUSES,
    MEDIA_PERMISSION_CAUSES,
    MEDIA_CAUSES,
    WITHDRAWN_CAUSES,
    PAD_LETTERS,
    I18N,
    THEMES,
    LANGUAGES,
    t,
    isModeAConfig,
    validateModeACredentials,
    isValidSipUri,
    sipAccountHost,
    resolveDestination,
    isValidWssUrl,
    validateConfig,
    CONNECTION_KEYS,
    validateConnectionConfig,
    classifyRegistrationFailure,
    classifySessionFailure,
    formatElapsed,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else window.SWP_CORE = api;
})();
