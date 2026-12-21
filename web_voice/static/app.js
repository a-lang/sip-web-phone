/* 雙模式入口：window.WEB_PHONE_CONFIG 形狀正確 → 模式 A；其餘 → 模式 B（完整撥盤）。
 *
 * 模式 A 的 DOM 契約：0 個 input、恰好 4 個 button（撥打、靜音、接聽、拒絕）、
 * 1 個無 controls 的 audio。模式專屬 DOM 全部在此產生，index.html 只留 shell。
 * 憑證只活在 closure：不寫進 DOM、console、localStorage、URL 或日誌。JsSIP 內建 debug
 * 會列印設定，因此在建立任何 JsSIP 物件前先整組關閉。
 *
 * UA 一旦建立就保持註冊：掛斷只清 session 與串流，待命（已註冊）即可收來電。
 * 通話 UI 只有一個來源：createCallView 的 phase／muted／elapsedSeconds／registered／
 * caller 狀態。SIP 事件只透過 view 方法改變畫面；session 延遲事件以 epoch 作廢。
 */
(() => {
  "use strict";

  // 核心邏輯與唯一文案來源都在 core.js；app.js 只消費它。
  const C = window.SWP_CORE;
  const {
    REQUIRED_KEYS,
    FIELD_ERRORS,
    AUTH_STATUS,
    AUTH_CAUSES,
    MEDIA_PERMISSION_CAUSES,
    MEDIA_CAUSES,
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
    validateConnectionConfig,
    classifyRegistrationFailure,
    classifySessionFailure,
    formatElapsed,
  } = C;
  let lang = document.documentElement.lang === "en" ? "en" : "zh-Hant";
  let TEXT = I18N[lang];
  const tr = (path) => t(lang, path);

  // 語言切換只改文字節點與各 view 的重繪，不重建 DOM，輸入值與通話狀態因此保留。
  const textRefreshers = [];
  const onTextChange = (fn) => textRefreshers.push(fn);
  const applyText = () => {
    TEXT = I18N[lang];
    document.documentElement.lang = lang;
    document.title = TEXT.title;
    document.querySelectorAll("[data-i18n]").forEach((node) => {
      node.textContent = tr(node.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((node) => {
      node.placeholder = tr(node.dataset.i18nPh);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
      node.setAttribute("aria-label", tr(node.dataset.i18nAria));
    });
    textRefreshers.forEach((fn) => fn());
  };

  const MEDIA = { audio: true, video: false };
  // 來電鈴聲：440+480Hz 雙音（北美食機鈴聲），2 秒響／4 秒停。
  const RING_TONES = [440, 480];
  const RING_VOLUME = 0.12;
  const RING_ON_MS = 2000;
  const RING_OFF_MS = 4000;
  const PHASES = new Set(["idle", "registering", "dialing", "incoming", "inCall", "ended", "failed"]);
  const BUSY_PHASES = new Set(["registering", "dialing", "incoming", "inCall"]);
  const CALL_ERROR_ID = "call-error";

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
    let lastKey = null;
    let lastTarget = null;

    const unlink = () => {
      if (described) described.removeAttribute("aria-describedby");
      described = null;
    };

    const clear = () => {
      unlink();
      lastKey = null;
      lastTarget = null;
      errorEl.textContent = "";
      delete errorEl.dataset.error;
    };

    const show = (key, target, { focus = true } = {}) => {
      unlink();
      lastKey = key;
      lastTarget = target || null;
      errorEl.textContent = TEXT.error[key];
      errorEl.dataset.error = key;
      if (target) {
        target.setAttribute("aria-describedby", errorEl.id);
        if (FIELD_ERRORS.has(key)) target.setAttribute("aria-invalid", "true");
        described = target;
        if (focus && document.activeElement !== target) target.focus();
      }
    };

    // 語言切換後以同一組 key／target 重寫文案；不搶焦點。
    const refresh = () => {
      if (!lastKey) return;
      show(lastKey, lastTarget, { focus: false });
    };

    // 使用者修正被標記的欄位時，清掉該欄的 invalid 與對應錯誤；
    // 其他欄位的編輯不動目前錯誤，下一次 submit 會重新驗證全部欄位。
    const release = (node) => {
      if (described !== node) return;
      if (!FIELD_ERRORS.has(errorEl.dataset.error)) return;
      clear();
    };

    return { show, clear, release, refresh };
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
      attrs: {
        role: "timer",
        "aria-live": "off",
        "data-i18n-aria": "timer.label",
        "aria-label": TEXT.timer.label,
      },
    });

  // 目的地摘要只放隱私安全文案（不顯示 SIP URI／號碼），由 mode 決定是否傳入。
  const destinationLine = (text, i18nKey) =>
    el("p", {
      className: "destination",
      text,
      attrs: i18nKey ? { "data-i18n": i18nKey } : undefined,
    });

  // 來電號碼列：文字由 view.setCaller 寫入，只在 incoming phase 由 CSS 顯示。
  const callerLine = () => el("p", { className: "caller" });

  // 來電顯示：From URI 的 user 部分（來電號碼）；無 user 才退回完整 URI。
  const callerLabel = (session) => {
    const identity = session && session.remote_identity;
    const uri = identity && identity.uri;
    if (!uri) return "";
    if (typeof uri.user === "string" && uri.user !== "") return uri.user;
    return String(uri);
  };

  const brand = () => {
    const node = el("div", { className: "brand" });
    node.append(
      el("span", { className: "brand-mark", attrs: { "aria-hidden": "true" } }),
      el("span", { text: TEXT.title, attrs: { "data-i18n": "title" } }),
    );
    return node;
  };

  const remoteAudio = () =>
    el("audio", { attrs: { hidden: "", autoplay: "", playsinline: "" } });

  // 單一 call chrome：status、可選 destination／caller、timer、primary、可選 register、
  // accept／reject、mute 只存在這一組 DOM；外撥與來電共用同一個 dock。
  const callDock = ({
    statusEl,
    timerEl,
    primaryEl,
    registerEl,
    muteEl,
    destinationEl,
    callerEl,
    acceptEl,
    rejectEl,
  }) => {
    const dock = el("section", {
      className: "call-dock",
      attrs: {
        "data-i18n-aria": "dockLabel",
        "aria-label": TEXT.dockLabel,
        "data-phase": "idle",
        "data-muted": "false",
      },
    });
    const meta = el("div", { className: "dock-meta" });
    const actions = el("div", { className: "actions" });
    meta.append(statusEl);
    if (destinationEl) meta.append(destinationEl);
    if (callerEl) meta.append(callerEl);
    meta.append(timerEl);
    actions.append(primaryEl);
    if (registerEl) actions.append(registerEl);
    actions.append(muteEl, acceptEl, rejectEl);
    dock.append(meta, actions);
    return dock;
  };

  // 固定 dock 貼著 visualViewport 底部：軟鍵盤開啟時把 dock 抬到鍵盤上方，並把剛聚焦的
  // 欄位捲到 dock 之上。不支援 visualViewport 時 CSS 只退回 safe-area bottom。
  const setupDockViewport = (stage, dock) => {
    const viewport = window.visualViewport;
    if (!viewport) return { update() {}, reveal() {} };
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
    return { update, reveal };
  };

  const disableDebug = () => {
    if (typeof JsSIP === "undefined" || typeof JsSIP.UA !== "function") return false;
    if (JsSIP.debug && typeof JsSIP.debug.disable === "function") JsSIP.debug.disable();
    return true;
  };


  // view 層唯一的 call state renderer。所有 UI 都由此渲染，呼叫端不得直接改按鈕或文字。
  const createCallView = ({
    stage,
    titleEl,
    statusEl,
    timerEl,
    dockEl,
    primaryEl,
    registerEl,
    acceptEl,
    rejectEl,
    muteEl,
    callerEl,
  }) => {
    const state = {
      phase: "idle",
      muted: false,
      elapsedSeconds: 0,
      registered: false,
      caller: "",
    };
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
        state.phase === "inCall" && state.muted
          ? TEXT.status.muted
          : state.phase === "idle" && state.registered
            ? TEXT.status.registered
            : TEXT.status[state.phase];
      statusEl.dataset.phase = state.phase;
      statusEl.dataset.muted = String(state.muted);
      renderTimer();
      primaryEl.textContent = busy ? TEXT.action.hangup : TEXT.action.start;
      // 非安全來源下不能被語言切換的重新渲染蓋回可點狀態。
      primaryEl.disabled = !hasMediaCapture();
      // 註冊鍵只在模式 B 存在：busy 期間停用，非安全來源永久停用。
      if (registerEl) {
        registerEl.textContent = TEXT.action.register;
        registerEl.disabled = busy || !hasMediaCapture();
      }
      if (acceptEl) {
        acceptEl.textContent = TEXT.action.accept;
        acceptEl.disabled = state.phase !== "incoming";
      }
      if (rejectEl) {
        rejectEl.textContent = TEXT.action.reject;
        rejectEl.disabled = state.phase !== "incoming";
      }
      if (muteEl) {
        muteEl.disabled = state.phase !== "inCall";
        muteEl.textContent = state.muted ? TEXT.action.unmute : TEXT.action.mute;
        muteEl.setAttribute("aria-pressed", String(state.muted));
      }
      if (callerEl) callerEl.textContent = state.caller;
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

    // 註冊旗標只改 idle 狀態列的文字（待命 ↔ 已註冊）。
    const setRegistered = (registered) => {
      state.registered = Boolean(registered);
      render();
    };

    // 來電號碼只在 incoming phase 由 CSS 顯示，其他 phase 由 CSS 隱藏。
    const setCaller = (caller) => {
      state.caller = typeof caller === "string" ? caller : "";
      render();
    };

    render();
    return { setPhase, setMuted, setRegistered, setCaller, render };
  };

  // 兩模式共用的通話核心。UA 建立後保持註冊：掛斷只清 session 與串流，不拆 UA；
  // 待命（已註冊）即可收來電。session 延遲事件以 epoch 作廢，UA 事件以 uaEpoch 作廢。
  const createPhone = ({
    view,
    primaryEl,
    registerEl,
    acceptEl,
    rejectEl,
    muteEl,
    errors,
    audioEl,
    getConfig,
    getRegisterConfig,
    onActiveChange,
    autoConnect,
  }) => {
    let ua = null;
    // 現行 UA 的連線設定指紋：模式 B 重送不同設定時重建 UA。
    let uaKey = null;
    let uaEpoch = 0;
    let connecting = false;
    let pendingDial = null;
    // STUN 設定屬於連線：外撥與來電接聽共用同一份。
    let pcConfig = undefined;
    let session = null;
    let epoch = 0;
    let remoteStream = null;
    let confirmed = false;
    let answered = false;
    let muted = false;
    // 註冊中／撥號中／來電中／通話中；主按鈕在這段期間是「掛斷」。
    let active = false;

    // 來電鈴聲：Web Audio 合成，隨 phase 進出自動啟停。AudioContext 在使用者从未
    // 互動的頁面會被 autoplay 政策擋下（模式 A 開頁即自動註冊的情境）：靜默失敗，
    // 視覺 UI 照常，不繞過。
    let ringCtx = null;
    let ringTimer = null;
    let ringNodes = null;

    const stopBurst = () => {
      if (!ringNodes) return;
      const [first, second, gain] = ringNodes;
      try {
        first.stop();
      } catch (_) {
        // 已結束。
      }
      try {
        second.stop();
      } catch (_) {
        // 已結束。
      }
      try {
        gain.disconnect();
      } catch (_) {
        // 已斷線。
      }
      ringNodes = null;
    };

    const ringBurst = () => {
      if (!ringCtx) return;
      if (ringCtx.state === "suspended" && typeof ringCtx.resume === "function") {
        const resumed = ringCtx.resume();
        if (resumed && typeof resumed.catch === "function") resumed.catch(() => {});
      }
      stopBurst();
      const gain = ringCtx.createGain();
      gain.gain.value = RING_VOLUME;
      gain.connect(ringCtx.destination);
      const end = ringCtx.currentTime + RING_ON_MS / 1000;
      ringNodes = [
        ...RING_TONES.map((freq) => {
          const osc = ringCtx.createOscillator();
          osc.frequency.value = freq;
          osc.connect(gain);
          osc.start();
          osc.stop(end);
          return osc;
        }),
        gain,
      ];
    };

    const startRing = () => {
      if (ringTimer !== null) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!ringCtx) {
        try {
          ringCtx = new Ctx();
        } catch (_) {
          return;
        }
      }
      ringBurst();
      ringTimer = setInterval(ringBurst, RING_ON_MS + RING_OFF_MS);
    };

    const stopRing = () => {
      if (ringTimer !== null) {
        clearInterval(ringTimer);
        ringTimer = null;
      }
      stopBurst();
    };

    // createPhone 內唯一的 phase 出口：來電進 incoming 即響鈴，離開任何 phase 都停。
    const setPhase = (phase) => {
      view.setPhase(phase);
      if (phase === "incoming") startRing();
      else stopRing();
    };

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

    // 清 session 與串流；UA 保持註冊不動。掛斷／結束都先遞增 epoch，
    // 舊 session 的延遲事件（terminate 可能同步觸發）靠它作廢。
    const endSession = () => {
      epoch += 1;
      session = null;
      answered = false;
      confirmed = false;
      muted = false;
      remoteStream = null;
      audioEl.srcObject = null;
      setBusy(false);
    };

    const release = () => {
      endSession();
      setPhase("ended");
      clearError();
    };

    const fail = (key, opts) => {
      endSession();
      setPhase("failed");
      if (errors) errors.show(key, primaryEl, opts);
    };

    // 拆 UA：先作廢其事件（uaEpoch 遞增），停註冊並清空待撥設定。
    const stopUa = () => {
      uaEpoch += 1;
      const current = ua;
      ua = null;
      uaKey = null;
      connecting = false;
      pendingDial = null;
      view.setRegistered(false);
      if (current) {
        try {
          current.stop();
        } catch (_) {
          // 已經停止。
        }
      }
    };

    const onConfirmed = (token) => {
      if (token !== epoch) return;
      confirmed = true;
      setPhase("inCall");
      if (remoteStream) {
        attachStream(remoteStream);
      } else {
        playRemote();
      }
    };

    const dial = (config) => {
      const currentUa = ua;
      if (!currentUa) return;
      const token = ++epoch;
      view.setCaller("");
      setBusy(true);
      setPhase("dialing");
      let created = null;
      try {
        created = currentUa.call(config.destination, {
          mediaConstraints: MEDIA,
          pcConfig,
          eventHandlers: {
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

    // 連線設定指紋：sipUri／password／ha1／realm／wssUrl／stunUrl 任一變更就重建 UA。
    const connectionKey = (config) =>
      [
        config.sipUri,
        config.password,
        config.ha1,
        config.realm,
        config.wssUrl,
        config.stunUrl,
      ].join("\u0000");

    // 來電：忙線直接以 486 回絕；待命則進 incoming，由接聽／拒絕按鈕處置。
    // incoming session 的 progress／accepted／confirmed originator 是 local，事件方向
    // 與外撥相反，因此不沿用外撥 handler，掛專屬的一組。
    const onIncoming = (incoming) => {
      if (active || session) {
        try {
          incoming.terminate({ status_code: 486 });
        } catch (_) {
          // 已結束。
        }
        return;
      }
      const token = ++epoch;
      session = incoming;
      setBusy(true);
      clearError();
      view.setCaller(callerLabel(incoming));
      setPhase("incoming");
      incoming.on("failed", (data) => {
        if (token !== epoch) return;
        const key = classifySessionFailure(data);
        if (key === "withdrawn") {
          // 對方取消或逾時未接：不是錯誤，靜默回到待命。
          endSession();
          setPhase("idle");
          return;
        }
        fail(key);
      });
      // ended 只在通話建立後出現（對方 BYE）；未接聽的消逝走 failed。
      incoming.on("ended", () => {
        if (token === epoch) release();
      });
      incoming.on("confirmed", () => onConfirmed(token));
      incoming.on("peerconnection", (data) => {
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
      });
    };

    // 建（或重建）UA 並註冊。dialConfig 非 null → 註冊完成後撥打；null → 只註冊待命。
    const buildUa = (config, dialConfig) => {
      stopUa();
      if (!disableDebug()) {
        fail("libraryMissing");
        return;
      }
      const token = uaEpoch;
      uaKey = connectionKey(config);
      pcConfig = config.stunUrl
        ? { iceServers: [{ urls: config.stunUrl }] }
        : undefined;
      connecting = true;
      pendingDial = dialConfig || null;
      setBusy(true);
      setPhase("registering");
      try {
        const uaOptions = {
          uri: config.sipUri,
          sockets: [new JsSIP.WebSocketInterface(config.wssUrl)],
          register: true,
          mediaConstraints: MEDIA,
        };
        const ha1 = typeof config.ha1 === "string" ? config.ha1.trim() : "";
        if (ha1) {
          uaOptions.ha1 = ha1;
          uaOptions.realm = config.realm;
        } else {
          uaOptions.password = config.password;
        }
        ua = new JsSIP.UA(uaOptions);
      } catch (_) {
        fail("registerNetworkFailed");
        return;
      }
      ua.on("registered", () => {
        if (token !== uaEpoch) return;
        view.setRegistered(true);
        if (!connecting) return;
        connecting = false;
        const dialing = pendingDial;
        pendingDial = null;
        if (dialing) {
          dial(dialing);
          return;
        }
        setBusy(false);
        setPhase("idle");
      });
      ua.on("unregistered", () => {
        if (token !== uaEpoch) return;
        view.setRegistered(false);
      });
      ua.on("registrationFailed", (data) => {
        if (token !== uaEpoch) return;
        const key = classifyRegistrationFailure(data);
        // 註冊失敗的 UA 收不到來電，直接拆除；下一次送出時重建。
        stopUa();
        fail(key);
      });
      ua.on("newRTCSession", (data) => {
        if (token !== uaEpoch) return;
        if (!data || data.originator !== "remote" || !data.session) return;
        onIncoming(data.session);
      });
      ua.start();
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
      clearError();
      unlockAudio();
      if (ua && uaKey === connectionKey(config)) {
        dial(config);
        return;
      }
      // 無 UA 或連線設定變更：建（重建）UA，註冊完成後撥打。
      buildUa(config, config);
    };

    // 同一個主按鈕：待命時撥打，註冊中／撥號中／通話中則掛斷（incoming 時由 CSS 隱藏）。
    const hangup = () => {
      if (!session) {
        // 註冊中取消：未註冊完成的 UA 整組拆除，下一次送出時重建。
        stopUa();
        endSession();
        setPhase("idle");
        clearError();
        return;
      }
      const current = session;
      endSession();
      try {
        current.terminate();
      } catch (_) {
        // 已經結束。
      }
      setPhase("idle");
      clearError();
    };

    primaryEl.addEventListener("click", () => {
      if (active) {
        hangup();
        return;
      }
      start();
    });

    // 註冊：只驗連線欄位（不含目的地），一律重建 UA 並註冊待命，不自動撥號。
    if (registerEl) {
      registerEl.addEventListener("click", () => {
        if (active || typeof getRegisterConfig !== "function") return;
        // 防禦性檢查：view render 已停用非安全來源的註冊鍵，不依賴初始 disabled。
        if (!hasMediaCapture()) return;
        const config = getRegisterConfig();
        if (!config) return;
        clearError();
        buildUa(config, null);
      });
    }

    // 接聽：answer() 必須在手勢內同步呼叫（getUserMedia 手勢限制），不得延後。
    acceptEl.addEventListener("click", () => {
      const current = session;
      if (!current || answered) return;
      unlockAudio();
      try {
        current.answer({ mediaConstraints: MEDIA, pcConfig });
      } catch (_) {
        // session 已被結束：ended／failed handler 已善後。
        return;
      }
      answered = true;
      setPhase("dialing");
    });

    // 拒絕：未接聽的 incoming 以 603 Decline 回絕。
    rejectEl.addEventListener("click", () => {
      const current = session;
      if (!current || answered) return;
      endSession();
      try {
        current.terminate({ status_code: 603 });
      } catch (_) {
        // 已經結束。
      }
      setPhase("idle");
      clearError();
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

    // 模式 A：頁面載入即建 UA 註冊待命（之後 idle 可收來電）；JsSIP 缺失不搶焦點。
    if (autoConnect && hasMediaCapture()) {
      if (!disableDebug()) fail("libraryMissing", { focus: false });
      else buildUa(autoConnect, null);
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
      el("p", { className: "eyebrow", text: TEXT.eyebrow, attrs: { "data-i18n": "eyebrow" } }),
      titleEl,
      el("p", { className: "lede", text: TEXT.callSubtitle, attrs: { "data-i18n": "callSubtitle" } }),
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
    const acceptEl = el("button", {
      className: "accept",
      text: TEXT.action.accept,
      attrs: { type: "button" },
    });
    const rejectEl = el("button", {
      className: "reject",
      text: TEXT.action.reject,
      attrs: { type: "button" },
    });
    acceptEl.disabled = true;
    rejectEl.disabled = true;
    const callerEl = callerLine();
    const dock = callDock({
      statusEl,
      timerEl,
      primaryEl,
      muteEl,
      callerEl,
      acceptEl,
      rejectEl,
      destinationEl: destinationLine(TEXT.destinationSummary, "destinationSummary"),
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
      acceptEl,
      rejectEl,
      callerEl,
      muteEl,
    });
    onTextChange(() => {
      view.render();
      errors.refresh();
    });

    // 憑證驗證先於 insecureContext 檢查執行；單一錯誤節點後寫覆蓋前寫，
    // 讓瀏覽器擋下的 insecureContext 在並存時優先顯示。
    const credentials = validateModeACredentials(config);
    if (!credentials.ok) {
      primaryEl.disabled = true;
      errors.show(credentials.key, primaryEl, { focus: false });
    }

    // 與模式 B 一致：建立時即擋下非安全來源，避免使用者點擊後才失敗。
    if (!hasMediaCapture()) {
      primaryEl.disabled = true;
      errors.show("insecureContext", primaryEl, { focus: false });
    }

    createPhone({
      view,
      primaryEl,
      acceptEl,
      rejectEl,
      muteEl,
      errors,
      audioEl,
      getConfig: () => config,
      autoConnect: credentials.ok ? config : null,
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
      el("p", { className: "eyebrow", text: TEXT.eyebrow, attrs: { "data-i18n": "eyebrow" } }),
      el("h1", {
        className: "panel-title",
        text: TEXT.dialerTitle,
        attrs: { id: "mode-b-title", "data-i18n": "dialerTitle" },
      }),
      el("p", {
        className: "panel-copy",
        text: TEXT.dialerSubtitle,
        attrs: { "data-i18n": "dialerSubtitle" },
      }),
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
      attrs["data-i18n-ph"] = `hints.${key}`;
      if (TEXT.hints[key]) attrs.placeholder = TEXT.hints[key];
      const input = el("input", { attrs });
      input.addEventListener("input", () => {
        input.removeAttribute("aria-invalid");
        errors.release(input);
      });
      const field = el("div", { className: "field" });
      field.append(
        el("label", {
          text: TEXT.fields[key],
          attrs: { for: id, "data-i18n": `fields.${key}` },
        }),
        input,
      );
      parent.append(field);
      inputs[key] = input;
    };

    const dialerFields = el("div", { className: "fields dialer-fields" });
    addField("destination", dialerFields);
    // dock 只呈現安全摘要：不論目的欄內容為何都不鏡射原始 SIP URI／號碼，
    // 避免共享螢幕時外洩；原始值仍留在輸入欄供驗證與撥號使用。
    const destinationEl = destinationLine(TEXT.destinationEmpty);
    const syncDestination = () => {
      const hasValue = inputs.destination.value.trim() !== "";
      destinationEl.textContent = hasValue ? TEXT.destinationSummary : TEXT.destinationEmpty;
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
    const padButtons = TEXT.pad.map((key, index) => {
      const button = el("button", { className: "key", attrs: { type: "button" } });
      button.append(
        el("span", { className: "key-number", text: key }),
        el("span", { className: "key-letters", text: PAD_LETTERS[index] }),
      );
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
      attrs: { type: "button", "data-i18n": "action.backspace" },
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
      attrs: { type: "button", "data-i18n": "action.clear" },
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
    const registerEl = el("button", {
      className: "register",
      text: TEXT.action.register,
      attrs: { type: "button" },
    });
    const muteEl = el("button", {
      className: "mute",
      text: TEXT.action.mute,
      attrs: { type: "button", "aria-pressed": "false" },
    });
    muteEl.disabled = true;
    const acceptEl = el("button", {
      className: "accept",
      text: TEXT.action.accept,
      attrs: { type: "button" },
    });
    const rejectEl = el("button", {
      className: "reject",
      text: TEXT.action.reject,
      attrs: { type: "button" },
    });
    acceptEl.disabled = true;
    rejectEl.disabled = true;
    const callerEl = callerLine();
    const dock = callDock({
      statusEl,
      timerEl,
      primaryEl,
      registerEl,
      muteEl,
      destinationEl,
      callerEl,
      acceptEl,
      rejectEl,
    });
    dialerColumn.append(dialerPanel, errorEl);

    const detailsAttrs = window.matchMedia("(min-width: 901px)").matches ? { open: "" } : {};
    const details = el("details", { className: "connection-details", attrs: detailsAttrs });
    const detailsContent = el("div", { className: "details-content" });
    const settingsFields = el("div", { className: "fields" });
    ["sipUri", "password", "wssUrl", "stunUrl"].forEach((key) => addField(key, settingsFields));
    detailsContent.append(
      settingsFields,
      el("p", { className: "field-note", text: TEXT.privacy, attrs: { "data-i18n": "privacy" } }),
    );
    details.append(
      el("summary", { text: TEXT.settingsTitle, attrs: { "data-i18n": "settingsTitle" } }),
      detailsContent,
    );

    layout.append(dialerColumn, details);
    const audioEl = remoteAudio();
    stage.append(header, dock, layout, audioEl);
    app.append(stage);
    const dockViewport = setupDockViewport(stage, dock);

    // 連線設定的初始開合只在建立時判斷一次，resize／旋轉後必須與 dock 的響應式行為同步。
    const wideQuery = window.matchMedia("(min-width: 901px)");
    let wasWide = wideQuery.matches;
    const syncDetailsOpen = () => {
      const wide = wideQuery.matches;
      if (wide === wasWide) return;
      wasWide = wide;
      // 有錯誤正在顯示時保持展開，否則使用者會看不到待修正的欄位。
      details.open = errorEl.textContent.trim() !== "" ? true : wide;
      requestAnimationFrame(() => {
        dockViewport.update();
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.matches("input, summary")) {
          dockViewport.reveal(active);
        }
      });
    };
    window.addEventListener("resize", syncDetailsOpen);

    const lockables = [
      ...Object.values(inputs),
      ...padButtons,
      backspaceButton,
      clearButton,
    ];
    const getConfig = () => {
      const read = (key, trim = true) => (trim ? inputs[key].value.trim() : inputs[key].value);
      const raw = {
        sipUri: read("sipUri"),
        password: read("password", false),
        wssUrl: read("wssUrl"),
        destination: read("destination"),
        stunUrl: read("stunUrl"),
      };
      Object.values(inputs).forEach((input) => input.removeAttribute("aria-invalid"));
      const result = validateConfig(raw);
      if (!result.ok) {
        if (result.key !== "invalidDestination") details.open = true;
        errors.show(result.key, inputs[result.field]);
        return null;
      }
      errors.clear();
      return result.config;
    };

    // 註冊鍵用：只驗連線欄位（sipUri／password／wssUrl／stunUrl），不含目的地；
    // 錯誤一律展開連線設定讓使用者看到被標記的欄位。
    const getRegisterConfig = () => {
      const read = (key, trim = true) => (trim ? inputs[key].value.trim() : inputs[key].value);
      const raw = {
        sipUri: read("sipUri"),
        password: read("password", false),
        wssUrl: read("wssUrl"),
        stunUrl: read("stunUrl"),
      };
      Object.values(inputs).forEach((input) => input.removeAttribute("aria-invalid"));
      const result = validateConnectionConfig(raw);
      if (!result.ok) {
        details.open = true;
        errors.show(result.key, inputs[result.field]);
        return null;
      }
      errors.clear();
      return result.config;
    };

    const view = createCallView({
      stage,
      statusEl,
      timerEl,
      dockEl: dock,
      primaryEl,
      registerEl,
      acceptEl,
      rejectEl,
      callerEl,
      muteEl,
    });
    onTextChange(() => {
      view.render();
      errors.refresh();
      syncDestination();
    });

    // 建立模式 B 時即擋下非安全來源：primary 停用，且不建立 UA、不呼叫 getUserMedia。
    if (!hasMediaCapture()) {
      primaryEl.disabled = true;
      errors.show("insecureContext", primaryEl, { focus: false });
    }

    createPhone({
      view,
      primaryEl,
      registerEl,
      acceptEl,
      rejectEl,
      muteEl,
      errors,
      audioEl,
      getConfig,
      getRegisterConfig,
      onActiveChange: (busy) => {
        lockables.forEach((node) => {
          node.disabled = busy;
        });
      },
    });
  };

  const themeSelect = document.getElementById("theme-select");
  const langSelect = document.getElementById("lang-select");

  const setTheme = (theme) => {
    const next = THEMES.includes(theme) ? theme : "paper";
    document.documentElement.dataset.theme = next;
    document.getElementById("theme-paper").disabled = next !== "paper";
    document.getElementById("theme-industrial").disabled = next !== "industrial";
    document.getElementById("theme-glass").disabled = next !== "glass";
    try {
      localStorage.setItem("swp.theme", next);
    } catch (_) {
      // 偏好不可用時仍套用本次選擇。
    }
  };

  const setLang = (value) => {
    lang = LANGUAGES.includes(value) ? value : "zh-Hant";
    try {
      localStorage.setItem("swp.lang", lang);
    } catch (_) {
      // 偏好不可用時仍套用本次選擇。
    }
    applyText();
  };

  if (themeSelect && langSelect) {
    themeSelect.value = document.documentElement.dataset.theme || "paper";
    langSelect.value = lang;
    themeSelect.addEventListener("change", (event) => setTheme(event.target.value));
    langSelect.addEventListener("change", (event) => setLang(event.target.value));
  }

  // 初始 aria-label 也跟隨目前語系。
  applyText();

  document.title = TEXT.title;

  const rawConfig = window.WEB_PHONE_CONFIG;
  if (isModeAConfig(rawConfig)) {
    buildModeA(
      Object.freeze({
        sipUri: String(rawConfig.sipUri),
        password: rawConfig.password == null ? "" : String(rawConfig.password),
        ha1: rawConfig.ha1 == null ? "" : String(rawConfig.ha1),
        realm: rawConfig.realm == null ? "" : String(rawConfig.realm),
        wssUrl: String(rawConfig.wssUrl),
        destination: String(rawConfig.destination),
        stunUrl: rawConfig.stunUrl == null ? "" : String(rawConfig.stunUrl),
      })
    );
  } else {
    buildModeB();
  }
})();
