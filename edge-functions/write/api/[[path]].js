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

  // writer/images.mjs
  var maxImageBytes = 45e4;
  var imageId = /^[0-9a-f]{64}$/;
  function validImageData(value) {
    if (typeof value !== "string" || value.length < 32 || value.length > maxImageBytes * 4 / 3 || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
    const head = atob(value.slice(0, 24));
    return head.startsWith("RIFF") && head.slice(8, 15) === "WEBPVP8";
  }

  // writer/edge-auth.mjs
  var utf8 = new TextEncoder();
  async function digest(value) {
    const hash = await crypto.subtle.digest("SHA-256", utf8.encode(value));
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function deny() {
    throw Object.assign(new Error("\u672A\u6388\u6743\u3002"), { status: 401 });
  }
  async function identity(request, route, body) {
    if (route === "salt") return {};
    if (route === "login") {
      if (typeof body.user !== "string" || !/^[a-zA-Z0-9_.-]{3,32}$/.test(body.user) || typeof body.proof !== "string" || !/^[a-f0-9]{64}$/.test(body.proof)) deny();
      return {
        user: body.user,
        token: body.proof,
        client: await digest("lvjf-login-v1:" + (request.eo?.clientIp || "unknown"))
      };
    }
    if (route === "pull" || route === "report" || route === "pull-image") {
      const key = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("authorization") || "")?.[1];
      if (!key) deny();
      return { token: await digest("lvjf-worker-v1:" + key) };
    }
    const token = request.headers.get("x-csrf-token");
    if (token && /^[a-f0-9]{64}$/.test(token)) return { token };
    if (route === "session" || route === "logout") return {};
    deny();
  }

  // writer/supabase.mjs
  var endpoint = "https://obdyhomyrznptjtywmgt.supabase.co/rest/v1/rpc/lvjf_writer";
  var publishable = "sb_publishable_Slda6z_GtdCCJ-HR2MVeEw_pVQkexBD";
  async function rpc(arg) {
    const image = ["upload", "image", "pull-image"].includes(arg.op);
    const response = await fetch(image ? endpoint + "_image" : endpoint, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json", apikey: publishable, "Cache-Control": "no-store" },
      body: JSON.stringify({ arg })
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("Database unavailable");
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Unexpected RPC response");
    return data;
  }

  // writer/edge.mjs
  var origin = "https://lvjf.space";
  var prefix = "/write/api/";
  var idPattern = /^[a-f0-9]{32}$/;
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
  async function handle(request, call) {
    const url = new URL(request.url);
    const h = request.headers;
    check(url.origin === origin && url.pathname.startsWith(prefix) && !url.search, "\u65E0\u6548\u7684\u7AD9\u70B9\u5730\u5740\u3002", 403);
    const route = url.pathname.slice(prefix.length);
    const method = request.method;
    const worker = ["pull", "report", "pull-image"].includes(route);
    const isPost = worker || ["login", "logout", "write", "delete", "upload", "image"].includes(route) || route === "drafts" && method === "POST";
    check(method === (isPost ? "POST" : "GET"), "\u8BF7\u6C42\u65B9\u6CD5\u4E0D\u652F\u6301\u3002", 405);
    if (!worker) {
      check(!h.get("sec-fetch-site") || h.get("sec-fetch-site") === "same-origin", "\u8BF7\u6C42\u6765\u6E90\u65E0\u6548\u3002", 403);
      check(!isPost && !h.get("origin") || h.get("origin") === origin, "\u8BF7\u6C42\u6765\u6E90\u65E0\u6548\u3002", 403);
    }
    let body;
    if (isPost) {
      check(/^application\/json(?:;\s*charset=utf-8)?$/i.test(h.get("content-type") || ""), "\u9700\u8981 JSON\u3002", 415);
      const limit = ["drafts", "upload"].includes(route) ? 64e4 : 4096;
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
    const arg = await identity(request, route, body);
    const isId = (id) => typeof id === "string" && idPattern.test(id);
    if (["salt", "delete-salt", "login", "session", "logout", "pull"].includes(route)) {
      arg.op = route;
    } else if (route === "upload") {
      check(validImageData(body.data), "\u56FE\u7247\u683C\u5F0F\u6216\u5927\u5C0F\u4E0D\u7B26\u5408\u8981\u6C42\u3002");
      arg.op = route;
      arg.data = body.data;
    } else if (route === "image" || route === "pull-image") {
      check(typeof body.image === "string" && imageId.test(body.image), "\u65E0\u6548\u56FE\u7247\u3002");
      arg.op = route;
      arg.image = body.image;
      if (route === "pull-image") {
        check(isId(body.id), "\u65E0\u6548\u4EFB\u52A1\u3002");
        arg.id = body.id;
      }
    } else if (route === "report") {
      check(isId(body.id) && ["building", "pushing", "deployed", "failed"].includes(body.status), "\u65E0\u6548\u4EFB\u52A1\u3002");
      check(body.slug == null || typeof body.slug === "string" && /^[0-9a-f]{1,8}$/.test(body.slug), "\u65E0\u6548\u6587\u7AE0\u94FE\u63A5\u3002");
      arg.op = "report";
      arg.id = body.id;
      arg.data = { status: body.status, message: String(body.message || "").slice(0, 180), slug: body.slug ?? null };
    } else if (route === "drafts" && !isPost) {
      arg.op = "list";
    } else if (["drafts", "write", "delete"].includes(route)) {
      check(isId(body.id) || route === "drafts" && body.id === null, "\u65E0\u6548\u6587\u7A3F\u3002");
      check(Number.isSafeInteger(body.revision) && body.revision >= 0, "\u65E0\u6548\u7248\u672C\u3002");
      arg.id = body.id;
      arg.revision = body.revision;
      arg.op = route === "drafts" ? "save" : route;
      if (route === "delete") {
        check(body.revision > 0, "\u65E0\u6548\u7248\u672C\u3002");
        if (body.proof !== void 0) {
          check(typeof body.proof === "string" && /^[a-f0-9]{64}$/.test(body.proof), "\u5220\u9664\u5BC6\u7801\u683C\u5F0F\u65E0\u6548\u3002");
          arg.proof = body.proof;
        }
      }
      if (arg.op === "save") arg.data = content(body);
    } else {
      const [kind, id, version, extra] = route.split("/");
      check(isId(id) && extra === void 0, "\u6CA1\u6709\u6B64\u63A5\u53E3\u3002", 404);
      arg.id = id;
      if (kind === "history" && version !== void 0) {
        check(/^[1-9][0-9]{0,15}$/.test(version) && Number.isSafeInteger(Number(version)), "\u65E0\u6548\u7248\u672C\u3002");
        arg.op = "version";
        arg.revision = Number(version);
      } else {
        check(version === void 0 && ["history", "drafts", "jobs"].includes(kind), "\u6CA1\u6709\u6B64\u63A5\u53E3\u3002", 404);
        arg.op = { drafts: "get", jobs: "job", history: "history" }[kind];
      }
    }
    const result = await call(arg);
    const messages = {
      400: "\u6587\u7A3F\u6216\u53D1\u5E03\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u6838\u5BF9\u6807\u9898\u548C\u6B63\u6587\u3002",
      401: route === "login" ? "\u7528\u6237\u540D\u6216\u5BC6\u7801\u9519\u8BEF\u3002" : "\u8BF7\u91CD\u65B0\u767B\u5F55\uFF0C\u7EE7\u7EED\u5199\u4F5C\u3002",
      403: route === "delete" && !arg.proof ? "\u6587\u7AE0\u5DF2\u53D1\u5E03\uFF0C\u8BF7\u5237\u65B0\u5217\u8868\u540E\u8F93\u5165\u5220\u9664\u5BC6\u7801\u3002" : "\u5220\u9664\u5BC6\u7801\u9519\u8BEF\uFF0C\u8BF7\u91CD\u65B0\u8F93\u5165\u3002",
      404: ["image", "pull-image"].includes(route) ? "\u56FE\u7247\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u8BBF\u95EE\u3002" : "\u627E\u4E0D\u5230\u8FD9\u4EFD\u6587\u7A3F\u3001\u7248\u672C\u6216\u53D1\u5E03\u4EFB\u52A1\u3002",
      409: result.reason === "pending" ? "\u6587\u7A3F\u6B63\u5728\u53D1\u5E03\u6216\u5220\u9664\uFF0C\u8BF7\u7A0D\u540E\u5237\u65B0\u5217\u8868\u3002" : route === "delete" ? "\u6587\u7A3F\u5DF2\u6709\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u5217\u8868\u540E\u91CD\u65B0\u786E\u8BA4\u3002" : "\u6587\u7A3F\u5DF2\u6709\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u5217\u8868\u6216\u53E6\u5B58\u4E3A\u65B0\u7A3F\u3002",
      429: "\u5C1D\u8BD5\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u5728 10 \u5206\u949F\u540E\u91CD\u8BD5\u3002"
    };
    if (result.error !== void 0) {
      const status = result.error;
      if (Number.isInteger(status) && messages[status]) check(false, messages[status], status);
      throw new Error("RPC unavailable");
    }
    return result;
  }
  async function onRequest({ request }, call = rpc) {
    try {
      return reply(await handle(request, call));
    } catch (error) {
      if (error.status >= 400 && error.status < 500) return reply({ error: error.message }, error.status);
      return reply({ error: "\u5199\u4F5C\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u68C0\u67E5\u914D\u7F6E\u6216\u7A0D\u540E\u91CD\u8BD5\u3002" }, 503);
    }
  }
  return __toCommonJS(edge_exports);
})();
export function onRequest(ctx) { return writerApi.default(ctx); }
export default onRequest;
