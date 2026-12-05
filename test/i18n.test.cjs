"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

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
