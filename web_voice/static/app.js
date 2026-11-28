/* 雙模式入口：window.WEB_PHONE_CONFIG 形狀正確 → 模式 A（兩鍵）；其餘 → 模式 B（完整撥盤）。
 *
 * 模式 A 的 DOM 契約：0 個 input、恰好 2 個 button、1 個無 controls 的 audio。模式專屬
 * DOM 全部在此產生，index.html 只留 shell。
 * 憑證只活在 closure：不寫進 DOM、console、localStorage、URL 或日誌。JsSIP 內建 debug
 * 會列印設定，因此在建立任何 JsSIP 物件前先整組關閉。
 */
(() => {
  "use strict";

  // 唯一文案來源（DESIGN §8）：所有使用者可見文字都從這裡取。
  const TEXT = {
    title: "語音撥號",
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
      clear: "清除",
    },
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
      destination: "sip:echo@example.org",
      stunUrl: "stun:stun.example.org:3478",
    },
    pad: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"],
    error: {
      required: "請補齊必填欄位：SIP URI、密碼、WSS URL、目的 URI。",
      callFailed: "撥號失敗，請確認 SIP 設定與網路連線。",
    },
    bubbles: ["好的，稍後回覆。", "收到，我看一下。", "明天再聊。", "我先確認時間。"],
  };

  const MEDIA = { audio: true, video: false };
  const REQUIRED_KEYS = ["sipUri", "password", "wssUrl", "destination"];

  const isModeAConfig = (value) => {
    if (!value || typeof value !== "object") return false;
    if (!REQUIRED_KEYS.every((key) => typeof value[key] === "string" && value[key].trim() !== "")) {
      return false;
    }
    return value.stunUrl == null || typeof value.stunUrl === "string";
  };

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

  const statusLine = () =>
    el("p", { className: "status", text: TEXT.status.idle, attrs: { role: "status" } });

  const remoteAudio = () =>
    el("audio", { attrs: { hidden: "", autoplay: "", playsinline: "" } });

  const disableDebug = () => {
    if (typeof JsSIP === "undefined") return false;
    if (JsSIP.debug && typeof JsSIP.debug.disable === "function") JsSIP.debug.disable();
    return true;
  };

  // 兩模式共用的通話核心：REGISTER → INVITE → 遠端音訊 → 靜音 → 掛斷 → teardown。
  const createPhone = ({ statusEl, primaryEl, muteEl, errorEl, audioEl, getConfig, onActiveChange }) => {
    let ua = null;
    let session = null;
    let remoteStream = null;
    let confirmed = false;
    let muted = false;
    // 註冊中／撥號中／通話中；主按鈕在這段期間是「掛斷」。
    let active = false;
    // 每次撥打／收線都遞增；舊 UA／session 的延遲事件靠它作廢。
    let epoch = 0;

    const setStatus = (key) => {
      statusEl.textContent = TEXT.status[key];
    };

    const setError = (key) => {
      if (errorEl) errorEl.textContent = key ? TEXT.error[key] : "";
    };

    const setIdle = () => {
      active = false;
      primaryEl.textContent = TEXT.action.start;
      primaryEl.disabled = false;
      if (muteEl) muteEl.disabled = true;
      if (onActiveChange) onActiveChange(false);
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
      setIdle();
    };

    const fail = () => {
      teardown();
      setStatus("failed");
      setError("callFailed");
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
      setStatus("idle");
      setError(null);
    };

    const release = () => {
      teardown();
      setStatus("ended");
      setError(null);
    };

    const onConfirmed = (token) => {
      if (token !== epoch) return;
      confirmed = true;
      setStatus("inCall");
      if (muteEl) muteEl.disabled = false;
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
              if (token === epoch) setStatus("dialing");
            },
            failed: () => {
              if (token === epoch) fail();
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
                  fail();
                }
              });
            },
          },
        });
      } catch (_) {
        fail();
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
        fail();
        return;
      }
      session = created;
    };

    const start = () => {
      if (active) return;
      const config = getConfig();
      if (!config) {
        setError("required");
        return;
      }
      const token = ++epoch;
      active = true;
      primaryEl.textContent = TEXT.action.hangup;
      if (muteEl) muteEl.disabled = true;
      if (onActiveChange) onActiveChange(true);
      setError(null);
      unlockAudio();
      setStatus("registering");
      if (!disableDebug()) {
        fail();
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
        fail();
        return;
      }
      ua.on("registered", () => {
        if (token !== epoch || !ua || session) return;
        startCall(token, config);
      });
      ua.on("registrationFailed", () => {
        if (token === epoch) fail();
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
          setStatus("inCall");
        } else {
          session.mute({ audio: true });
          muted = true;
          setStatus("muted");
        }
      });
    }
  };

  const buildModeA = (config) => {
    document.body.classList.add("mode-a");
    const app = document.getElementById("app");

    const backdrop = el("div", { className: "backdrop", attrs: { "aria-hidden": "true" } });
    TEXT.bubbles.forEach((text, index) => {
      backdrop.append(el("div", { className: `bubble bubble-${index + 1}`, text }));
    });

    const stage = el("main", { className: "stage" });
    const statusEl = statusLine();

    const actions = el("div", { className: "actions" });
    const primaryEl = el("button", {
      className: "primary",
      text: TEXT.action.start,
      attrs: { type: "button" },
    });
    const muteEl = el("button", {
      className: "mute",
      text: TEXT.action.mute,
      attrs: { type: "button" },
    });
    muteEl.disabled = true;
    actions.append(primaryEl, muteEl);

    const audioEl = remoteAudio();
    stage.append(statusEl, actions, audioEl);
    app.append(backdrop, stage);

    createPhone({
      statusEl,
      primaryEl,
      muteEl,
      audioEl,
      getConfig: () => config,
    });
  };

  const buildModeB = () => {
    document.body.classList.add("mode-b");
    const app = document.getElementById("app");

    const stage = el("main", { className: "stage" });
    const statusEl = statusLine();
    const errorEl = el("p", { className: "error", attrs: { role: "alert" } });

    const fields = el("div", { className: "fields" });
    const inputs = {};
    const addField = (key) => {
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
      const field = el("div", { className: "field" });
      field.append(el("label", { text: TEXT.fields[key], attrs: { for: id } }), input);
      fields.append(field);
      inputs[key] = input;
    };
    ["sipUri", "password", "wssUrl", "destination", "stunUrl"].forEach(addField);

    // 撥盤只有一組數字鍵，寫進目的欄；清除鍵只清空目的欄。
    const pad = el("div", { className: "pad" });
    const padButtons = TEXT.pad.map((key) => {
      const button = el("button", { className: "key", text: key, attrs: { type: "button" } });
      button.addEventListener("click", () => {
        inputs.destination.value += key;
      });
      pad.append(button);
      return button;
    });
    const clearButton = el("button", {
      className: "key key-clear",
      text: TEXT.action.clear,
      attrs: { type: "button" },
    });
    clearButton.addEventListener("click", () => {
      inputs.destination.value = "";
    });
    pad.append(clearButton);

    const actions = el("div", { className: "actions" });
    const primaryEl = el("button", {
      className: "primary",
      text: TEXT.action.start,
      attrs: { type: "button" },
    });
    actions.append(primaryEl);

    const audioEl = remoteAudio();
    stage.append(statusEl, errorEl, fields, pad, actions, audioEl);
    app.append(stage);

    const lockables = [...Object.values(inputs), ...padButtons, clearButton];
    const getConfig = () => {
      const read = (key, trim = true) => (trim ? inputs[key].value.trim() : inputs[key].value);
      const config = {
        sipUri: read("sipUri"),
        password: read("password", false),
        wssUrl: read("wssUrl"),
        destination: read("destination"),
        stunUrl: read("stunUrl"),
      };
      const complete = REQUIRED_KEYS.every((key) => config[key].trim() !== "");
      return complete ? config : null;
    };

    createPhone({
      statusEl,
      primaryEl,
      errorEl,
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
