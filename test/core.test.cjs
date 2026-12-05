"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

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

test("formatElapsed: 分:秒 與 時:分:秒", () => {
  assert.equal(C.formatElapsed(0), "00:00");
  assert.equal(C.formatElapsed(59), "00:59");
  assert.equal(C.formatElapsed(60), "01:00");
  assert.equal(C.formatElapsed(3661), "1:01:01");
});

test("常數：FIELD_ERRORS 與 PAD_LETTERS", () => {
  assert.equal(C.FIELD_ERRORS.has("invalidDestination"), true);
  assert.equal(C.FIELD_ERRORS.has("authFailed"), false);
  assert.equal(C.PAD_LETTERS.length, 12);
  assert.equal(C.PAD_LETTERS[1], "ABC");
});
