// AI 教练（讲棋面板）测试套件
// 覆盖：入口/面板交互、未配置空态、设置保存与 localStorage 回读、
// stub fetch 的流式问答（SSE 增量 / 思考块 / Markdown）、请求形状、快捷提问、
// 自动简评触发（面板关闭也评、用户与引擎的棋都评）、ESC/遮罩关闭与焦点归还、
// en 文案、coach 键集对齐与合同断言。
//
// 注意：断言 DOM 节点「不存在」时必须先转布尔（assert.ok(node === null)），
// 不能直接 assert.equal(node, null)——React 提交前元素仍在的竞态窗口里，
// 构造 AssertionError 需深检视活的 jsdom 节点，会瞬间吃掉数 GB 内存。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";

const require = createRequire(import.meta.url);

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const SETTINGS_KEY = "coach.settings.v1";
const ASSISTANT_REPLY = "这是一步好棋：出象控制 c6 马，同时保持中心紧张。";

// ---------- SSE / JSON 响应 stub ----------

// 把完整文本拆成多个 SSE 增量（reasoning 先行），模拟 OpenAI 兼容流式返回
function sseChunks(fullText, { reasoning = "" } = {}) {
  const split = (text) => text.match(/.{1,2}/gsu) ?? [];
  const events = [];
  for (const piece of split(reasoning)) {
    events.push(
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: piece } }] })}\n\n`,
    );
  }
  for (const piece of split(fullText)) {
    events.push(
      `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`,
    );
  }
  events.push("data: [DONE]\n\n");
  return events;
}

function sseResponse(events, { status = 200, delay = 0 } = {}) {
  const encoder = new TextEncoder();
  const chunks = events.map((event) => encoder.encode(event));
  let index = 0;
  return {
    ok: status < 400,
    status,
    headers: new Map([["content-type", "text/event-stream"]]),
    body: {
      getReader() {
        return {
          read: async () => {
            if (delay > 0) {
              await new Promise((resolve) => setTimeout(resolve, delay));
            }
            return index < chunks.length
              ? { done: false, value: chunks[index++] }
              : { done: true, value: undefined };
          },
          releaseLock() {},
        };
      },
    },
  };
}

function jsonResponse(payload, { status = 200 } = {}) {
  return {
    ok: status < 400,
    status,
    headers: new Map([["content-type", "application/json"]]),
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

// ---------- 打包与 jsdom 脚手架（沿用 donation.test.mjs 的做法） ----------

let bundlePromise = null;
function getBundle() {
  bundlePromise ??= require("esbuild")
    .build({
      entryPoints: [fileURLToPath(new URL("./coach-entry.tsx", import.meta.url))],
      bundle: true,
      format: "iife",
      platform: "browser",
      jsx: "automatic",
      write: false,
      logLevel: "silent",
      outfile: "coach-bundle.js",
      define: { "process.env.NODE_ENV": '"production"' },
    })
    .then((result) => result.outputFiles[0].text);
  return bundlePromise;
}

async function createAppDom({
  locale = "zh",
  userAgent = DESKTOP_UA,
  settings = null,
  mobile = false,
} = {}) {
  const dom = new JSDOM(
    "<!doctype html><html><body><div id=\"root\"></div></body></html>",
    {
      url: "https://chess-reversal.test/",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: new VirtualConsole().on("jsdomError", () => {}),
    },
  );
  const { window } = dom;
  Object.defineProperty(window.navigator, "userAgent", {
    get: () => userAgent,
    configurable: true,
  });
  window.localStorage.setItem("locale", locale);
  if (settings) {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }
  window.MessageChannel = undefined;
  if (mobile) window.matchMedia = (media) => ({ media, matches: true, addEventListener() {}, removeEventListener() {} });

  // 拦截浏览器直连的 chat/completions 请求：默认回 SSE 流式增量
  const fetchCalls = [];
  window.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    return sseResponse(sseChunks(ASSISTANT_REPLY));
  };

  const script = window.document.createElement("script");
  script.textContent = await getBundle();
  window.document.body.appendChild(script);
  return { dom, window, document: window.document, fetchCalls };
}

function configuredSettings(overrides = {}) {
  return {
    baseUrl: "https://api.llm.test/v1",
    apiKey: "sk-test",
    model: "test-model",
    autoBrief: false,
    ...overrides,
  };
}

async function waitFor(fn, { timeout = 3000, step = 10 } = {}) {
  let lastError;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      return fn();
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, step));
  }
  throw lastError ?? new Error("waitFor timed out");
}

async function getEntry(document) {
  return waitFor(() => {
    const entry = document.querySelector(".coach-entry");
    assert.ok(entry, "coach entry should be mounted");
    return entry;
  });
}

async function openDrawer(document) {
  const entry = await getEntry(document);
  entry.click();
  return waitFor(() => {
    const panel = document.querySelector(".coach-panel.open");
    assert.ok(panel, "drawer should open");
    return panel;
  });
}

// React 受控输入需要原生 setter 触发 onChange
function setControlValue(window, element, value, TagProto) {
  const proto = TagProto ?? (element.tagName === "TEXTAREA"
    ? window.HTMLTextAreaElement
    : window.HTMLInputElement).prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  assert.ok(setter, "native value setter should exist");
  setter.call(element, value);
  element.dispatchEvent(new window.Event("input", { bubbles: true }));
}

function submitForm(window, form) {
  form.dispatchEvent(
    new window.Event("submit", { bubbles: true, cancelable: true }),
  );
}

function assistantMessages(document) {
  return [...document.querySelectorAll(".coach-msg.assistant:not(.pending)")];
}

// ---------- 入口与抽屉交互 ----------

test("顶栏入口默认中文文案；未配置时抽屉展示空态并禁用输入", async () => {
  const { document, fetchCalls } = await createAppDom();
  const entry = await getEntry(document);
  assert.equal(entry.textContent, "🧠 AI 教练");
  assert.ok(document.querySelector(".coach-panel.open") === null, "面板初始关闭");
  assert.equal(fetchCalls.length, 0);

  await openDrawer(document);
  assert.equal(
    document.querySelector(".coach-empty strong")?.textContent,
    "还没有配置 AI",
  );
  const textarea = document.querySelector(".coach-input-row textarea");
  assert.ok(textarea?.disabled, "未配置时输入框应禁用");
  const chips = [...document.querySelectorAll(".coach-chips button")];
  assert.ok(chips.length >= 3, "应有快捷提问");
  assert.ok(chips.every((chip) => chip.disabled), "未配置时快捷提问应禁用");
});

test("设置流程：默认值回填、保存写入 localStorage、自动简评开关持久化", async () => {
  const { window, document } = await createAppDom();
  await openDrawer(document);

  document.querySelector(".coach-cta")?.click();
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-settings"), "settings form");
    return true;
  });
  const inputs = [...document.querySelectorAll(".coach-settings input:not([type='checkbox'])")];
  assert.equal(inputs.length, 3, "baseUrl / apiKey / model 三个输入");
  assert.equal(inputs[0].value, "https://open.bigmodel.cn/api/coding/paas/v4", "baseUrl 默认值");
  assert.equal(inputs[1].type, "password", "apiKey 应为密码框");

  setControlValue(window, inputs[1], "sk-mine");
  setControlValue(window, inputs[2], "deepseek-chat");
  assert.equal(document.querySelector(".coach-settings input[type='checkbox']"), null);

  submitForm(window, document.querySelector(".coach-settings"));
  await waitFor(() => {
    assert.ok(
      document.querySelector(".coach-settings") === null,
      "保存后回到对话",
    );
    return true;
  });
  const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY));
  assert.equal(saved.apiKey, "sk-mine");
  assert.equal(saved.model, "deepseek-chat");
  assert.equal(saved.autoBrief, false);
  assert.equal(document.querySelector(".coach-input-row textarea")?.disabled, false);
  // 回归：配置完成后「还没有配置 AI」空态必须消失，不能只解禁输入框
  assert.ok(
    document.querySelector(".coach-empty") === null,
    "配置后不应再显示未配置空态",
  );
  assert.ok(document.querySelector(".coach-hintline"), "应显示对话提示行");
});

test("问答流程：请求打到用户配置的端点，携带局面上下文与鉴权头", async () => {
  const { window, document, fetchCalls } = await createAppDom({
    settings: configuredSettings(),
  });
  await openDrawer(document);

  const textarea = document.querySelector(".coach-input-row textarea");
  assert.ok(textarea && !textarea.disabled);
  setControlValue(window, textarea, "为什么走 Nf3？");
  submitForm(window, document.querySelector(".coach-input-row"));

  await waitFor(() => {
    assert.ok(assistantMessages(document).length === 1, "assistant 回复应渲染");
    return true;
  });
  assert.equal(
    assistantMessages(document)[0].querySelector(".coach-md").textContent,
    ASSISTANT_REPLY,
  );
  const userMsg = document.querySelector(".coach-msg.user");
  assert.equal(userMsg?.textContent, "为什么走 Nf3？");

  assert.equal(fetchCalls.length, 1);
  const { url, init } = fetchCalls[0];
  assert.equal(url, "https://api.llm.test/v1/chat/completions");
  assert.equal(init.headers.Authorization, "Bearer sk-test");
  const body = JSON.parse(init.body);
  assert.equal(body.model, "test-model");
  assert.equal(body.stream, true, "对话请求应开启流式");
  assert.equal(body.messages[0].role, "system");
  assert.match(body.messages[0].content, /国际象棋教练/);
  const finalUser = body.messages.at(-1);
  assert.equal(finalUser.role, "user");
  assert.match(finalUser.content, /rnbqkbnr\/pppp1ppp/);
  assert.match(finalUser.content, /1\. e4 e5 2\. Nf3/);
  assert.match(finalUser.content, /为什么走 Nf3？/);
  assert.ok(!("max_tokens" in body), "手动提问不应限制 max_tokens");
});

test("追问携带历史：第二轮请求包含上一轮问答", async () => {
  const { window, document, fetchCalls } = await createAppDom({
    settings: configuredSettings(),
  });
  await openDrawer(document);
  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "第一步");
  submitForm(window, document.querySelector(".coach-input-row"));
  await waitFor(() => assert.ok(assistantMessages(document).length === 1));
  setControlValue(window, textarea, "第二步");
  submitForm(window, document.querySelector(".coach-input-row"));
  await waitFor(() => assert.ok(assistantMessages(document).length === 2));

  const body = JSON.parse(fetchCalls.at(-1).init.body);
  const roles = body.messages.map((m) => m.role);
  assert.deepEqual(roles, ["system", "user", "assistant", "user"]);
});

test("快捷提问：解释上一步按钮发送包含 SAN 的提问", async () => {
  const { document, fetchCalls } = await createAppDom({
    settings: configuredSettings(),
  });
  await openDrawer(document);
  const explain = [...document.querySelectorAll(".coach-chips button")]
    .find((chip) => chip.textContent === "解释上一步");
  assert.ok(explain && !explain.disabled);
  explain.click();
  await waitFor(() => assert.ok(assistantMessages(document).length === 1));
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.match(body.messages.at(-1).content, /为什么走 Nf3/);
});

test("自动简评：每步触发（引擎与用户的棋都评）；面板关闭也后台评", async () => {
  const { window, document, fetchCalls } = await createAppDom({
    settings: configuredSettings({ autoBrief: true }),
  });
  await getEntry(document);
  await new Promise((resolve) => setTimeout(resolve, 150)); // 首次对齐，不请求
  assert.equal(fetchCalls.length, 0, "打开页面本身不应发起简评");

  // 面板保持关闭：引擎走 Bb5 → 后台简评
  window.__advanceCoachSnapshot?.();
  await waitFor(() => assert.ok(fetchCalls.length === 1));
  const body = JSON.parse(fetchCalls[0].init.body);
  // 推理模型思考也消耗 max_tokens：额度需覆盖思考 + 简短正文
  assert.equal(body.max_tokens, 1024, "简评应给思考留出额度");
  assert.equal(body.stream, true);
  assert.match(body.messages.at(-1).content, /请用 1-2 句话点评/);

  // 用户的棋也触发简评
  window.__advanceCoachSnapshot?.({ lastMoveSan: "a6", lastMoveBy: "human" });
  await waitFor(() => assert.ok(fetchCalls.length === 2));

  // 打开面板可见累积的简评消息
  await openDrawer(document);
  await waitFor(() => {
    const briefs = document.querySelectorAll(".coach-msg.assistant.brief");
    assert.ok(briefs.length === 2, "两条简评应累积渲染");
    assert.ok(document.querySelector(".coach-brief-tag"));
    return true;
  });
});

test("自动简评：思考耗尽额度时自动加大额度重试，重试成功则渲染正文", async () => {
  const dom = await createAppDom({
    settings: configuredSettings({ autoBrief: true }),
  });
  const bodies = [];
  let calls = 0;
  dom.window.fetch = async (url, init) => {
    calls += 1;
    bodies.push(JSON.parse(init.body));
    if (calls === 1) {
      // 第一次：只有思考增量、正文为空（输出额度被思考耗尽）
      return sseResponse(sseChunks("", { reasoning: "先分析一下局面…" }));
    }
    // 重试：返回正文
    return sseResponse(sseChunks("黑方可以考虑 h5！"));
  };
  const { window, document } = dom;
  await getEntry(document);
  await new Promise((resolve) => setTimeout(resolve, 150)); // 首次对齐，不请求
  window.__advanceCoachSnapshot?.();
  await waitFor(() => assert.ok(bodies.length === 2, "应为原始请求 + 一次重试"));
  assert.equal(bodies[0].max_tokens, 1024, "首次请求维持基础额度");
  assert.equal(bodies[1].max_tokens, 4096, "重试应加大输出额度");
  await openDrawer(document);
  await waitFor(() => {
    const briefs = document.querySelectorAll(".coach-msg.assistant.brief");
    assert.ok(briefs.length === 1, "重试成功后应渲染简评正文");
    assert.match(briefs[0].textContent ?? "", /h5/);
    return true;
  });
});

test("自动简评：重试后仍只有思考时显示明确错误，而非把思考当回答", async () => {
  const dom = await createAppDom({
    settings: configuredSettings({ autoBrief: true }),
  });
  dom.window.fetch = async () =>
    sseResponse(sseChunks("", { reasoning: "始终只有思考过程…" }));
  const { window, document } = dom;
  await getEntry(document);
  await new Promise((resolve) => setTimeout(resolve, 150));
  window.__advanceCoachSnapshot?.();
  await openDrawer(document);
  await waitFor(() => {
    const error = document.querySelector(".coach-error");
    assert.ok(error, "应显示思考耗尽额度的错误提示");
    assert.match(error.textContent ?? "", /思考/);
    return true;
  });
  // 思考内容绝不能被渲染成回答气泡
  const answers = [...document.querySelectorAll(".coach-msg.assistant")];
  assert.ok(
    !answers.some((el) => (el.textContent ?? "").includes("始终只有思考过程")),
    "思考过程不得出现在回答气泡里",
  );
});

test("请求失败：401 映射为友好错误横幅", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  dom.window.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
    text: async () => "",
  });
  const { window, document } = dom;
  await openDrawer(document);
  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "帮我看下局面");
  submitForm(window, document.querySelector(".coach-input-row"));
  await waitFor(() => {
    const error = document.querySelector(".coach-error");
    assert.ok(error, "错误横幅应出现");
    assert.match(error.textContent, /API Key 无效/);
    return true;
  });
});

// ---------- 测试连接 ----------

test("测试连接：成功时显示 ✓，且请求使用表单草稿值", async () => {
  const { window, document, fetchCalls } = await createAppDom({
    settings: configuredSettings(),
  });
  await openDrawer(document);
  document.querySelector(".coach-gear")?.click();
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-settings"));
    return true;
  });

  // 修改 baseUrl 草稿（未保存），测试应打到草稿端点而非已存端点
  const baseUrlInput = document.querySelectorAll(
    ".coach-settings input:not([type='checkbox'])",
  )[0];
  setControlValue(window, baseUrlInput, "https://draft.example.com/v1");

  // 测试连接走非流式 chatCompletion，需 JSON 形状的响应
  window.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    return jsonResponse({ choices: [{ message: { content: "pong" } }] });
  };

  const testButton = [...document.querySelectorAll(".coach-settings button")].find(
    (button) => button.textContent === "测试连接",
  );
  assert.ok(testButton && !testButton.disabled, "配置完整时测试按钮应可用");
  testButton.click();
  await waitFor(() => {
    const ok = document.querySelector(".coach-test-result.ok");
    assert.ok(ok, "应显示连接成功");
    assert.match(ok.textContent, /✓ 连接成功/);
    return true;
  });
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, "https://draft.example.com/v1/chat/completions");
});

test("测试连接：401 时显示无效 Key 的具体错误", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  dom.window.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
    text: async () => "",
  });
  const { window, document } = dom;
  await openDrawer(document);
  document.querySelector(".coach-gear")?.click();
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-settings"));
    return true;
  });
  const testButton = [...document.querySelectorAll(".coach-settings button")].find(
    (button) => button.textContent === "测试连接",
  );
  testButton?.click();
  await waitFor(() => {
    const fail = document.querySelector(".coach-test-result.fail");
    assert.ok(fail, "应显示失败原因");
    assert.match(fail.textContent, /API Key 无效/);
    return true;
  });
  // 测试失败不应打断表单，仍可保存
  assert.ok(document.querySelector(".coach-save"), "设置表单应保留");
});

test("测试连接：GLM 推理模型空 content（仅 reasoning）也视为连通成功", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  const payload = {
    choices: [{ message: { content: "", reasoning_content: "……" } }],
  };
  dom.window.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  });
  const { document } = dom;
  await openDrawer(document);
  document.querySelector(".coach-gear")?.click();
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-settings"));
    return true;
  });
  const testButton = [...document.querySelectorAll(".coach-settings button")].find(
    (button) => button.textContent === "测试连接",
  );
  testButton?.click();
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-test-result.ok"), "空 content 应算连通成功");
    return true;
  });
});

// ---------- 关闭行为与文案 ----------

test("ESC 关闭抽屉并把焦点归还顶栏入口", async () => {
  const { window, document } = await createAppDom({
    settings: configuredSettings(),
  });
  const entry = await getEntry(document);
  await openDrawer(document);
  document.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-panel.open") === null);
    return true;
  });
  assert.equal(document.activeElement, entry, "关闭后焦点应归还入口");
});

test("点击遮罩关闭面板；点击面板内部不关闭", async () => {
  const { window, document } = await createAppDom({
    settings: configuredSettings(),
  });
  const panel = await openDrawer(document);
  document.querySelector(".coach-panel").dispatchEvent(
    new window.MouseEvent("click", { bubbles: true }),
  );
  assert.ok(document.querySelector(".coach-panel.open"), "点内部不应关闭");
  document.querySelector(".coach-backdrop").dispatchEvent(
    new window.MouseEvent("click", { bubbles: true }),
  );
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-panel.open") === null);
    return true;
  });
});

test("Enter 发送 / Shift+Enter 换行；en 文案跟随", async () => {
  const { window, document, fetchCalls } = await createAppDom({
    locale: "en",
    settings: configuredSettings(),
  });
  const entry = await getEntry(document);
  assert.equal(entry.textContent, "🧠 AI Coach");
  await openDrawer(document);
  assert.equal(
    document.querySelector(".coach-heading strong")?.textContent,
    "AI Coach",
  );

  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "Why Nf3?");
  textarea.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fetchCalls.length, 0, "Shift+Enter 不应发送");

  textarea.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  await waitFor(() => assert.ok(assistantMessages(document).length === 1));
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.match(body.messages[0].content, /always think and answer in English only/);
  assert.match(body.messages.at(-1).content, /\[Language\]\nThink and answer in English only\./);
});

// ---------- 流式思考块与 Markdown ----------

test("流式思考：reasoning 增量走马灯，完成后折叠为「已思考 N 秒」且可展开", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  dom.window.fetch = async (url, init) => {
    dom.fetchCalls.push({ url: String(url), init });
    // 每片延迟供给，确保思考中的走马灯阶段可被轮询观察到
    return sseResponse(
      sseChunks(ASSISTANT_REPLY, {
        reasoning: "先分析中心结构，再检查王的安全，最后比较子力。",
      }),
      { delay: 25 },
    );
  };
  const { window, document } = dom;
  await openDrawer(document);
  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "为什么走 Nf3？");
  submitForm(window, document.querySelector(".coach-input-row"));

  // 思考中：思考块出现，走马灯显示思考尾部
  await waitFor(() => {
    assert.ok(document.querySelector(".coach-think"), "思考块应出现");
    return true;
  });
  await waitFor(() => {
    const marquee = document.querySelector(".coach-think-marquee span");
    assert.ok(marquee, "走马灯应显示思考尾部");
    assert.match(marquee.textContent, /最后比较子力/);
    return true;
  });

  // 完成后：思考折叠行保留在消息里，正文渲染完整回复
  await waitFor(() => {
    const header = document.querySelector(
      ".coach-msg:not(.pending) .coach-think-header",
    );
    assert.ok(header, "完成后思考行应保留");
    assert.match(header.textContent, /已思考 \d+ 秒/);
    return true;
  });
  assert.match(
    assistantMessages(document)[0].textContent,
    /中心紧张/,
    "正文应完整渲染",
  );

  // 点开可查看完整思考内容
  document
    .querySelector(".coach-msg:not(.pending) .coach-think-header")
    .click();
  await waitFor(() => {
    const body = document.querySelector(".coach-think-body");
    assert.ok(body && /中心结构/.test(body.textContent), "展开应显示完整推理");
    return true;
  });
});

test("Markdown 渲染：**加粗** 与列表在回复中生效", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  dom.window.fetch = async (url, init) => {
    dom.fetchCalls.push({ url: String(url), init });
    return sseResponse(sseChunks("这是**好棋**！\n\n- 控制中心\n- 保护王"));
  };
  const { window, document } = dom;
  await openDrawer(document);
  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "评价一下");
  submitForm(window, document.querySelector(".coach-input-row"));
  await waitFor(() => {
    const strong = document.querySelector(".coach-msg.assistant strong");
    assert.ok(strong, "加粗应渲染为 strong 而非 ** 字面量");
    assert.equal(strong.textContent, "好棋");
    return true;
  });
  assert.ok(document.querySelector(".coach-msg.assistant li"), "列表应渲染 li");
  assert.ok(
    !assistantMessages(document)[0].textContent.includes("**"),
    "不应残留 ** 标记",
  );
});

test("流式兜底：服务商忽略 stream 返回 JSON 时仍能完成回复", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  dom.window.fetch = async (url, init) => {
    dom.fetchCalls.push({ url: String(url), init });
    return jsonResponse({ choices: [{ message: { content: ASSISTANT_REPLY } }] });
  };
  const { window, document } = dom;
  await openDrawer(document);
  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "帮我看看");
  submitForm(window, document.querySelector(".coach-input-row"));
  await waitFor(() => assert.ok(assistantMessages(document).length === 1));
  assert.equal(assistantMessages(document)[0].querySelector(".coach-md").textContent, ASSISTANT_REPLY);
});

test("仅返回思考无正文：自动加大额度重试，仍为空则报错且不把思考当回答", async () => {
  const dom = await createAppDom({ settings: configuredSettings() });
  const bodies = [];
  dom.window.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return sseResponse(
      sseChunks("", { reasoning: "引擎选择 Nf3 是为了控制中心并开发子力。" }),
    );
  };
  const { window, document } = dom;
  await openDrawer(document);
  const textarea = document.querySelector(".coach-input-row textarea");
  setControlValue(window, textarea, "为什么走 Nf3？");
  submitForm(window, document.querySelector(".coach-input-row"));
  // 思考耗尽额度 → 先自动重试一次（加大输出额度）
  await waitFor(() => assert.ok(bodies.length === 2, "应自动重试一次"));
  assert.equal(bodies[0].max_tokens, undefined, "手动提问首次请求不加额度");
  assert.equal(bodies[1].max_tokens, 8192, "重试应显式加大输出额度");
  // 重试后仍只有思考 → 显示错误提示，而不是把思考渲染成回答
  await waitFor(() => {
    const error = document.querySelector(".coach-error");
    assert.ok(error, "应显示思考耗尽额度的错误提示");
    assert.match(error.textContent ?? "", /思考/);
    return true;
  });
  assert.ok(
    !assistantMessages(document).some((el) =>
      (el.textContent ?? "").includes("控制中心"),
    ),
    "思考过程不得出现在回答气泡里",
  );
});

// ---------- 合同断言（防回退） ----------

test("zh/en 词典 coach 键集一致", async () => {
  const src = await readFile(new URL("../app/lib/i18n.tsx", import.meta.url), "utf8");
  const zhBlock = src.match(/const zh: Record<string, string> = \{([\s\S]*?)\n\};/);
  const enBlock = src.match(/const en: Record<string, string> = \{([\s\S]*?)\n\};/);
  assert.ok(zhBlock && enBlock);
  const coachKeys = (block) =>
    [...block[1].matchAll(/"([^"]+)":/g)]
      .map((m) => m[1])
      .filter((key) => key.startsWith("coach."))
      .sort();
  assert.deepEqual(coachKeys(enBlock), coachKeys(zhBlock));
  assert.ok(coachKeys(zhBlock).length >= 30, "coach 键应覆盖完整功能文案");
});

test("合同：网络请求只在 coach-client 发起，apiKey 仅存 localStorage", async () => {
  const [componentSrc, clientSrc] = await Promise.all([
    readFile(new URL("../app/components/ai-coach.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/coach-client.ts", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(componentSrc, /\bfetch\(/, "组件不得直接 fetch，须经 coach-client");
  assert.match(componentSrc, /saveCoachSettings/, "设置须经 saveCoachSettings 持久化");
  assert.match(clientSrc, /chat\/completions/, "端点应为 OpenAI 兼容 chat/completions");
  assert.match(componentSrc, /autoBrief/, "自动简评开关应存在");
});

test("思考选项：旧 GLM 设置默认 low；草稿测试连接和保存后问答采用所选程度", async () => {
  const { window, document, fetchCalls } = await createAppDom({ settings: configuredSettings({ model: "glm-5.3-flashx" }) });
  await openDrawer(document);
  document.querySelector('.coach-settings-button')?.click();
  // Settings entry has an accessible label in both drawer and docked modes.
  if (!document.querySelector('.coach-settings')) {
    document.querySelector('[aria-label="AI 服务设置"]')?.click();
  }
  const select = await waitFor(() => {
    const el = document.querySelector('.coach-settings select'); assert.ok(el); return el;
  });
  assert.equal(select.value, 'low');
  assert.match(document.querySelector('.coach-settings').textContent, /无法关闭思考/);
  select.value='max'; select.dispatchEvent(new window.Event('change', {bubbles:true}));
  await new Promise(r=>setTimeout(r,20));
  document.querySelector('.coach-test').click();
  await waitFor(()=>{assert.ok(fetchCalls.length);});
  assert.equal(JSON.parse(fetchCalls.at(-1).init.body).reasoning_effort,'max');
  submitForm(window,document.querySelector('.coach-settings'));
  await waitFor(()=>{assert.ok(!document.querySelector('.coach-settings'));});
  assert.equal(JSON.parse(window.localStorage.getItem(SETTINGS_KEY)).reasoningMode,'max');
  setControlValue(window,document.querySelector('.coach-input-row textarea'),'评价局面');
  submitForm(window,document.querySelector('.coach-input-row'));
  await waitFor(()=>{assert.ok(fetchCalls.length>=2);});
  assert.equal(JSON.parse(fetchCalls.at(-1).init.body).reasoning_effort,'max');
});


test("输入区自动简评开关即时保存，关闭后不请求，重新开启不追评旧棋步", async () => {
  const { window, document, fetchCalls } = await createAppDom({ settings: configuredSettings() });
  await openDrawer(document);
  const toggle = document.querySelector('.coach-auto-brief input');
  assert.ok(toggle);
  toggle.click();
  await waitFor(() => assert.equal(JSON.parse(window.localStorage.getItem(SETTINGS_KEY)).autoBrief, true));
  window.__advanceCoachSnapshot?.();
  await waitFor(() => assert.equal(fetchCalls.length, 1));
  await waitFor(() => assert.equal(assistantMessages(document).length, 1));
  toggle.click();
  await waitFor(() => assert.equal(JSON.parse(window.localStorage.getItem(SETTINGS_KEY)).autoBrief, false));
  window.__advanceCoachSnapshot?.();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(fetchCalls.length, 1);
  toggle.click();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(fetchCalls.length, 1);
  window.__advanceCoachSnapshot?.();
  await waitFor(() => assert.equal(fetchCalls.length, 2));
});

test("关闭自动简评会中止当前简评并丢弃排队点评，重新开启不复活旧队列", async () => {
  const { window, document } = await createAppDom({ settings: configuredSettings({autoBrief:true}) });
  await openDrawer(document);
  const requests=[];
  window.fetch=async (_url, init)=>{
    requests.push(init);
    return new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(new window.DOMException('Aborted','AbortError'))));
  };
  window.__advanceCoachSnapshot?.();
  await waitFor(()=>assert.equal(requests.length,1));
  window.__advanceCoachSnapshot?.();
  await new Promise(r=>setTimeout(r,30));
  const toggle=document.querySelector('.coach-auto-brief input');
  toggle.click();
  await waitFor(()=>assert.equal(requests[0].signal.aborted,true));
  toggle.click();
  await new Promise(r=>setTimeout(r,50));
  assert.equal(requests.length,1);
});

test('manual reply can be stopped without an error or an automatic retry', async () => {
 const {window,document}=await createAppDom({settings:configuredSettings()});await openDrawer(document);
 let signal;
 window.fetch=async (_url,init)=>{signal=init.signal;return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new window.DOMException('Stopped','AbortError'))));};
 setControlValue(window,document.querySelector('textarea'),'test');submitForm(window,document.querySelector('.coach-input-row'));
 await waitFor(()=>assert.ok(document.querySelector('.coach-stop')));
 document.querySelector('.coach-stop').click();
 await waitFor(()=>assert.equal(signal.aborted,true));
 await waitFor(()=>assert.ok(!document.querySelector('.coach-stop')));
 assert.match(document.querySelector('.coach-messages').textContent,/已停止回复/);
 assert.equal(document.querySelector('.coach-error'),null);
});

test('retry preserves failed question context without duplicating the user bubble', async () => {
 const {window,document,fetchCalls}=await createAppDom({settings:configuredSettings()});await openDrawer(document);
 const normalFetch=window.fetch;let attempts=0;
 window.fetch=async (...args)=>{attempts++;if(attempts===1)return {ok:false,status:500,text:async()=>''};return normalFetch(...args);};
 setControlValue(window,document.querySelector('textarea'),'why');submitForm(window,document.querySelector('.coach-input-row'));
 await waitFor(()=>assert.ok(document.querySelector('.coach-retry')));
 window.__advanceCoachSnapshot?.();
 await new Promise(r=>setTimeout(r,20));
 document.querySelector('.coach-retry').click();
 await waitFor(()=>assert.equal(assistantMessages(document).length,1));
 assert.equal(document.querySelectorAll('.coach-msg.user').length,1);
 assert.match(JSON.parse(fetchCalls[0].init.body).messages.at(-1).content,/Nf3/);
 assert.match(assistantMessages(document)[0].querySelector('.coach-source').textContent,/第 3 步/);
});

test('queued auto commentary skips superseded positions and labels the actual move', async () => {
 const {window,document,fetchCalls}=await createAppDom({settings:configuredSettings({autoBrief:true})});await openDrawer(document);
 const normalFetch=window.fetch;let release;let first=true;
 window.fetch=async (...args)=>{if(first){first=false;await new Promise(r=>{release=r;});}return normalFetch(...args);};
 window.__advanceCoachSnapshot?.();await waitFor(()=>assert.ok(release));
 window.__advanceCoachSnapshot?.({lastMoveSan:'a6'});await new Promise(r=>setTimeout(r,20));
 window.__advanceCoachSnapshot?.({lastMoveSan:'Ba4'});await new Promise(r=>setTimeout(r,20));
 release();await waitFor(()=>assert.equal(assistantMessages(document).length,2));
 assert.equal(fetchCalls.length,2);assert.match(JSON.parse(fetchCalls[1].init.body).messages.at(-1).content,/Ba4/);
 assert.match(assistantMessages(document)[1].querySelector('.coach-source').textContent,/Ba4/);
});


test("手机教练可展开、专注聊天、返回并收起，恢复页面滚动", async () => {
  const { window, document } = await createAppDom({ mobile: true, settings: configuredSettings() });
  const collapsed = await waitFor(() => {
    const button = document.querySelector(".coach-collapsed");
    assert.ok(button);
    return button;
  });
  collapsed.click();
  const focus = await waitFor(() => {
    const button = document.querySelector(".coach-focus");
    assert.ok(button);
    return button;
  });
  focus.click();
  await waitFor(() => {
    assert.equal(document.querySelector(".coach-panel").dataset.focused, "true");
    assert.equal(document.body.style.overflow, "hidden");
  });
  focus.click();
  await waitFor(() => {
    assert.equal(document.querySelector(".coach-panel").dataset.focused, undefined);
    assert.equal(document.body.style.overflow, "");
  });
  document.querySelector(".coach-close").click();
  await waitFor(() => assert.ok(document.querySelector(".coach-collapsed")));
  window.close();
});


test("输入法确认 Enter 不发送，组合结束后的普通 Enter 才发送", async () => {
  const { window, document, fetchCalls } = await createAppDom({ settings: configuredSettings() });
  await openDrawer(document);
  const input = document.querySelector(".coach-input-row textarea");
  setControlValue(window, input, "为什么这样走");
  await waitFor(() => assert.equal(input.value, "为什么这样走"));
  input.dispatchEvent(new window.CompositionEvent("compositionstart", { bubbles: true }));
  input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  input.dispatchEvent(new window.CompositionEvent("compositionend", { bubbles: true }));
  for (const extra of [{ isComposing: true }, { keyCode: 229 }]) {
    const event = new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...extra });
    input.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  }
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(fetchCalls.length, 0);
  input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await waitFor(() => assert.equal(fetchCalls.length, 1));
  window.close();
});
