/* G3：REGISTER → INVITE → 遠端音訊 → 靜音；主按鈕依狀態切換「開始撥打／掛斷」。
 *
 * 狀態只顯示粗粒度文字。vendored JsSIP 3.13.9（MIT）。/api/config 的內容（含密碼）
 * 只活在這個 closure 內，不寫進 DOM、不寫入 console，也不進任何日誌。JsSIP 內建
 * debug 會列印設定（密碼欄位除外），因此在建立任何 JsSIP 物件前先整組關閉。
 */
(() => {
  "use strict";

  const statusEl = document.getElementById("status");
  const startButton = document.getElementById("start");
  const muteButton = document.getElementById("mute");
  const remoteAudio = document.getElementById("remoteAudio");

  const MEDIA = { audio: true, video: false };
  const LABEL_DIAL = "開始撥打";
  const LABEL_HANGUP = "掛斷";

  let ua = null;
  let session = null;
  let remoteStream = null;
  let confirmed = false;
  let muted = false;
  // 註冊中／撥號中／通話中；主按鈕在這段期間是「掛斷」。
  let active = false;
  // 每次撥打／收線都遞增；舊 UA／session 的延遲事件靠它作廢。
  let epoch = 0;

  const setStatus = (text) => {
    statusEl.textContent = text;
  };

  const playRemote = () => {
    const result = remoteAudio.play();
    if (result && typeof result.catch === "function") {
      result.catch(() => {});
    }
  };

  // 按鍵手勢內先讓 audio 元素取得播放許可，confirmed 後的 play() 才不會被
  // autoplay 政策擋下。空 MediaStream 只是解鎖用，confirmed／track 時會被換掉。
  const unlockAudio = () => {
    try {
      if (!remoteAudio.srcObject) {
        remoteAudio.srcObject = new MediaStream();
      }
    } catch (_) {
      // 沒有 MediaStream 建構子的瀏覽器：直接試 play()。
    }
    playRemote();
  };

  const attachStream = (stream) => {
    if (!stream) return;
    remoteStream = stream;
    if (!confirmed) return;
    remoteAudio.srcObject = stream;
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
    remoteAudio.srcObject = null;
    muteButton.disabled = true;
    active = false;
    startButton.textContent = LABEL_DIAL;
    startButton.disabled = false;
  };

  const fail = () => {
    teardown();
    setStatus("失敗");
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
    setStatus("待命");
  };

  const release = () => {
    teardown();
    setStatus("待命");
  };

  const onConfirmed = (token) => {
    if (token !== epoch) return;
    confirmed = true;
    setStatus("通話中");
    muteButton.disabled = false;
    if (remoteStream) {
      attachStream(remoteStream);
    } else {
      playRemote();
    }
  };

  const startCall = (token, config) => {
    const pcConfig = config.stunUrl
      ? { iceServers: [{ urls: config.stunUrl }] }
      : undefined;
    try {
      const created = ua.call(config.destination, {
        mediaConstraints: MEDIA,
        pcConfig,
        eventHandlers: {
          progress: () => {
            if (token === epoch) setStatus("撥號中");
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
    } catch (_) {
      fail();
    }
  };

  const dial = async () => {
    if (active) return;
    const token = ++epoch;
    active = true;
    startButton.textContent = LABEL_HANGUP;
    muteButton.disabled = true;
    unlockAudio();
    setStatus("註冊中");
    try {
      const response = await fetch("/api/config", { cache: "no-store" });
      if (!response.ok) throw new Error("config request failed");
      const config = await response.json();
      if (token !== epoch) return;
      if (typeof JsSIP === "undefined") throw new Error("JsSIP missing");
      if (typeof JsSIP.debug !== "undefined" && typeof JsSIP.debug.disable === "function") {
        JsSIP.debug.disable();
      }
      ua = new JsSIP.UA({
        uri: config.sipUri,
        password: config.password,
        sockets: [new JsSIP.WebSocketInterface(config.wssUrl)],
        register: true,
        mediaConstraints: MEDIA,
      });
      ua.on("registered", () => {
        if (token !== epoch || !ua || session) return;
        startCall(token, config);
      });
      ua.on("registrationFailed", () => {
        if (token === epoch) fail();
      });
      ua.start();
    } catch (_) {
      if (token === epoch) fail();
    }
  };

  // 同一個主按鈕：待命時撥打，註冊中／撥號中／通話中則掛斷。
  const onPrimary = () => {
    if (active) {
      hangup();
      return;
    }
    return dial();
  };

  startButton.addEventListener("click", onPrimary);
  muteButton.addEventListener("click", () => {
    if (!session || !confirmed) return;
    if (muted) {
      session.unmute({ audio: true });
      muted = false;
      setStatus("通話中");
    } else {
      session.mute({ audio: true });
      muted = true;
      setStatus("靜音中");
    }
  });
})();
