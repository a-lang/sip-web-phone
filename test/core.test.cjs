"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const C = require("../web_voice/static/core.js");

const baseConfig = () => ({
  sipUri: "sip:1000@example.org",
  password: "secret",
  wssUrl: "wss://example.org/ws",
  destination: "710",
  stunUrl: "",
});

test("isModeAConfig: 四欄非空 + stunUrl 空字串 → true", () => {
  assert.equal(
    C.isModeAConfig({
      sipUri: "sip:1000@example.org",
      password: "pw",
      wssUrl: "wss://example.org",
      destination: "sip:2000@example.org",
      stunUrl: "",
    }),
    true
  );
});

test("isModeAConfig: 缺欄 → false", () => {
  const value = baseConfig();
  delete value.wssUrl;
  assert.equal(C.isModeAConfig(value), false);
});

test("isModeAConfig: 任一欄空字串 → false", () => {
  ["sipUri", "password", "wssUrl", "destination"].forEach((key) => {
    const value = baseConfig();
    value[key] = "";
    assert.equal(C.isModeAConfig(value), false, key);
  });
});

test("isModeAConfig: 必要欄非字串 → false", () => {
  ["sipUri", "password", "wssUrl", "destination"].forEach((key) => {
    [123, null, undefined].forEach((bad) => {
      const value = baseConfig();
      value[key] = bad;
      assert.equal(C.isModeAConfig(value), false, `${key}=${String(bad)}`);
    });
  });
});

test("isModeAConfig: stunUrl null → true；stunUrl 數字 → false", () => {
  assert.equal(C.isModeAConfig({ ...baseConfig(), stunUrl: null }), true);
  assert.equal(C.isModeAConfig({ ...baseConfig(), stunUrl: 123 }), false);
});

test("isModeAConfig: 傳入 null → false", () => {
  assert.equal(C.isModeAConfig(null), false);
});

test("isModeAConfig: ha1 + realm 路徑（無 password）→ true", () => {
  const value = baseConfig();
  delete value.password;
  value.ha1 = "0123456789abcdef0123456789abcdef";
  value.realm = "example.org";
  assert.equal(C.isModeAConfig(value), true);
});

test("isModeAConfig: password 與 ha1 皆空 → false（模式 B）", () => {
  const value = baseConfig();
  value.password = "";
  assert.equal(C.isModeAConfig(value), false);
});

test("isModeAConfig: ha1 有但缺 realm → true（模式 A，由 validateModeACredentials 報 missingHa1Realm）", () => {
  const value = baseConfig();
  value.password = "";
  value.ha1 = "0123456789abcdef0123456789abcdef";
  assert.equal(C.isModeAConfig(value), true);
});

test("isModeAConfig: ha1 有但缺 sipUri → false（模式 B）", () => {
  const value = baseConfig();
  delete value.password;
  delete value.sipUri;
  value.ha1 = "0123456789abcdef0123456789abcdef";
  value.realm = "example.org";
  assert.equal(C.isModeAConfig(value), false);
});

test("validateModeACredentials: password 與 ha1 同時非空 → authConflict/ha1", () => {
  assert.deepEqual(
    C.validateModeACredentials({
      password: "pw",
      ha1: "0123456789abcdef0123456789abcdef",
      realm: "example.org",
    }),
    { ok: false, key: "authConflict", field: "ha1" }
  );
});

test("validateModeACredentials: ha1 非 32 個 hex → invalidHa1/ha1", () => {
  ["abc", "0123456789abcdef0123456789abcde", "0123456789abcdef0123456789abcdeg", "z".repeat(32)].forEach(
    (bad) => {
      assert.deepEqual(
        C.validateModeACredentials({ password: "", ha1: bad, realm: "example.org" }),
        { ok: false, key: "invalidHa1", field: "ha1" },
        bad
      );
    }
  );
});

test("validateModeACredentials: ha1 路徑缺 realm → missingHa1Realm/realm", () => {
  assert.deepEqual(
    C.validateModeACredentials({
      password: "",
      ha1: "0123456789abcdef0123456789abcdef",
      realm: "",
    }),
    { ok: false, key: "missingHa1Realm", field: "realm" }
  );
});

test("validateModeACredentials: realm 前後空白 → missingHa1Realm/realm", () => {
  [" example.org", "example.org ", " example.org "].forEach((bad) => {
    assert.deepEqual(
      C.validateModeACredentials({
        password: "",
        ha1: "0123456789abcdef0123456789abcdef",
        realm: bad,
      }),
      { ok: false, key: "missingHa1Realm", field: "realm" },
      JSON.stringify(bad)
    );
  });
});

test("validateModeACredentials: realm 含內部空白 → ok", () => {
  assert.deepEqual(
    C.validateModeACredentials({
      password: "",
      ha1: "0123456789abcdef0123456789abcdef",
      realm: "My Company VoIP",
    }),
    { ok: true }
  );
});

test("validateModeACredentials: 明文 password 路徑 → ok", () => {
  assert.deepEqual(C.validateModeACredentials({ password: "pw", ha1: "", realm: "" }), {
    ok: true,
  });
});

test("validateModeACredentials: 大寫 hex 與前後空白 ha1 → ok", () => {
  assert.deepEqual(
    C.validateModeACredentials({
      password: "",
      ha1: "  0123456789ABCDEF0123456789ABCDEF  ",
      realm: "example.org",
    }),
    { ok: true }
  );
});

test("validateModeACredentials: password 與 ha1 皆空 → required/password", () => {
  assert.deepEqual(C.validateModeACredentials({ password: "", ha1: "", realm: "" }), {
    ok: false,
    key: "required",
    field: "password",
  });
});

test("isValidSipUri: 合法 SIP／SIPS URI", () => {
  assert.equal(C.isValidSipUri("sip:1000@example.org"), true);
  assert.equal(C.isValidSipUri("sips:1000@example.org:5061"), true);
});

test("isValidSipUri: 非 SIP scheme、缺 scheme、缺 user／host、含空白 → false", () => {
  assert.equal(C.isValidSipUri("mailto:1000@example.org"), false);
  assert.equal(C.isValidSipUri("1000@example.org"), false);
  assert.equal(C.isValidSipUri("sip:@example.org"), false);
  assert.equal(C.isValidSipUri("sip:1000@"), false);
  assert.equal(C.isValidSipUri("sip:1000@exa mple.org"), false);
});

test("sipAccountHost: 取 @ 之後的 host（含 port）", () => {
  assert.equal(C.sipAccountHost("sip:1000@example.org:5061"), "example.org:5061");
  assert.equal(C.sipAccountHost("sip:1000@example.org"), "example.org");
  assert.equal(C.sipAccountHost("sip:1000"), "");
});

test("resolveDestination: 完整 SIP URI 原樣回傳", () => {
  assert.equal(
    C.resolveDestination("sip:2000@example.org", "sip:1000@example.org"),
    "sip:2000@example.org"
  );
});

test("resolveDestination: 裸號碼補上帳號 host", () => {
  assert.equal(C.resolveDestination("710", "sip:1000@example.org"), "sip:710@example.org");
  assert.equal(C.resolveDestination("+123", "sip:1000@example.org"), "sip:+123@example.org");
});

test("resolveDestination: 非號碼、空字串、帳號無 host → null", () => {
  assert.equal(C.resolveDestination("abc", "sip:1000@example.org"), null);
  assert.equal(C.resolveDestination("", "sip:1000@example.org"), null);
  assert.equal(C.resolveDestination("710", "sip:1000"), null);
});

test("isValidWssUrl: 只接受 wss:// 完整網址", () => {
  assert.equal(C.isValidWssUrl("wss://example.org"), true);
  assert.equal(C.isValidWssUrl("wss://example.org:7443/path"), true);
  assert.equal(C.isValidWssUrl("ws://example.org"), false);
  assert.equal(C.isValidWssUrl("https://example.org"), false);
  assert.equal(C.isValidWssUrl("not a url"), false);
});

test("validateConfig: 完整設定解析目的地", () => {
  const result = C.validateConfig(baseConfig());
  assert.equal(result.ok, true);
  assert.equal(result.config.destination, "sip:710@example.org");
  assert.equal(result.config.sipUri, "sip:1000@example.org");
});

test("validateConfig: 密碼保留原樣（不 trim）", () => {
  const result = C.validateConfig({ ...baseConfig(), password: "  pw  " });
  assert.equal(result.ok, true);
  assert.equal(result.config.password, "  pw  ");
});

test("validateConfig: 缺 password → required/password", () => {
  const result = C.validateConfig({ ...baseConfig(), password: "" });
  assert.deepEqual(result, { ok: false, key: "required", field: "password" });
});

test("validateConfig: 坏 SIP URI → invalidSipUri/sipUri", () => {
  const result = C.validateConfig({ ...baseConfig(), sipUri: "mailto:1000@example.org" });
  assert.deepEqual(result, { ok: false, key: "invalidSipUri", field: "sipUri" });
});

test("validateConfig: 坏 WSS → invalidWssUrl/wssUrl", () => {
  const result = C.validateConfig({ ...baseConfig(), wssUrl: "ws://example.org" });
  assert.deepEqual(result, { ok: false, key: "invalidWssUrl", field: "wssUrl" });
});

test("validateConfig: 坏目的地 → invalidDestination/destination", () => {
  const result = C.validateConfig({ ...baseConfig(), destination: "abc" });
  assert.deepEqual(result, { ok: false, key: "invalidDestination", field: "destination" });
});

test("validateConfig: 多錯時固定順序 required → invalidSipUri → invalidWssUrl → invalidDestination", () => {
  assert.deepEqual(
    C.validateConfig({
      sipUri: "bad",
      password: "",
      wssUrl: "ws://example.org",
      destination: "abc",
      stunUrl: "",
    }),
    { ok: false, key: "required", field: "password" }
  );
  assert.deepEqual(
    C.validateConfig({
      sipUri: "bad",
      password: "pw",
      wssUrl: "ws://example.org",
      destination: "abc",
      stunUrl: "",
    }),
    { ok: false, key: "invalidSipUri", field: "sipUri" }
  );
  assert.deepEqual(
    C.validateConfig({
      sipUri: "sip:1000@example.org",
      password: "pw",
      wssUrl: "ws://example.org",
      destination: "abc",
      stunUrl: "",
    }),
    { ok: false, key: "invalidWssUrl", field: "wssUrl" }
  );
});

// 註冊鍵用：只驗連線欄位（sipUri／password／wssUrl／stunUrl），不含目的地。
test("validateConnectionConfig: 缺目的地仍通過，config 不含 destination", () => {
  const { sipUri, password, wssUrl, stunUrl } = baseConfig();
  const result = C.validateConnectionConfig({ sipUri, password, wssUrl, stunUrl });
  assert.equal(result.ok, true);
  assert.equal(result.config.sipUri, "sip:1000@example.org");
  assert.equal(result.config.wssUrl, "wss://example.org/ws");
  assert.equal("destination" in result.config, false);
});

test("validateConnectionConfig: 缺 wssUrl → connectionRequired/wssUrl", () => {
  const { sipUri, password, stunUrl } = baseConfig();
  const result = C.validateConnectionConfig({ sipUri, password, wssUrl: "  ", stunUrl });
  assert.deepEqual(result, { ok: false, key: "connectionRequired", field: "wssUrl" });
});

test("validateConnectionConfig: 坏 SIP URI → invalidSipUri/sipUri", () => {
  const { password, wssUrl, stunUrl } = baseConfig();
  const result = C.validateConnectionConfig({
    sipUri: "1000@example.org",
    password,
    wssUrl,
    stunUrl,
  });
  assert.deepEqual(result, { ok: false, key: "invalidSipUri", field: "sipUri" });
});

test("validateConnectionConfig: 坏 WSS → invalidWssUrl/wssUrl", () => {
  const { sipUri, password, stunUrl } = baseConfig();
  const result = C.validateConnectionConfig({ sipUri, password, wssUrl: "ws://example.org", stunUrl });
  assert.deepEqual(result, { ok: false, key: "invalidWssUrl", field: "wssUrl" });
});

test("validateConnectionConfig: 密碼保留原樣（不 trim）", () => {
  const { sipUri, wssUrl, stunUrl } = baseConfig();
  const result = C.validateConnectionConfig({ sipUri, password: "  pw  ", wssUrl, stunUrl });
  assert.equal(result.ok, true);
  assert.equal(result.config.password, "  pw  ");
});

test("CONNECTION_KEYS 恰為 sipUri／password／wssUrl", () => {
  assert.deepEqual(C.CONNECTION_KEYS, ["sipUri", "password", "wssUrl"]);
});

test("classifyRegistrationFailure: 認證狀態碼與原因", () => {
  assert.equal(C.classifyRegistrationFailure({ response: { status_code: 401 } }), "authFailed");
  assert.equal(C.classifyRegistrationFailure({ response: { status_code: 403 } }), "authFailed");
  assert.equal(C.classifyRegistrationFailure({ response: { status_code: 407 } }), "authFailed");
  assert.equal(C.classifyRegistrationFailure({ cause: "Authentication Error" }), "authFailed");
  assert.equal(C.classifyRegistrationFailure({ cause: "Rejected" }), "authFailed");
});

test("classifyRegistrationFailure: 逾時與 null → registerNetworkFailed", () => {
  assert.equal(C.classifyRegistrationFailure({ cause: "Timeout" }), "registerNetworkFailed");
  assert.equal(C.classifyRegistrationFailure(null), "registerNetworkFailed");
});

test("classifySessionFailure: 麥克風權限原因", () => {
  ["User Denied Media Access", "NotAllowedError", "PermissionDeniedError", "SecurityError"].forEach(
    (cause) => {
      assert.equal(C.classifySessionFailure({ cause }), "mediaPermissionDenied", cause);
    }
  );
  assert.equal(
    C.classifySessionFailure({ cause: { name: "NotAllowedError" } }),
    "mediaPermissionDenied"
  );
});

test("classifySessionFailure: 媒體與其他原因", () => {
  assert.equal(C.classifySessionFailure({ cause: "WebRTC Error" }), "mediaFailed");
  assert.equal(C.classifySessionFailure({ cause: "RTP Timeout" }), "mediaFailed");
  assert.equal(C.classifySessionFailure({ cause: "Busy" }), "destinationFailed");
  assert.equal(C.classifySessionFailure(null), "destinationFailed");
});

test("classifySessionFailure: 來電未接聽即消逝（對方取消／逾時未接）→ withdrawn", () => {
  assert.equal(C.classifySessionFailure({ cause: "Canceled" }), "withdrawn");
  assert.equal(C.classifySessionFailure({ cause: "No Answer" }), "withdrawn");
});

test("classify*: 未知 cause（例如新版 JsSIP）退回 fallback", () => {
  assert.equal(
    C.classifyRegistrationFailure({ cause: "Some Brand New JsSIP Cause" }),
    "registerNetworkFailed"
  );
  assert.equal(
    C.classifySessionFailure({ cause: "Some Brand New JsSIP Cause" }),
    "destinationFailed"
  );
});

test("formatElapsed: 分:秒 與 時:分:秒", () => {
  assert.equal(C.formatElapsed(0), "00:00");
  assert.equal(C.formatElapsed(59), "00:59");
  assert.equal(C.formatElapsed(60), "01:00");
  assert.equal(C.formatElapsed(3661), "1:01:01");
});

test("常數：FIELD_ERRORS 與 PAD_LETTERS", () => {
  assert.equal(C.FIELD_ERRORS.has("invalidDestination"), true);
  assert.equal(C.FIELD_ERRORS.has("authConflict"), true);
  assert.equal(C.FIELD_ERRORS.has("invalidHa1"), true);
  assert.equal(C.FIELD_ERRORS.has("missingHa1Realm"), true);
  assert.equal(C.FIELD_ERRORS.has("authFailed"), false);
  assert.equal(C.PAD_LETTERS.length, 12);
  assert.equal(C.PAD_LETTERS[1], "ABC");
});

// 這些字串是 app.js 的錯誤分類契約：AUTH_STATUS 是 SIP 401/403/407 狀態碼；
// AUTH_CAUSES／MEDIA_* 是 vendored JsSIP 3.13.9 的事件 cause 常數
//（"Authentication Error"、"Rejected" 等不是 SIP reason phrase）；
// NotAllowedError 等三個則是 getUserMedia 的 DOMException name；WITHDRAWN_CAUSES 是來電
// 未接聽即消逝的 cause（對方 CANCEL 的 "Canceled"、no_answer_timeout 的 "No Answer"）。
// 快照把隱藏耦合變成顯性契約：升級 JsSIP 改動既有字串時必須在此明確更新。
// 新增的 cause 預期退回 fallback，不視為漂移；升級時仍應人工核對是否要加入分類常數。
test("常數快照：分類字串錨定 vendored JsSIP 3.13.9 與瀏覽器 DOMException", () => {
  // 直接比對 Set：順序無關且檢查型別（被改成陣列時 app.js 的 .has() 會崩潰）。
  assert.deepEqual(C.AUTH_STATUS, new Set([401, 403, 407]));
  assert.deepEqual(C.AUTH_CAUSES, new Set(["Authentication Error", "Rejected"]));
  assert.deepEqual(
    C.MEDIA_PERMISSION_CAUSES,
    new Set([
      "User Denied Media Access",
      "NotAllowedError",
      "PermissionDeniedError",
      "SecurityError",
    ])
  );
  assert.deepEqual(
    C.MEDIA_CAUSES,
    new Set([
      "WebRTC Error",
      "Bad Media Description",
      "RTP Timeout",
      "Incompatible SDP",
      "Missing SDP",
    ])
  );
  assert.deepEqual(C.WITHDRAWN_CAUSES, new Set(["Canceled", "No Answer"]));
});

// 交叉核對隨 repo 發佈的 JsSIP 原始碼，避免升級後字串消失或改動而分類靜默退化。
// 比對完整的字串字面量（含雙引號）而非 includes：若 cause 被改成 "WebRTC Errors"，
// includes 與單純 split 仍會命中原本字串，產品卻已收不到對應 cause。DOMException name
// 由瀏覽器提供，不在 JsSIP 原始碼中，故不列入。若 upstream 重新 minify 把字串轉成
// \u 轉義而誤報，先人工確認 vendor 原始碼，不要直接改斷言。
test("vendor 交叉核對：cause 字串與版本存在於 jssip.min.js", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../web_voice/static/vendor/jssip.min.js"),
    "utf8"
  );
  [
    "Authentication Error",
    "Rejected",
    "WebRTC Error",
    "Bad Media Description",
    "RTP Timeout",
    "Incompatible SDP",
    "Missing SDP",
    "User Denied Media Access",
    "Canceled",
    "No Answer",
  ].forEach((token) => {
    assert.equal(
      source.split(`"${token}"`).length - 1,
      1,
      `jssip.min.js 中 "${token}" 字串字面量應恰好出現一次`
    );
  });
  // 字界避免 3.13.90 之類的版本把 3.13.9 當成子字串命中。
  assert.equal(
    (source.match(/\b3\.13\.9\b/g) || []).length,
    2,
    "jssip.min.js 版本不是 3.13.9"
  );
});
