import assert from "node:assert/strict";
import fs from "node:fs";
import test, { type TestContext } from "node:test";

import { type Handler, ok, runCli, startSite, tempConfig } from "./helpers/site.ts";

const batches = "/api/v1/virtual-human-filings/batches";
const humans = "/api/v1/virtual-humans";
const library = "/api/v1/asset-library/items";
const check = "/api/v1/generation-tasks/filing-check";
const largeID = "18446744073709551615";

async function fixture(context: TestContext, handler: Handler) {
  const site = await startSite(handler);
  const root = tempConfig({ base: site.base, token: "test" });
  context.after(async () => {
    await site.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    requests: site.requests,
    run: (...args: string[]) =>
      runCli(["asset", "filing", ...args, "--json"], { XDG_CONFIG_HOME: root }),
  };
}

test("批量预检和提交保留归属、精确编号、跳过结果和重放载荷", async (context) => {
  const skipped = { asset_id: "12", state: "skipped", reason: "image_limit" };
  const site = await fixture(context, ({ path, method }) => {
    if (path === `${batches}/preview`) return ok([skipped]);
    if (path === batches && method === "POST") return ok({ id: "abc", items: [skipped] }, 202);
  });
  const images = [
    "--channel",
    "ark",
    "--channel",
    "ark-alt",
    "--image",
    `${largeID}=林夏, 主图`,
    "--image",
    "12=小雨",
  ];
  const preview = await site.run("preview", ...images);
  assert.equal(preview.code, 0, preview.stderr || preview.stdout);
  assert.deepEqual(JSON.parse(preview.stdout).data, [skipped]);
  const submit = ["submit", ...images, "--request-key", "scene-01"];
  for (const attempt of [await site.run(...submit), await site.run(...submit)]) {
    assert.equal(attempt.code, 0, attempt.stderr || attempt.stdout);
    assert.deepEqual(JSON.parse(attempt.stdout).data, { id: "abc", items: [skipped] });
  }
  assert.equal(site.requests.length, 3);
  assert.equal(site.requests[0]?.body.mode, "each");
  assert.deepEqual(site.requests[0]?.body.channels, ["ark", "ark-alt"]);
  assert.match(
    site.requests[0]?.raw ?? "",
    new RegExp(`"asset_id":${largeID},"name":"林夏, 主图"`),
  );
  assert.equal(site.requests[1]?.body.request_key, "scene-01");
  assert.equal(site.requests[1]?.raw, site.requests[2]?.raw);
});

test("在发送请求前拒绝重复、超限、溢出、缺值或冲突的批次参数", async (context) => {
  const site = await fixture(context, () => undefined);
  for (const args of [
    ["--asset-id", "7", "--asset-ids", "7,8"],
    ["--asset-ids", Array.from({ length: 21 }, (_, index) => index + 1).join(",")],
    ["--asset-id", "18446744073709551616"],
    ["--asset-ids"],
    ["--asset-id", "7", "--image", "8=林夏"],
    ["--asset-ids", "7,8", "--human-id", "abc"],
  ]) {
    const result = await site.run(
      "submit",
      "--model",
      "seedance",
      "--new-human",
      "小林",
      "--request-key",
      "key",
      ...args,
    );
    assert.equal(result.code, 2, result.stderr || result.stdout);
  }
  assert.deepEqual(site.requests, []);
});

test("列表按图聚合备案，保留缺记录和待确认的区别及空页游标", async (context) => {
  const site = await fixture(context, ({ path, query }) => {
    if (path === humans)
      return ok({
        items: [
          {
            id: "person",
            name: "林夏",
            images: [
              {
                id: "pic1",
                asset: { id: 1 },
                status: "active",
                filings: [{ channel: "ark", status: "active" }],
              },
              { id: "pic2", asset: { id: 2 }, status: "pending", phase: "confirmation_pending" },
            ],
          },
        ],
      });
    if (path !== library) return;
    const cursor = query.get("cursor");
    if (!cursor) return ok({ items: [{ asset: { id: 1 } }], next_cursor: "page-2" });
    return {
      body: Buffer.from(
        `{"code":0,"data":{"items":[{"asset":{"id":2}},{"name":"新图","asset":{"id":${largeID}}}],"next_cursor":""}}`,
      ),
    };
  });
  const first = await site.run("list", "--status", "unfiled", "--limit", "1");
  assert.equal(first.code, 0, first.stderr || first.stdout);
  assert.deepEqual(JSON.parse(first.stdout).data.items, []);
  assert.equal(JSON.parse(first.stdout).data.next_cursor, "page-2");
  const second = await site.run("list", "--status", "unfiled", "--cursor", "page-2");
  assert.equal(second.code, 0, second.stderr || second.stdout);
  assert.deepEqual(
    JSON.parse(second.stdout).data.items.map(
      ({ asset_id, state }: { asset_id: string; state: string }) => [asset_id, state],
    ),
    [
      ["2", "pending"],
      [largeID, "missing"],
    ],
  );
  assert.equal(JSON.parse(second.stdout).data.next_cursor, "");
  const filed = await site.run("list", "--source", "records", "--status", "filed");
  assert.equal(filed.code, 0, filed.stderr || filed.stdout);
  assert.deepEqual(
    JSON.parse(filed.stdout).data.items.map(({ asset_id }: { asset_id: string }) => asset_id),
    ["1"],
  );
  assert.equal(site.requests.find(({ path }) => path === library)?.query.get("folder_id"), "all");
});

test("模型列表检查按 20 张分组，以目标渠道为准", async (context) => {
  const site = await fixture(context, ({ path, body, query }) => {
    if (path === humans) return ok({ items: [] });
    if (path === "/api/v1/assets/generated" && query.get("kind") === "image") {
      return ok({
        items: Array.from({ length: 21 }, (_, index) => ({ asset: { id: index + 1 } })),
        next_cursor: "",
      });
    }
    if (path === check)
      return ok({
        supported: true,
        channel: "ark",
        images: body.asset_ids.map((id: string) => ({
          asset_id: id,
          state: id === "21" ? "active" : "missing",
        })),
      });
  });
  const result = await site.run(
    "list",
    "--source",
    "generated",
    "--model",
    "seedance",
    "--status",
    "filed",
  );
  assert.equal(result.code, 0, result.stderr || result.stdout);
  assert.deepEqual(
    JSON.parse(result.stdout).data.items.map(({ asset_id }: { asset_id: string }) => asset_id),
    ["21"],
  );
  assert.deepEqual(
    site.requests.filter(({ path }) => path === check).map(({ body }) => body.asset_ids.length),
    [20, 1],
  );
});

test("模型绑定已知渠道时保留请求体，直接交给服务端校验和重放", async (context) => {
  const site = await fixture(context, ({ path, method }) => {
    if (path === batches && method === "POST") return ok({ id: "abc", items: [] }, 202);
  });
  const humanID = "ab".repeat(16);
  const result = await site.run(
    "submit",
    "--asset-ids",
    "8,9",
    "--model",
    "seedance",
    "--channel",
    "ark",
    "--human-id",
    humanID,
    "--request-key",
    "existing",
  );
  assert.equal(result.code, 0, result.stderr || result.stdout);
  assert.deepEqual(
    site.requests.map(({ path, body }) => ({ path, body })),
    [
      {
        path: batches,
        body: {
          mode: "existing",
          human_id: humanID,
          channels: ["ark"],
          model_key: "seedance",
          request_key: "existing",
          items: [{ asset_id: 8 }, { asset_id: 9 }],
        },
      },
    ],
  );
});

test("目标列表返回可送审渠道和已有真人编号", async (context) => {
  const site = await fixture(context, ({ path }) => {
    if (path === humans)
      return ok({
        filing_ready: true,
        filing_channels: [{ key: "ark", site: "CN" }],
        items: [{ id: "human", name: "林夏", images: [] }],
      });
  });
  const result = await site.run("targets");
  assert.equal(result.code, 0, result.stderr || result.stdout);
  assert.deepEqual(JSON.parse(result.stdout).data, {
    filing_ready: true,
    channels: [{ key: "ark", site: "CN" }],
    humans: [{ id: "human", name: "林夏", image_count: 0 }],
  });
});

test("单图重放保留原命令名称与请求键中的首尾空格", async (context) => {
  const site = await fixture(context, ({ path }) => {
    if (path === check) return ok({ supported: true, channel: "ark", images: [] });
    if (path === batches) return ok({ id: "abc", items: [] }, 202);
  });
  const result = await site.run(
    "submit",
    "--asset-id",
    "7",
    "--model",
    "seedance",
    "--new-human",
    " 林夏 ",
    "--request-key",
    " project-v1 ",
  );
  assert.equal(result.code, 0, result.stderr || result.stdout);
  assert.equal(site.requests[1]?.body.name, " 林夏 ");
  assert.equal(site.requests[1]?.body.request_key, " project-v1 ");
});

test("模型检查渠道切换时不输出混合统计", async (context) => {
  const site = await fixture(context, ({ path, body }, count) => {
    if (path === humans) return ok({ items: [] });
    if (path === library)
      return ok({
        items: Array.from({ length: 21 }, (_, index) => ({ asset: { id: index + 1 } })),
        next_cursor: "",
      });
    if (path === check)
      return ok({
        supported: true,
        channel: count === 3 ? "ark" : "ark-alt",
        images: body.asset_ids.map((id: string) => ({ asset_id: id, state: "active" })),
      });
  });
  const result = await site.run("list", "--model", "seedance");
  assert.equal(result.code, 1, result.stderr || result.stdout);
  assert.match(JSON.parse(result.stdout).error.message, /渠道发生变更/);
});

test("批次历史、恢复动作、暂停等待和需手动确认", async (context) => {
  const paused = { id: "abc", paused: true, items: [{ asset_id: "1", state: "processing" }] };
  const attention = {
    id: "abc",
    paused: false,
    items: [{ asset_id: "1", state: "confirmation_pending", can_refresh: true }],
  };
  const site = await fixture(context, ({ path, query }) => {
    if (path === batches && query.get("status") === "attention" && query.get("before") === "prev")
      return ok({ items: [attention], before: "more" });
    if (path === `${batches}/abc`) return ok(paused);
    if (path === `${batches}/manual`) return ok(attention);
    if (path === `${batches}/abc/actions/resume`) return ok(attention);
    if (path === `${batches}/abc/export`) return ok("备案报告");
  });
  for (const [args, data] of [
    [
      ["batches", "--status", "attention", "--before", "prev"],
      { items: [attention], before: "more" },
    ],
    [["status", "abc", "--wait", "--timeout", "1"], paused],
    [["status", "manual", "--wait", "--timeout", "1"], attention],
    [["resume", "abc"], attention],
    [["export", "abc"], "备案报告"],
  ] as const) {
    const result = await site.run(...args);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.deepEqual(JSON.parse(result.stdout).data, data);
  }
  assert.equal(site.requests.length, 5);
  assert.equal(site.requests[3]?.method, "POST");
});

test("批次等待超时返回退出码 3 和最近一次进度", async (context) => {
  const queued = { id: "abc", paused: false, items: [{ asset_id: "1", state: "queued" }] };
  const site = await fixture(context, ({ path }) => {
    if (path === `${batches}/abc`) return ok(queued);
  });
  const result = await site.run("status", "abc", "--wait", "--timeout", "1", "--interval", "5");
  assert.equal(result.code, 3, result.stderr || result.stdout);
  assert.deepEqual(JSON.parse(result.stdout).data, queued);
  assert.equal(site.requests.length, 1);
});
