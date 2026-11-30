/* 雙模式入口：window.WEB_PHONE_CONFIG 形狀正確 → 模式 A（兩鍵）；其餘 → 模式 B（完整撥盤）。
 *
 * 模式 A 的 DOM 契約：0 個 input、恰好 2 個 button、1 個無 controls 的 audio。模式專屬
 * DOM 全部在此產生，index.html 只留 shell。
 * 憑證只活在 closure：不寫進 DOM、console、localStorage、URL 或日誌。JsSIP 內建 debug
 * 會列印設定，因此在建立任何 JsSIP 物件前先整組關閉。
 *
 * 通話 UI 只有一個來源：createCallView 的 phase／muted／elapsedSeconds。SIP 事件只透過
 * view.setPhase／setMuted 改變畫面，signaling 與 teardown 語義維持原樣。
 */
(() => {
  "use strict";

  // 唯一文案來源：所有使用者可見文字都從這裡取。
  const TEXT = {
    title: "語音撥號",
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
      inCall: "通話中",
      ended: "通話已結束",
      failed: "通話失敗",
    },
    status: {
      idle: "待命",
      registering: "註冊中",
      dialing: "撥號中",
      inCall: "通話中",
      muted: "靜音中",
      ended: "已結束",
      failed: "失敗",
    },
    action: {
      start: "開始撥打",
      hangup: "掛斷",
      mute: "靜音",
      unmute: "取消靜音",
      backspace: "退格",
      clear: "清除",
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
    error: {
      required:
        "缺少必填欄位：SIP URI、密碼、WSS URL 與目的 URI 皆為必填。請補齊後再試一次。",
      invalidSipUri:
        "SIP URI 格式無效：需以 sip: 或 sips: 開頭，並包含非空的帳號與主機，且不得有空白。請修正 SIP URI 後再試一次。",
      invalidWssUrl:
        "WSS URL 格式無效：需為 wss:// 開頭的完整網址。請修正 WSS URL 後再試一次。",
      invalidDestination:
        "目的 URI 無效：請輸入完整 SIP URI（例如 sip:user@example.org），或 0–9 組成的號碼（可有開頭 +，例如 710、+886912345678）。不可含空白或其他符號。請修正後再試一次。",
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
  };

  const MEDIA = { audio: true, video: false };
  const REQUIRED_KEYS = ["sipUri", "password", "wssUrl", "destination"];
  const PHASES = new Set(["idle", "registering", "dialing", "inCall", "ended", "failed"]);
  const BUSY_PHASES = new Set(["registering", "dialing", "inCall"]);
  const CALL_ERROR_ID = "call-error";
  const FIELD_ERRORS = new Set([
    "required",
    "invalidSipUri",
    "invalidWssUrl",
    "invalidDestination",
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

  const isModeAConfig = (value) => {
    if (!value || typeof value !== "object") return false;
    if (!REQUIRED_KEYS.every((key) => typeof value[key] === "string" && value[key].trim() !== "")) {
      return false;
    }
    return value.stunUrl == null || typeof value.stunUrl === "string";
  };

  // SIP URI 只做形狀檢查：scheme、非空 user、非空 host，且不含空白。
  // 完整 SIP URI 原樣使用；裸號碼另外以 SIP 帳號的 host 補成 sip URI。
  const SIP_URI_PATTERN = /^(sips?):([^@\s]+)@([^\s@]+)$/i;
  const BARE_NUMBER_PATTERN = /^\+?[0-9]+$/;

  const isValidSipUri = (value) => SIP_URI_PATTERN.test(value);

  // 帳號 URI 已通過 isValidSipUri，取 @ 之後全部作為 host（含 port）。
  const sipAccountHost = (sipUri) => {
    const at = sipUri.indexOf("@");
    return at === -1 ? "" : sipUri.slice(at + 1);
  };

  // 完整 SIP URI 原樣返回；裸號碼（0–9，可有開頭 +）補上帳號 host 後仍需符合 SIP URI 形狀。
  // 其他輸入回 null，由 getConfig 顯示 invalidDestination 並在建立 UA 前擋下。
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

  // 只在安全來源（HTTPS／localhost）且瀏覽器提供 getUserMedia 時才可通話。
  const hasMediaCapture = () =>
    Boolean(window.isSecureContext) &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === "function";

  const el = (tag, options = {}) => {
    const node = document.createElement(tag);
    if (options.className) node.className = options.className;
    if (options.text !== undefined) node.textContent = options.text;
    if (options.attrs) {
      Object.entries(options.attrs).forEach(([name, attrValue]) => {
        node.setAttribute(name, attrValue);
      });
    }
    return node;
  };

  // 單一 error 節點的唯一寫入者：同步文字、aria-describedby 與焦點。
  // 只保留一個 describedby 目標，換錯誤或清除時先移除舊連結。
  const createErrorPresenter = (errorEl) => {
    let described = null;

    const unlink = () => {
      if (described) described.removeAttribute("aria-describedby");
      described = null;
    };

    const clear = () => {
      unlink();
      errorEl.textContent = "";
      delete errorEl.dataset.error;
    };

    const show = (key, target, { focus = true } = {}) => {
      unlink();
      errorEl.textContent = TEXT.error[key];
      errorEl.dataset.error = key;
      if (target) {
        target.setAttribute("aria-describedby", errorEl.id);
        if (FIELD_ERRORS.has(key)) target.setAttribute("aria-invalid", "true");
        described = target;
        if (focus && document.activeElement !== target) target.focus();
      }
    };

    // 使用者修正被標記的欄位時，清掉該欄的 invalid 與對應錯誤；
    // 其他欄位的編輯不動目前錯誤，下一次 submit 會重新驗證全部欄位。
    const release = (node) => {
      if (described !== node) return;
      if (!FIELD_ERRORS.has(errorEl.dataset.error)) return;
      clear();
    };

    return { show, clear, release };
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
    if (MEDIA_PERMISSION_CAUSES.has(name)) return "mediaPermissionDenied";
    if (MEDIA_CAUSES.has(name)) return "mediaFailed";
    return "destinationFailed";
  };

  const statusLine = () =>
    el("p", {
      className: "status",
      text: TEXT.status.idle,
      attrs: {
        role: "status",
        "aria-live": "polite",
        "data-phase": "idle",
        "data-muted": "false",
      },
    });

  const timerLine = () =>
    el("p", {
      className: "timer",
      text: TEXT.timer.idle,
      attrs: { role: "timer", "aria-live": "off", "aria-label": TEXT.timer.label },
    });

  // 目的地摘要只放隱私安全文案（不顯示 SIP URI／號碼），由 mode 決定是否傳入。
  const destinationLine = (text) => el("p", { className: "destination", text });

  const brand = () => {
    const node = el("div", { className: "brand" });
    node.append(
      el("span", { className: "brand-mark", attrs: { "aria-hidden": "true" } }),
      el("span", { text: TEXT.title }),
    );
    return node;
  };

  const remoteAudio = () =>
    el("audio", { attrs: { hidden: "", autoplay: "", playsinline: "" } });

  // 單一 call chrome：status、可選 destination、timer、primary、mute 只存在這一組 DOM。
  const callDock = ({ statusEl, timerEl, primaryEl, muteEl, destinationEl }) => {
    const dock = el("section", {
      className: "call-dock",
      attrs: { "aria-label": TEXT.dockLabel, "data-phase": "idle", "data-muted": "false" },
    });
    const meta = el("div", { className: "dock-meta" });
    const actions = el("div", { className: "actions" });
    meta.append(statusEl);
    if (destinationEl) meta.append(destinationEl);
    meta.append(timerEl);
    actions.append(primaryEl, muteEl);
    dock.append(meta, actions);
    return dock;
  };

  // 固定 dock 貼著 visualViewport 底部：軟鍵盤開啟時把 dock 抬到鍵盤上方，並把剛聚焦的
  // 欄位捲到 dock 之上。不支援 visualViewport 時 CSS 只退回 safe-area bottom。
  const setupDockViewport = (stage, dock) => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let focused = null;

    const reveal = (node) => {
      const rect = node.getBoundingClientRect();
      const dockRect = dock.getBoundingClientRect();
      const gap = 20;
      // 桌面的 dock 是 sticky 頂欄，遮擋方向相反。
      if (getComputedStyle(dock).position === "sticky") {
        if (rect.top < dockRect.bottom + gap) {
          window.scrollBy(0, rect.top - dockRect.bottom - gap);
        }
        return;
      }
      if (rect.bottom > dockRect.top - gap) {
        window.scrollBy(0, rect.bottom - dockRect.top + gap);
      }
    };

    const update = () => {
      const overlap = Math.max(
        0,
        Math.round(window.innerHeight - viewport.height - viewport.offsetTop)
      );
      root.style.setProperty("--dock-keyboard-offset", `${overlap}px`);
      if (focused && document.activeElement === focused) reveal(focused);
    };

    stage.addEventListener("focusin", (event) => {
      const node = event.target;
      if (!(node instanceof HTMLElement) || !node.matches("input, summary")) return;
      focused = node;
      requestAnimationFrame(() => {
        if (document.activeElement === node) reveal(node);
      });
    });
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    update();
  };

  const disableDebug = () => {
    if (typeof JsSIP === "undefined" || typeof JsSIP.UA !== "function") return false;
    if (JsSIP.debug && typeof JsSIP.debug.disable === "function") JsSIP.debug.disable();
    return true;
  };

  const formatElapsed = (totalSeconds) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (value) => String(value).padStart(2, "0");
    if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    return `${pad(minutes)}:${pad(seconds)}`;
  };

  // view 層唯一的 call state renderer。所有 UI 都由此渲染，呼叫端不得直接改按鈕或文字。
  const createCallView = ({
    stage,
    titleEl,
    statusEl,
    timerEl,
    dockEl,
    primaryEl,
    muteEl,
  }) => {
    const state = { phase: "idle", muted: false, elapsedSeconds: 0 };
    let confirmedAt = null;
    let ticker = null;

    const stopTimer = () => {
      if (ticker !== null) {
        clearInterval(ticker);
        ticker = null;
      }
      confirmedAt = null;
      state.elapsedSeconds = 0;
    };

    const renderTimer = () => {
      timerEl.textContent =
        state.phase === "idle" ? TEXT.timer.idle : formatElapsed(state.elapsedSeconds);
    };

    const tick = () => {
      if (confirmedAt === null) return;
      const next = Math.floor((Date.now() - confirmedAt) / 1000);
      if (next === state.elapsedSeconds) return;
      state.elapsedSeconds = next;
      renderTimer();
    };

    const startTimer = () => {
      stopTimer();
      confirmedAt = Date.now();
      ticker = setInterval(tick, 1000);
    };

    const render = () => {
      const busy = BUSY_PHASES.has(state.phase);
      stage.dataset.phase = state.phase;
      stage.dataset.muted = String(state.muted);
      if (dockEl) {
        dockEl.dataset.phase = state.phase;
        dockEl.dataset.muted = String(state.muted);
      }
      if (titleEl) titleEl.textContent = TEXT.heading[state.phase];
      statusEl.textContent =
        state.phase === "inCall" && state.muted ? TEXT.status.muted : TEXT.status[state.phase];
      statusEl.dataset.phase = state.phase;
      statusEl.dataset.muted = String(state.muted);
      renderTimer();
      primaryEl.textContent = busy ? TEXT.action.hangup : TEXT.action.start;
      primaryEl.disabled = false;
      if (muteEl) {
        muteEl.disabled = state.phase !== "inCall";
        muteEl.textContent = state.muted ? TEXT.action.unmute : TEXT.action.mute;
        muteEl.setAttribute("aria-pressed", String(state.muted));
      }
    };

    const setPhase = (phase) => {
      if (!PHASES.has(phase)) return;
      if (phase === "inCall") {
        if (state.phase !== "inCall") {
          state.muted = false;
          startTimer();
        }
      } else {
        stopTimer();
        if (state.phase === "inCall") state.muted = false;
      }
      state.phase = phase;
      render();
    };

    const setMuted = (muted) => {
      if (state.phase !== "inCall") return;
      state.muted = Boolean(muted);
      render();
    };

    render();
    return { setPhase, setMuted };
  };

  // 兩模式共用的通話核心：REGISTER → INVITE → 遠端音訊 → 靜音 → 掛斷 → teardown。
  const createPhone = ({
    view,
    primaryEl,
    muteEl,
    errors,
    audioEl,
    getConfig,
    onActiveChange,
  }) => {
    let ua = null;
    let session = null;
    let remoteStream = null;
    let confirmed = false;
    let muted = false;
    // 註冊中／撥號中／通話中；主按鈕在這段期間是「掛斷」。
    let active = false;
    // 每次撥打／收線都遞增；舊 UA／session 的延遲事件靠它作廢。
    let epoch = 0;

    const setBusy = (busy) => {
      active = busy;
      if (onActiveChange) onActiveChange(busy);
    };

    const clearError = () => {
      if (errors) errors.clear();
    };

    const playRemote = () => {
      const result = audioEl.play();
      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    };

    // 按鍵手勢內先讓 audio 元素取得播放許可，track 事件接上遠端音訊時的
    // play() 才不會被 autoplay 政策擋下。空 MediaStream 只是解鎖用，track 時會被換掉。
    const unlockAudio = () => {
      try {
        if (!audioEl.srcObject) audioEl.srcObject = new MediaStream();
      } catch (_) {
        // 沒有 MediaStream 建構子的瀏覽器：直接試 play()。
      }
      playRemote();
    };

    const attachStream = (stream) => {
      if (!stream) return;
      remoteStream = stream;
      if (!confirmed) return;
      audioEl.srcObject = stream;
      playRemote();
    };

    const teardown = () => {
      epoch += 1;
      const current = ua;
      ua = null;
      session = null;
      remoteStream = null;
      confirmed = false;
      muted = false;
      if (current) {
        try {
          current.stop();
        } catch (_) {
          // 已經停止。
        }
      }
      audioEl.srcObject = null;
      setBusy(false);
      view.setPhase("idle");
    };

    const fail = (key) => {
      teardown();
      view.setPhase("failed");
      if (errors) errors.show(key, primaryEl);
    };

    // 本地掛斷：先作廢 token（terminate 可能同步觸發 ended），再送 BYE 並拆掉 UA。
    const hangup = () => {
      const current = session;
      session = null;
      epoch += 1;
      if (current) {
        try {
          current.terminate();
        } catch (_) {
          // 已經結束。
        }
      }
      teardown();
      view.setPhase("idle");
      clearError();
    };

    const release = () => {
      teardown();
      view.setPhase("ended");
      clearError();
    };

    const onConfirmed = (token) => {
      if (token !== epoch) return;
      confirmed = true;
      view.setPhase("inCall");
      if (remoteStream) {
        attachStream(remoteStream);
      } else {
        playRemote();
      }
    };

    const startCall = (token, config) => {
      const currentUa = ua;
      if (!currentUa) return;
      const pcConfig = config.stunUrl
        ? { iceServers: [{ urls: config.stunUrl }] }
        : undefined;
      let created = null;
      try {
        created = currentUa.call(config.destination, {
          mediaConstraints: MEDIA,
          pcConfig,
          eventHandlers: {
            progress: () => {
              if (token === epoch) view.setPhase("dialing");
            },
            failed: (data) => {
              if (token === epoch) fail(classifySessionFailure(data));
            },
            ended: () => {
              if (token === epoch) release();
            },
            confirmed: () => onConfirmed(token),
            peerconnection: (data) => {
              const pc = data.peerconnection;
              if (!pc) return;
              pc.addEventListener("track", (event) => {
                if (token === epoch && event.streams && event.streams[0]) {
                  attachStream(event.streams[0]);
                }
              });
              pc.addEventListener("connectionstatechange", () => {
                if (token === epoch && pc.connectionState === "failed") {
                  fail("mediaFailed");
                }
              });
            },
          },
        });
      } catch (_) {
        fail("destinationFailed");
        return;
      }
      if (token !== epoch) {
        try {
          created.terminate();
        } catch (_) {
          // 已結束。
        }
        return;
      }
      if (!created) {
        fail("destinationFailed");
        return;
      }
      session = created;
    };

    const start = () => {
      if (active) return;
      // 防禦性檢查：不依賴初始 disabled，非安全來源或無 mediaDevices 時直接擋下。
      if (!hasMediaCapture()) {
        if (errors) errors.show("insecureContext", primaryEl, { focus: false });
        primaryEl.disabled = true;
        return;
      }
      const config = getConfig();
      // getConfig 自己負責顯示欄位錯誤，這裡不再覆寫。
      if (!config) return;
      const token = ++epoch;
      setBusy(true);
      clearError();
      unlockAudio();
      view.setPhase("registering");
      if (!disableDebug()) {
        fail("libraryMissing");
        return;
      }
      try {
        ua = new JsSIP.UA({
          uri: config.sipUri,
          password: config.password,
          sockets: [new JsSIP.WebSocketInterface(config.wssUrl)],
          register: true,
          mediaConstraints: MEDIA,
        });
      } catch (_) {
        fail("registerNetworkFailed");
        return;
      }
      ua.on("registered", () => {
        if (token !== epoch || !ua || session) return;
        startCall(token, config);
      });
      ua.on("registrationFailed", (data) => {
        if (token === epoch) fail(classifyRegistrationFailure(data));
      });
      ua.start();
    };

    // 同一個主按鈕：待命時撥打，註冊中／撥號中／通話中則掛斷。
    primaryEl.addEventListener("click", () => {
      if (active) {
        hangup();
        return;
      }
      start();
    });

    if (muteEl) {
      muteEl.addEventListener("click", () => {
        if (!session || !confirmed) return;
        if (muted) {
          session.unmute({ audio: true });
          muted = false;
          view.setMuted(false);
        } else {
          session.mute({ audio: true });
          muted = true;
          view.setMuted(true);
        }
      });
    }
  };

  const buildModeA = (config) => {
    document.body.classList.add("mode-a");
    const app = document.getElementById("app");

    const stage = el("main", {
      className: "stage call-stage",
      attrs: {
        "aria-labelledby": "mode-a-title",
        "data-phase": "idle",
        "data-muted": "false",
      },
    });
    const card = el("section", { className: "call-card" });
    const header = el("header", { className: "card-header" });
    header.append(brand());

    const intro = el("div", { className: "call-intro" });
    const titleEl = el("h1", {
      className: "display-title",
      text: TEXT.heading.idle,
      attrs: { id: "mode-a-title" },
    });
    intro.append(
      el("p", { className: "eyebrow", text: TEXT.eyebrow }),
      titleEl,
      el("p", { className: "lede", text: TEXT.callSubtitle }),
    );

    const statusEl = statusLine();
    const timerEl = timerLine();
    const primaryEl = el("button", {
      className: "primary",
      text: TEXT.action.start,
      attrs: { type: "button" },
    });
    const muteEl = el("button", {
      className: "mute",
      text: TEXT.action.mute,
      attrs: { type: "button", "aria-pressed": "false" },
    });
    muteEl.disabled = true;
    const dock = callDock({
      statusEl,
      timerEl,
      primaryEl,
      muteEl,
      destinationEl: destinationLine(TEXT.destinationSummary),
    });

    const audioEl = remoteAudio();
    const errorEl = el("p", {
      className: "error",
      attrs: { id: CALL_ERROR_ID, role: "alert" },
    });
    const errors = createErrorPresenter(errorEl);
    card.append(header, intro, audioEl);
    stage.append(card, errorEl, dock);
    app.append(stage);

    const view = createCallView({
      stage,
      titleEl,
      statusEl,
      timerEl,
      dockEl: dock,
      primaryEl,
      muteEl,
    });

    // 與模式 B 一致：建立時即擋下非安全來源，避免使用者點擊後才失敗。
    if (!hasMediaCapture()) {
      primaryEl.disabled = true;
      errors.show("insecureContext", primaryEl, { focus: false });
    }

    createPhone({
      view,
      primaryEl,
      muteEl,
      errors,
      audioEl,
      getConfig: () => config,
    });
  };

  const buildModeB = () => {
    document.body.classList.add("mode-b");
    const app = document.getElementById("app");

    const stage = el("main", {
      className: "stage workspace",
      attrs: {
        "aria-labelledby": "mode-b-title",
        "data-phase": "idle",
        "data-muted": "false",
      },
    });
    const header = el("header", { className: "workspace-header" });
    header.append(brand());

    const layout = el("div", { className: "workspace-grid" });
    const dialerColumn = el("div", { className: "dialer-column" });
    const dialerPanel = el("section", {
      className: "panel dialer-panel",
      attrs: { "aria-labelledby": "mode-b-title" },
    });
    const panelHeading = el("div", { className: "panel-heading" });
    panelHeading.append(
      el("p", { className: "eyebrow", text: TEXT.eyebrow }),
      el("h1", { className: "panel-title", text: TEXT.dialerTitle, attrs: { id: "mode-b-title" } }),
      el("p", { className: "panel-copy", text: TEXT.dialerSubtitle }),
    );

    const errorEl = el("p", {
      className: "error",
      attrs: { id: CALL_ERROR_ID, role: "alert" },
    });
    const errors = createErrorPresenter(errorEl);

    const inputs = {};
    const addField = (key, parent) => {
      const id = `field-${key}`;
      const attrs = {
        id,
        type: key === "password" ? "password" : "text",
        autocomplete: key === "password" ? "new-password" : "off",
        autocapitalize: "off",
        spellcheck: "false",
      };
      if (TEXT.hints[key]) attrs.placeholder = TEXT.hints[key];
      const input = el("input", { attrs });
      input.addEventListener("input", () => {
        input.removeAttribute("aria-invalid");
        errors.release(input);
      });
      const field = el("div", { className: "field" });
      field.append(el("label", { text: TEXT.fields[key], attrs: { for: id } }), input);
      parent.append(field);
      inputs[key] = input;
    };

    const dialerFields = el("div", { className: "fields dialer-fields" });
    addField("destination", dialerFields);
    // dock 目的地摘要只鏡射目前目的欄（trim 後）；空值顯示提示，不顯示密碼或 WSS URL。
    const destinationEl = destinationLine(TEXT.destinationEmpty);
    const syncDestination = () => {
      const value = inputs.destination.value.trim();
      destinationEl.textContent = value || TEXT.destinationEmpty;
    };
    inputs.destination.addEventListener("input", syncDestination);
    syncDestination();

    // 撥盤只編輯目的欄：在 selectionStart／selectionEnd 插入或取代，不重寫整串，
    // 貼上的完整 SIP URI 因而保持原值。setRangeText 會把游標移到插入內容之後。
    const destination = inputs.destination;
    const destinationRange = () => {
      const fallback = destination.value.length;
      const start = destination.selectionStart;
      const end = destination.selectionEnd;
      return [
        typeof start === "number" ? start : fallback,
        typeof end === "number" ? end : fallback,
      ];
    };
    const editDestination = (text, start, end) => {
      destination.setRangeText(text, start, end, "end");
      const caret = start + text.length;
      destination.setSelectionRange(caret, caret);
      // 讓 addField 的 input listener 清掉 aria-invalid，與手動輸入一致。
      destination.dispatchEvent(new Event("input", { bubbles: true }));
    };
    // 撥盤按鍵不搶焦點：input 一旦在 click 中失焦，Chrome 會在事件結束後把
    // caret 重設到 0，連續按鍵就會逆序插入；保留原焦點也讓鍵盤操作可連按。
    const keepDestinationFocus = (button) =>
      button.addEventListener("mousedown", (event) => event.preventDefault());

    const pad = el("div", { className: "pad" });
    const padButtons = TEXT.pad.map((key) => {
      const button = el("button", { className: "key", text: key, attrs: { type: "button" } });
      keepDestinationFocus(button);
      button.addEventListener("click", () => {
        const [start, end] = destinationRange();
        editDestination(key, start, end);
      });
      pad.append(button);
      return button;
    });

    // 有選取時刪除選取；否則刪除游標前一字元；游標在開頭時不動作。
    const backspaceButton = el("button", {
      className: "key key-backspace",
      text: TEXT.action.backspace,
      attrs: { type: "button" },
    });
    keepDestinationFocus(backspaceButton);
    backspaceButton.addEventListener("click", () => {
      const [start, end] = destinationRange();
      if (start !== end) {
        editDestination("", start, end);
      } else if (start > 0) {
        editDestination("", start - 1, start);
      }
    });

    const clearButton = el("button", {
      className: "key key-clear",
      text: TEXT.action.clear,
      attrs: { type: "button" },
    });
    keepDestinationFocus(clearButton);
    clearButton.addEventListener("click", () => {
      inputs.destination.value = "";
      // 與手動編輯一致：input listener 清掉 aria-invalid、aria-describedby 與對應 error。
      inputs.destination.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const padActions = el("div", { className: "pad-actions" });
    padActions.append(backspaceButton, clearButton);
    dialerPanel.append(panelHeading, dialerFields, pad, padActions);

    const statusEl = statusLine();
    const timerEl = timerLine();
    const primaryEl = el("button", {
      className: "primary",
      text: TEXT.action.start,
      attrs: { type: "button" },
    });
    const muteEl = el("button", {
      className: "mute",
      text: TEXT.action.mute,
      attrs: { type: "button", "aria-pressed": "false" },
    });
    muteEl.disabled = true;
    const dock = callDock({ statusEl, timerEl, primaryEl, muteEl, destinationEl });
    dialerColumn.append(dialerPanel, errorEl);

    const detailsAttrs = window.matchMedia("(min-width: 901px)").matches ? { open: "" } : {};
    const details = el("details", { className: "connection-details", attrs: detailsAttrs });
    const detailsContent = el("div", { className: "details-content" });
    const settingsFields = el("div", { className: "fields" });
    ["sipUri", "password", "wssUrl", "stunUrl"].forEach((key) => addField(key, settingsFields));
    detailsContent.append(
      settingsFields,
      el("p", { className: "field-note", text: TEXT.privacy }),
    );
    details.append(el("summary", { text: TEXT.settingsTitle }), detailsContent);

    layout.append(dialerColumn, details);
    const audioEl = remoteAudio();
    stage.append(header, dock, layout, audioEl);
    app.append(stage);
    setupDockViewport(stage, dock);

    const lockables = [
      ...Object.values(inputs),
      ...padButtons,
      backspaceButton,
      clearButton,
    ];
    const getConfig = () => {
      const read = (key, trim = true) => (trim ? inputs[key].value.trim() : inputs[key].value);
      const config = {
        sipUri: read("sipUri"),
        password: read("password", false),
        wssUrl: read("wssUrl"),
        destination: read("destination"),
        stunUrl: read("stunUrl"),
      };
      Object.values(inputs).forEach((input) => input.removeAttribute("aria-invalid"));
      const missing = REQUIRED_KEYS.find((key) => config[key].trim() === "");
      if (missing) {
        details.open = true;
        errors.show("required", inputs[missing]);
        return null;
      }
      if (!isValidSipUri(config.sipUri)) {
        details.open = true;
        errors.show("invalidSipUri", inputs.sipUri);
        return null;
      }
      if (!isValidWssUrl(config.wssUrl)) {
        details.open = true;
        errors.show("invalidWssUrl", inputs.wssUrl);
        return null;
      }
      const destination = resolveDestination(config.destination, config.sipUri);
      if (!destination) {
        errors.show("invalidDestination", inputs.destination);
        return null;
      }
      config.destination = destination;
      errors.clear();
      return config;
    };

    const view = createCallView({
      stage,
      statusEl,
      timerEl,
      dockEl: dock,
      primaryEl,
      muteEl,
    });

    // 建立模式 B 時即擋下非安全來源：primary 停用，且不建立 UA、不呼叫 getUserMedia。
    if (!hasMediaCapture()) {
      primaryEl.disabled = true;
      errors.show("insecureContext", primaryEl, { focus: false });
    }

    createPhone({
      view,
      primaryEl,
      muteEl,
      errors,
      audioEl,
      getConfig,
      onActiveChange: (busy) => {
        lockables.forEach((node) => {
          node.disabled = busy;
        });
      },
    });
  };

  document.title = TEXT.title;

  const rawConfig = window.WEB_PHONE_CONFIG;
  if (isModeAConfig(rawConfig)) {
    buildModeA(
      Object.freeze({
        sipUri: String(rawConfig.sipUri),
        password: String(rawConfig.password),
        wssUrl: String(rawConfig.wssUrl),
        destination: String(rawConfig.destination),
        stunUrl: rawConfig.stunUrl == null ? "" : String(rawConfig.stunUrl),
      })
    );
  } else {
    buildModeB();
  }
})();
