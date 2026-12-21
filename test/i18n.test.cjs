"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const C = require("../web_voice/static/core.js");

const ZHS = C.I18N["zh-Hant"];
const EN = C.I18N.en;

const CJK = /[\u3400-\u9FFF]/;

// 物件展開成 leaf path；陣列視為單一 leaf（pad 的順序與內容本身就是契約）。
const leafPaths = (value, prefix = "", out = new Map()) => {
  if (value === null || typeof value !== "object") {
    out.set(prefix, value);
    return out;
  }
  if (Array.isArray(value)) {
    out.set(prefix, value);
    return out;
  }
  Object.keys(value).forEach((key) => leafPaths(value[key], prefix ? `${prefix}.${key}` : key, out));
  return out;
};

test("LANGUAGES 恰為 zh-Hant 與 en", () => {
  assert.deepEqual(C.LANGUAGES, ["zh-Hant", "en"]);
});

test("I18N.en 存在", () => {
  assert.ok(EN, "I18N.en 必須存在（Step 4b 補上）");
});

test("prefs ARIA 文案：兩語系都有非空 themeAria 與 langAria", () => {
  [
    ["zh-Hant", ZHS],
    ["en", EN],
  ].forEach(([code, dict]) => {
    assert.ok(dict && dict.prefs, `${code}.prefs 必須存在`);
    assert.equal(typeof dict.prefs.themeAria, "string", `${code}.prefs.themeAria 必須是字串`);
    assert.ok(dict.prefs.themeAria.length > 0, `${code}.prefs.themeAria 不可為空`);
    assert.equal(typeof dict.prefs.langAria, "string", `${code}.prefs.langAria 必須是字串`);
    assert.ok(dict.prefs.langAria.length > 0, `${code}.prefs.langAria 不可為空`);
  });
});

test("zh-Hant 與 en 的 leaf path 集合完全相同", () => {
  assert.ok(EN, "I18N.en 必須存在");
  const zhPaths = [...leafPaths(ZHS).keys()].sort();
  const enPaths = [...leafPaths(EN).keys()].sort();
  assert.deepEqual(enPaths, zhPaths);
});

test("en 每個 leaf 都是字串或字串陣列，且不含 CJK", () => {
  assert.ok(EN, "I18N.en 必須存在");
  leafPaths(EN).forEach((value, path) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        assert.equal(typeof item, "string", `${path}[${index}] 必須是字串`);
        assert.doesNotMatch(item, CJK, `${path}[${index}] 不可含中文`);
      });
      return;
    }
    assert.equal(typeof value, "string", `${path} 必須是字串`);
    assert.doesNotMatch(value, CJK, `${path} 不可含中文`);
  });
});

test("hints.password 兩語系都刻意留空", () => {
  assert.equal(ZHS.hints.password, "");
  assert.equal(EN.hints.password, "");
});

test("pad 兩語系深度相等（數字與符號不翻譯）", () => {
  assert.deepEqual(ZHS.pad, EN.pad);
});

test("t：取英文錯誤文案，不存在的 path 回 undefined 不拋錯", () => {
  const message = C.t("en", "error.libraryMissing");
  assert.equal(typeof message, "string");
  assert.ok(message.length > 0);
  assert.doesNotMatch(message, CJK);
  assert.equal(C.t("en", "不存在.path"), undefined);
});

// app.js 的 fail()/show()、validateConfig 與 classify* 可能產生的全部 error key。
// 兩語系同時漏一個 key 時，leaf path 對稱測試抓不到，但 app.js 會把 undefined
// 寫進 errorEl.textContent — 這裡把 key 集合與非空文案一起訂為契約。
const ERROR_KEYS = [
  "required",
  "connectionRequired",
  "invalidSipUri",
  "invalidWssUrl",
  "invalidDestination",
  "authConflict",
  "invalidHa1",
  "missingHa1Realm",
  "authFailed",
  "registerNetworkFailed",
  "mediaPermissionDenied",
  "mediaFailed",
  "destinationFailed",
  "insecureContext",
  "libraryMissing",
];

test("error key：所有 runtime key 在兩語系都有非空文案", () => {
  for (const code of C.LANGUAGES) {
    assert.deepEqual(Object.keys(C.I18N[code].error).sort(), [...ERROR_KEYS].sort(), code);
    for (const key of ERROR_KEYS) {
      const text = C.t(code, `error.${key}`);
      assert.equal(typeof text, "string", `${code}.error.${key}`);
      assert.notEqual(text.trim(), "", `${code}.error.${key} 不可為空`);
    }
  }
});

// 來電詞條：接聽／拒絕按鈕與來電狀態由 view render() 寫入，不走 data-i18n，
// 兩語同時漏一個 key 時 leaf 對稱測試抓不到，因此逐一錨定這五個 key。
test("來電詞條：incoming／registered／accept／reject 兩語系都有非空文案", () => {
  const KEYS = [
    "heading.incoming",
    "status.incoming",
    "status.registered",
    "action.accept",
    "action.reject",
  ];
  for (const code of C.LANGUAGES) {
    KEYS.forEach((key) => {
      const text = C.t(code, key);
      assert.equal(typeof text, "string", `${code}.${key} 必須存在`);
      assert.notEqual(text.trim(), "", `${code}.${key} 不可為空`);
    });
  }
});

// 註冊鍵文案由 view render() 寫入，不走 data-i18n，錨定避免兩語同時漏掉。
test("註冊鍵文案：action.register 兩語系都有非空文案", () => {
  for (const code of C.LANGUAGES) {
    const text = C.t(code, "action.register");
    assert.equal(typeof text, "string", `${code}.action.register 必須存在`);
    assert.notEqual(text.trim(), "", `${code}.action.register 不可為空`);
  }
});

// applyText 用 data-i18n／-ph／-aria 的 path 取文案；path 拼錯時 tr() 回 undefined，
// UI 整片顯示空白，而 leaf 對稱測試照綠。模板 path 用所有欄位 key 展開。
const ATTR_PATH = /data-i18n(?:-ph|-aria)?["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/g;

test("data-i18n path：app.js 與 index.html 的 path 都存在於 I18N", () => {
  const fieldKeys = [...C.REQUIRED_KEYS, "stunUrl"];
  [
    "../web_voice/static/app.js",
    "../web_voice/static/index.html",
  ].forEach((file) => {
    const source = fs.readFileSync(path.join(__dirname, file), "utf8");
    const paths = new Set();
    for (const match of source.matchAll(ATTR_PATH)) {
      fieldKeys.forEach((key) => paths.add(match[1].replaceAll("${key}", key)));
    }
    assert.ok(paths.size > 0, `${file} 沒找到 data-i18n path，正則可能失效`);
    paths.forEach((pathName) => {
      assert.notEqual(C.t("zh-Hant", pathName), undefined, `${file}: ${pathName} 不存在`);
      assert.notEqual(C.t("en", pathName), undefined, `${file}: ${pathName} 不存在`);
    });
  });
});
