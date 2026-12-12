/**
 * Atlas Cloud 视频插件（内置，契约 v1）。
 *
 * 对接 Atlas Cloud 的媒体生成接口（渠道 base_url 填 https://api.atlascloud.ai，不带路径）：
 *   - 提交：POST /api/v1/model/generateVideo，body 为 { model, prompt, ...模型参数 }
 *   - 轮询：GET  /api/v1/model/prediction/{id}
 *   响应外层是 { code, message, data }，data 里是 { id, status, outputs[], error }；
 *   status 取值 processing / completed / failed（文档里也写作 queued / succeeded，一并兼容）。
 *   出错时外层是 { code, msg }，HTTP 状态码与 code 一致。
 *
 * 模型（upstreamModel）：Atlas 模型广场里 type 为 Video 的模型 ID，例如 bytedance/seedance-v1-pro-fast/text-to-video、
 *   bytedance/seedance-v1-pro-fast/image-to-video、google/veo3.1-fast/image-to-video（列表见 https://api.atlascloud.ai/api/v1/models）。
 *
 * 鉴权：bearer，渠道 Key 由宿主按 Authorization: Bearer 注入。
 *
 * 用户输入（宿主按模型 capabilities 校验后传入）：
 *   prompt、negative_prompt、images（第 1 张 → image 首帧，第 2 张 → last_image 尾帧）、duration、
 *   aspect_ratio、resolution、generate_audio、seed。没填的参数不发，由上游取模型默认值。
 *
 * 写法说明：goja 只保证 ES5.1 + 部分 ES6，所以用 var / function，不用可选链与空值合并。
 */

module.exports = {
  meta: {
    apiVersion: 1,
    key: "atlascloud-video",
    name: "Atlas Cloud · 视频",
    version: "1.0.0",
    vendor: "atlascloud",
    description: "Atlas Cloud 视频生成：文生视频、图生视频、首尾帧（异步提交 + 轮询）",
    auth: { type: "bearer" },
    endpoints: {
      video: { mode: "async", method: "POST", path: "/api/v1/model/generateVideo" },
    },
    poll: { firstDelay: 10, interval: 5, maxInterval: 15, jitter: 0.2 },
  },

  buildSubmitRequest: function (ctx) {
    var input = ctx.input || {};
    var body = { model: ctx.model.upstreamModel };
    if (typeof input.prompt === "string" && input.prompt !== "") {
      body.prompt = input.prompt;
    }
    copyString(body, "negative_prompt", input.negative_prompt);
    copyString(body, "aspect_ratio", input.aspect_ratio);
    copyString(body, "resolution", input.resolution);
    if (typeof input.duration === "number" && input.duration > 0) {
      body.duration = input.duration;
    }
    if (typeof input.generate_audio === "boolean") {
      body.generate_audio = input.generate_audio;
    }
    if (typeof input.seed === "number") {
      body.seed = input.seed;
    }
    var images = isArray(input.images) ? input.images : [];
    if (images.length > 0) {
      body.image = { __fileRef: images[0], as: "url" };
    }
    if (images.length > 1) {
      body.last_image = { __fileRef: images[1], as: "url" };
    }
    return { method: "POST", path: "/api/v1/model/generateVideo", json: body, timeout: 60 };
  },

  parseSubmitResponse: function (ctx, resp) {
    var body = resp.body && typeof resp.body === "object" ? resp.body : {};
    var data = body.data && typeof body.data === "object" ? body.data : null;
    if (!data || !data.id) {
      var msg = upstreamMessage(body);
      if (msg) {
        return { immediate: failed(msg, "") };
      }
      throw new Error("Atlas Cloud 提交响应没有 data.id");
    }
    var res = toResult(data);
    if (res.status === "succeeded" || res.status === "failed") {
      return { providerTaskId: String(data.id), immediate: res };
    }
    return { providerTaskId: String(data.id) };
  },

  buildQueryRequest: function (ctx) {
    return {
      method: "GET",
      path: "/api/v1/model/prediction/" + encodeURIComponent(ctx.task.providerTaskId),
      timeout: 30,
    };
  },

  parseQueryResponse: function (ctx, resp) {
    var body = resp.body && typeof resp.body === "object" ? resp.body : {};
    var data = body.data && typeof body.data === "object" ? body.data : null;
    if (!data) {
      return failed(upstreamMessage(body) || "Atlas Cloud 查询响应没有 data", "");
    }
    return toResult(data);
  },

  // 非 2xx：Atlas 返回 { code, msg }，也兼容 { message } 与 OpenAI 风格 { error: { message } }。
  classifyError: function (ctx, resp) {
    var body = resp.body && typeof resp.body === "object" ? resp.body : {};
    var msg = upstreamMessage(body) || (resp.text || "").slice(0, 300) || "上游返回 HTTP " + resp.status;
    return { class: classifyOf(msg, resp.status), message: msg };
  },

  buildCheckRequest: function (ctx) {
    return { method: "GET", path: "/v1/models", timeout: 15 };
  },
};

// toResult 把 Atlas 的 prediction（data）翻译成统一结果。
function toResult(data) {
  var status = String(data.status || "").toLowerCase();
  if (status === "completed" || status === "succeeded") {
    var outputs = [];
    var list = isArray(data.outputs) ? data.outputs : isArray(data.output) ? data.output : [];
    for (var i = 0; i < list.length; i++) {
      if (typeof list[i] === "string" && /^https?:\/\//i.test(list[i])) {
        outputs.push({ type: "url", url: list[i], media_type: "video" });
      }
    }
    if (outputs.length === 0) {
      return failed("Atlas Cloud 返回成功，但没有视频地址", "");
    }
    return { status: "succeeded", progress: 100, outputs: outputs };
  }
  if (status === "failed" || status === "canceled" || status === "cancelled") {
    var msg = typeof data.error === "string" && data.error ? data.error : "Atlas Cloud 任务失败（" + status + "）";
    return failed(msg, status);
  }
  if (status === "queued" || status === "created" || status === "pending") {
    return { status: "queued" };
  }
  if (status === "processing" || status === "running" || status === "starting" || status === "") {
    return { status: "running" };
  }
  return failed("Atlas Cloud 返回未知任务状态：" + status, "");
}

function classifyOf(msg, status) {
  var s = String(msg || "").toLowerCase();
  if (/nsfw|moderation|content[ _-]?policy|violat|safety|sensitive|违规|审核|敏感/.test(s)) {
    return "moderation";
  }
  if (status === 402 || /insufficient|billing|balance|quota|credit|arrears|余额|额度|欠费/.test(s)) {
    return "provider_balance";
  }
  if (status === 429 || /rate.?limit|too many/.test(s)) {
    return "retryable";
  }
  if (status >= 500) {
    return "retryable";
  }
  return "terminal";
}

function failed(message, code) {
  var err = { class: classifyOf(message, 400), message: message };
  if (code) {
    err.code = code;
  }
  return { status: "failed", error: err };
}

function upstreamMessage(body) {
  if (!body || typeof body !== "object") {
    return "";
  }
  if (typeof body.msg === "string" && body.msg) {
    return body.msg;
  }
  if (typeof body.message === "string" && body.message) {
    return body.message;
  }
  var e = body.error;
  if (e && typeof e === "object" && typeof e.message === "string" && e.message) {
    return e.message;
  }
  if (typeof e === "string" && e) {
    return e;
  }
  return "";
}

function copyString(body, key, v) {
  if (typeof v === "string" && v !== "") {
    body[key] = v;
  }
}

function isArray(v) {
  return Object.prototype.toString.call(v) === "[object Array]";
}
