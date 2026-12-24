var writerApi = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // writer/edge.mjs
  var edge_exports = {};
  __export(edge_exports, {
    default: () => onRequest
  });

  // writer/edge-auth.mjs
  var utf8 = new TextEncoder();
  var SESSION_TTL = 2 * 60 * 60 * 1e3;
  var WINDOW = 10 * 60 * 1e3;
  var MAX_IP = 5;
  var MAX_TOTAL = 20;
  var attemptsKey = "writer_login_failures";
  var hex = (data) => Array.from(new Uint8Array(data), (byte) => byte.toString(16).padStart(2, "0")).join("");
  var random = (size) => hex(crypto.getRandomValues(new Uint8Array(size)));
  var digest = async (str) => hex(await crypto.subtle.digest("SHA-256", utf8.encode(str)));
  function fail(status, message) {
    throw Object.assign(new Error(message), { status });
  }
  async function equalSecrets(a, b) {
    const key = await crypto.subtle.importKey(
      "raw",
      crypto.getRandomValues(new Uint8Array(32)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
    const expected = await crypto.subtle.sign("HMAC", key, utf8.encode(a));
    return crypto.subtle.verify("HMAC", key, expected, utf8.encode(b));
  }
  async function checkPassword(config, body) {
    if (typeof body?.user !== "string" || body.user.length > 32 || typeof body.password !== "string" || body.password.length < 15 || body.password.length > 128) {
      return false;
    }
    const key = await crypto.subtle.importKey("raw", utf8.encode(body.password), "PBKDF2", false, ["deriveBits"]);
    const derived = await crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt: utf8.encode(config.salt),
      iterations: 6e5,
      hash: "SHA-256"
    }, key, 256);
    return equalSecrets(config.hash + ":" + config.user, hex(derived) + ":" + body.user);
  }
  var recent = /* @__PURE__ */ new Map();
  function enforceLimit(ip) {
    const hits = [...recent.values()];
    if (hits.length >= MAX_TOTAL || hits.filter((hit) => hit.ip === ip).length >= MAX_IP) {
      fail(429, "\u767B\u5F55\u5C1D\u8BD5\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u5341\u5206\u949F\u540E\u518D\u8BD5\u3002");
    }
  }
  async function login(request, config, kv, body) {
    const ip = await digest(config.salt + ":" + (request.eo?.clientIp || "unknown"));
    const now = Date.now();
    for (const [id2, hit] of recent) if (hit.at <= now - WINDOW) recent.delete(id2);
    enforceLimit(ip);
    const stored = JSON.parse(await kv.get(attemptsKey) || "[]");
    for (const hit of stored) if (hit.at > now - WINDOW) recent.set(hit.id, hit);
    enforceLimit(ip);
    const id = random(12);
    recent.set(id, { id, ip, at: now });
    let valid;
    try {
      valid = await checkPassword(config, body);
    } finally {
      if (valid) recent.delete(id);
    }
    if (!valid) {
      await kv.put(attemptsKey, JSON.stringify([...recent.values()]));
      fail(401, "\u7528\u6237\u540D\u6216\u5BC6\u7801\u9519\u8BEF\u3002");
    }
    for (let i = 0; i < 4; i++) {
      const token = random(32);
      const slot = slotFor(token);
      const previous = await kv.get(slot);
      if (previous && JSON.parse(previous).expires > now) continue;
      await kv.put(slot, JSON.stringify({
        proof: await proof(config, token),
        expires: Date.now() + SESSION_TTL
      }));
      return { response: { user: config.user, csrf: token } };
    }
    fail(503, "\u6682\u65F6\u65E0\u6CD5\u521B\u5EFA\u4F1A\u8BDD\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  }
  var slotFor = (token) => "writer_session_" + token.slice(0, 3);
  var proof = (config, token) => digest([config.user, config.salt, config.hash, token].join(":"));
  async function authenticate({ request, config, kv, route, body }) {
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(config?.user || "") || !/^[a-f0-9]{32}$/.test(config?.salt || "") || !/^[a-f0-9]{64}$/.test(config?.hash || "") || !kv) {
      fail(503, "\u5199\u4F5C\u53F0\u6682\u672A\u542F\u7528\u3002");
    }
    if (route === "login") return login(request, config, kv, body);
    const token = request.headers.get("X-CSRF-Token") || "";
    if (/^[a-f0-9]{64}$/.test(token)) {
      const slot = slotFor(token);
      const session = JSON.parse(await kv.get(slot) || "null");
      if (session?.expires > Date.now() && await equalSecrets(session.proof, await proof(config, token))) {
        if (route === "logout") await kv.delete(slot);
        else if (route === "session") return { response: { user: config.user, csrf: token } };
        else return { user: config.user };
      }
    }
    if (route === "session") return { response: { user: null } };
    if (route === "logout") return { response: { ok: true } };
    fail(401, "\u8BF7\u91CD\u65B0\u767B\u5F55\uFF0C\u7EE7\u7EED\u5199\u4F5C\u3002");
  }

  // writer/edge.mjs
  var origin = "https://lvjf.space";
  var prefix = "/write/api/";
  var idPattern = /^[a-f0-9]{32}$/;
  var done = (status) => status === "deployed" || status === "failed";
  var randomId = () => crypto.randomUUID().replace(/-/g, "");
  var headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, no-store, max-age=0",
    "cdn-cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex, nofollow",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "cross-origin-resource-policy": "same-origin"
  };
  var reply = (data, status = 200) => new Response(JSON.stringify(data), { headers, status });
  function check(ok, message, status = 400) {
    if (!ok) throw Object.assign(new Error(message), { status });
  }
  function content(input) {
    const clean = (text, max) => {
      check(
        typeof text === "string" && text.length <= max && !/[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text),
        "\u6587\u7A3F\u8D85\u8FC7\u957F\u5EA6\u9650\u5236\u6216\u542B\u6709\u65E0\u6548\u5B57\u7B26\u3002"
      );
      return text.replace(/\r\n?/g, "\n");
    };
    const labels = (items, max) => {
      check(Array.isArray(items) && items.length <= max, "\u5206\u7C7B\u6700\u591A 5 \u4E2A\uFF0C\u6807\u7B7E\u6700\u591A 15 \u4E2A\u3002");
      return [...new Set(items.map((item) => {
        const value = clean(item, 32).trim().normalize("NFC");
        check(/^[\p{L}\p{N}_+ -]+$/u.test(value), "\u5206\u7C7B\u548C\u6807\u7B7E\u4EC5\u5141\u8BB8\u6587\u5B57\u3001\u6570\u5B57\u3001\u7A7A\u683C\u3001\u77ED\u6A2A\u7EBF\u3001\u4E0B\u5212\u7EBF\u548C\u52A0\u53F7\u3002");
        return value;
      }))];
    };
    const title = clean(input.title, 160).trim();
    check(!/[\r\n\u2028\u2029]/.test(title), "\u6807\u9898\u53EA\u80FD\u5199\u4E00\u884C\u3002");
    return {
      title,
      description: clean(input.description, 500).trim(),
      body: clean(input.body, 1e5),
      categories: labels(input.categories, 5),
      tags: labels(input.tags, 15)
    };
  }
  function summary({ id, title, revision, updatedAt, slug, job }) {
    return { id, title, revision, updatedAt, slug, job };
  }
  async function handle({ request, env }) {
    const url = new URL(request.url);
    const h = request.headers;
    check(url.origin === origin && url.pathname.startsWith(prefix) && !url.search, "\u65E0\u6548\u7684\u7AD9\u70B9\u5730\u5740\u3002", 403);
    const route = url.pathname.slice(prefix.length);
    const method = request.method;
    const worker = route === "pull" || route === "report";
    const isPost = ["login", "logout", "write", "pull", "report"].includes(route) || route === "drafts" && method === "POST";
    check(method === (isPost ? "POST" : "GET"), "\u8BF7\u6C42\u65B9\u6CD5\u4E0D\u652F\u6301\u3002", 405);
    if (!worker) {
      check(!h.get("sec-fetch-site") || h.get("sec-fetch-site") === "same-origin", "\u8BF7\u6C42\u6765\u6E90\u65E0\u6548\u3002", 403);
      check(!isPost && !h.get("origin") || h.get("origin") === origin, "\u8BF7\u6C42\u6765\u6E90\u65E0\u6548\u3002", 403);
    }
    const kv = typeof WRITER_KV === "undefined" ? env?.WRITER_KV : WRITER_KV;
    const unavailable = "\u5199\u4F5C\u53F0\u8FD8\u672A\u542F\u7528\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002";
    check(kv && typeof kv.get === "function", unavailable, 503);
    const read = async (key) => JSON.parse(await kv.get(key) || "null");
    const put = (key, data) => kv.put(key, JSON.stringify(data));
    const config = await read("writer_config");
    check(config && /^[a-f0-9]{64}$/.test(config.workerHash) && /^[a-f0-9]{64}$/.test(config.hash) && /^[a-f0-9]{32}$/.test(config.salt) && /^[\w.-]{3,32}$/.test(config.user), unavailable, 503);
    let body;
    if (isPost) {
      check(/^application\/json(?:;\s*charset=utf-8)?$/i.test(h.get("content-type") || ""), "\u9700\u8981 JSON\u3002", 415);
      const limit = route === "drafts" ? 64e4 : 4096;
      check(Number(h.get("content-length") || 0) <= limit, "\u8BF7\u6C42\u5185\u5BB9\u8FC7\u957F\u3002", 413);
      const raw = await request.text();
      check(raw.length <= limit, "\u8BF7\u6C42\u5185\u5BB9\u8FC7\u957F\u3002", 413);
      try {
        body = JSON.parse(raw);
      } catch {
        check(false, "\u8BF7\u6C42\u683C\u5F0F\u65E0\u6548\u3002");
      }
      check(body && typeof body === "object" && !Array.isArray(body), "\u8BF7\u6C42\u683C\u5F0F\u65E0\u6548\u3002");
    }
    if (worker) {
      const key = /^Bearer ([0-9a-f]{64})$/.exec(h.get("authorization") || "")?.[1];
      check(key, "\u672A\u6388\u6743\u3002", 401);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
      const expected = config.workerHash.match(/../g);
      const mismatch = new Uint8Array(hash).reduce((n, b, i) => n | b ^ parseInt(expected[i], 16), 0);
      check(!mismatch, "\u672A\u6388\u6743\u3002", 401);
      if (route === "pull") {
        const { keys } = await kv.list({ prefix: "queue_", limit: 5 });
        for (const { key: pointer } of keys) {
          const task = await read(pointer);
          if (!task) continue;
          const job2 = await read("job_" + task.id);
          if (!job2) continue;
          if (done(job2.status)) {
            await kv.delete(pointer);
            continue;
          }
          return { task };
        }
        return { task: null };
      }
      check(idPattern.test(body.id) && ["building", "pushing", "deployed", "failed"].includes(body.status), "\u65E0\u6548\u4EFB\u52A1\u3002");
      const job = await read("job_" + body.id);
      check(job, "\u4EFB\u52A1\u540C\u6B65\u4E2D\uFF0C\u8BF7\u91CD\u8BD5\u3002", 409);
      if (done(job.status)) return { ok: true };
      check(!body.slug || /^[0-9a-f]{1,8}$/.test(body.slug), "\u65E0\u6548\u6587\u7AE0\u94FE\u63A5\u3002");
      const updated = { ...job, status: body.status, message: String(body.message || "").slice(0, 180), slug: body.slug || null };
      await put("job_" + job.id, updated);
      if (done(updated.status)) {
        await kv.delete("queue_" + job.created + "_" + job.id);
        const current = await read("latest_" + job.document);
        if (current === job.id) {
          const index = await read("index") || [];
          for (const item of index) {
            if (item.id !== job.document) continue;
            item.job = updated;
            if (body.status === "deployed") item.slug = updated.slug;
          }
          await put("index", index);
        }
      }
      return { ok: true };
    }
    const auth = await authenticate({ request, config, kv, route, body });
    if (auth.response) return auth.response;
    check(auth.user, "\u9700\u8981\u767B\u5F55\u3002", 401);
    async function load(id) {
      check(typeof id === "string" && idPattern.test(id), "\u65E0\u6548\u6587\u7A3F\u3002");
      const doc = await read("draft_" + id);
      check(doc, "\u6587\u7A3F\u5C1A\u672A\u540C\u6B65\uFF0C\u8BF7\u7A0D\u540E\u91CD\u65B0\u6253\u5F00\u3002", 404);
      const latest = await read("latest_" + id);
      doc.job = latest ? await read("job_" + latest) : null;
      if (route === "write") check(!latest || doc.job, "\u4EFB\u52A1\u6B63\u5728\u540C\u6B65\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002", 409);
      if (doc.job?.status === "deployed") doc.slug = doc.job.slug;
      return doc;
    }
    if (route === "drafts" && !isPost) return { drafts: await read("index") || [] };
    if (/^drafts\/[a-f0-9]{32}$/.test(route)) return load(route.slice(7));
    if (/^jobs\/[a-f0-9]{32}$/.test(route)) {
      const job = await read("job_" + route.slice(5));
      check(job, "\u4EFB\u52A1\u72B6\u6001\u5C1A\u672A\u540C\u6B65\u3002", 404);
      return job;
    }
    if (route === "drafts") {
      const fresh = body.id === null;
      const existing = fresh ? null : await load(body.id);
      check(body.revision === (existing?.revision || 0), "\u6587\u7A3F\u7248\u672C\u6709\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u6216\u53E6\u5B58\u4E3A\u65B0\u7A3F\u3002", 409);
      const now = Date.now();
      const doc = {
        id: existing?.id || randomId(),
        revision: Math.max(now * 1024 + crypto.getRandomValues(new Uint16Array(1))[0] % 1024, body.revision + 1),
        updatedAt: new Date(now).toISOString(),
        slug: existing?.slug || null,
        ...content(body)
      };
      const index = (await read("index") || []).filter((item) => item.id !== doc.id);
      check(index.length < 1e3, "\u6587\u7A3F\u8FC7\u591A\uFF0C\u8BF7\u5148\u5F52\u6863\u3002", 409);
      await put("revision_" + doc.id + "_" + doc.revision, doc);
      await put("draft_" + doc.id, doc);
      const result = { ...doc, job: existing?.job || null };
      await put("index", [summary(result), ...index]);
      return result;
    }
    if (route === "write") {
      const doc = await load(body.id);
      check(doc.revision === body.revision, "\u7248\u672C\u672A\u540C\u6B65\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u53E6\u5B58\u4E3A\u65B0\u7A3F\u3002", 409);
      check(doc.title && doc.body.trim(), "\u53D1\u5E03\u524D\u8BF7\u586B\u5199\u6807\u9898\u4E0E\u6B63\u6587\u3002");
      if (doc.job && !done(doc.job.status)) {
        check(doc.job.revision === body.revision, "\u4E0A\u4E00\u7BC7\u4FEE\u6539\u6B63\u5728\u53D1\u5E03\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002", 409);
        return doc;
      }
      if (doc.job?.status === "deployed" && doc.job.revision === doc.revision) return doc;
      const created = Date.now();
      const job = {
        id: randomId(),
        document: doc.id,
        revision: doc.revision,
        created,
        status: "queued",
        message: "\u7B49\u5F85\u670D\u52A1\u5668\u9886\u53D6\uFF0C\u8DE8\u5730\u533A\u540C\u6B65\u53EF\u80FD\u9700\u8981\u7EA6\u4E00\u5206\u949F\u3002",
        slug: doc.slug
      };
      await put("job_" + job.id, job);
      await put("latest_" + doc.id, job.id);
      await put("queue_" + created + "_" + job.id, { id: job.id, document: doc.id, revision: doc.revision, ...content(doc) });
      const index = await read("index") || [];
      const row = index.find((item) => item.id === doc.id);
      if (row && row.revision === doc.revision) {
        row.job = job;
        await put("index", index);
      }
      return { ...doc, job };
    }
    check(false, "\u6CA1\u6709\u6B64\u63A5\u53E3\u3002", 404);
  }
  async function onRequest(context) {
    try {
      return reply(await handle(context));
    } catch (error) {
      if (error.status >= 400 && error.status < 500) return reply({ error: error.message }, error.status);
      return reply({ error: "\u5199\u4F5C\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u68C0\u67E5\u914D\u7F6E\u6216\u7A0D\u540E\u91CD\u8BD5\u3002" }, 503);
    }
  }
  return __toCommonJS(edge_exports);
})();
export function onRequest(ctx) { return writerApi.default(ctx); }
export default onRequest;
