import { expect, spyOn, test } from "bun:test";

import { FILING_BATCH_LIMIT } from "@/api/virtual-human/filing-batch";
import type { VirtualHumanDto } from "@/api/virtual-human/type";
import { installDom } from "@/tests/helpers/dom";
import type { CanvasNodeData, FlowNode } from "@/types";
import { toAssetItems, type AssetItem } from "@/utils/drama/assets";
import { enrollTarget } from "@/utils/virtual-human/virtual-human";

function item(id: string, assetId?: string, episodes = [1]): AssetItem {
  return {
    id,
    type: "character",
    name: id,
    label: id,
    look: "",
    episodes,
    status: assetId ? "done" : "idle",
    data: { kind: "character", label: id, assetId, src: assetId && `/files/${assetId}.png` },
  };
}

test("换图只能写入仍以原图为当前形象的角色", async () => {
  const { roleFilingReplacement } = await import("@/utils/drama/role-filing");
  const old = item("母亲", "101");
  const asset = enrollTarget(item("新形象", "102"))!;
  expect(roleFilingReplacement(old.data, "103", asset)).toBeNull();
  expect(roleFilingReplacement({ ...old.data, status: "running" }, "101", asset)).toBeNull();
  expect(roleFilingReplacement(old.data, "101", asset)).toMatchObject({
    assetId: "102",
    src: asset.url,
    outputs: [
      expect.objectContaining({ assetId: "101" }),
      expect.objectContaining({ assetId: "102" }),
    ],
  });
});

test("全剧备案按当前图片与渠道查询，共享图片按张计数", async () => {
  const { roleFilingProgress, roleFilingSummary } = await import("@/utils/drama/role-filing");
  const current = item("母亲", "101");
  const shared = item("母亲·便装", "101", [2]);
  const other = item("林川", "102", [3]);
  const empty = item("路人");
  const image = (assetId: string) => enrollTarget(item(assetId, assetId));
  const owners = new Map<string, VirtualHumanDto>([
    [
      "101",
      {
        id: "201",
        name: "母亲",
        status: "active",
        createdAt: "",
        images: [
          {
            id: "301",
            asset: image("101"),
            status: "failed",
            error: "",
            filings: [
              { channel: "a", site: "cn-beijing", status: "failed" },
              { channel: "b", site: "cn-beijing", status: "pending", canRefresh: true },
            ],
          },
          {
            id: "302",
            asset: image("103"),
            status: "active",
            error: "",
            filings: [{ channel: "a", site: "cn-beijing", status: "active" }],
          },
        ],
      },
    ],
  ]);
  expect(roleFilingSummary(owners.get("101"), "101")).toBe("需处理");
  const rows = roleFilingProgress([current, shared, other, empty], owners, "a");
  expect(rows.map(({ items, state }) => [items.map(({ name }) => name), state])).toEqual([
    [["母亲", "母亲·便装"], "attention"],
    [["林川"], "unfiled"],
    [["路人"], "missing"],
  ]);
  expect(roleFilingProgress([current], owners, "b")[0]?.state).toBe("attention");
  expect(roleFilingProgress([current], owners, "c")[0]?.state).toBe("unfiled");
  expect(roleFilingSummary(owners.get("101"), "103")).toBe("已通过 1 个渠道");
});

test("本剧进度跨集去重，切换视图与渠道，详情返回恢复位置和焦点", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const first = item("第一集角色", "101");
  const later = item("第二集角色", "102", [2]);
  const shared = { ...item("共用形象的角色", "102", [2]), look: "回忆造型" };
  const missing = item("等待出图的角色", undefined, [2]);
  const openHuman = spyOn({ open(_id: string, _imageId?: string) {} }, "open");
  const owners = new Map<string, VirtualHumanDto>([
    [
      "102",
      {
        id: "human",
        name: later.name,
        status: "active",
        createdAt: "",
        images: [
          {
            id: "image",
            asset: enrollTarget(later),
            status: "active",
            error: "",
            filings: [
              { channel: "a", site: "cn-beijing", status: "active" },
              { channel: "b", site: "cn-beijing", status: "failed", error: "渠道超时" },
            ],
          },
        ],
      },
    ],
  ]);
  const view = await dom.mount(
    <RoleFilingEntry
      items={[first, later, shared, missing]}
      filter={{ kind: "episode", no: 1 }}
      selectedIds={new Set()}
      available
      channels={[
        { key: "a", site: "cn-beijing" },
        { key: "b", site: "cn-beijing" },
      ]}
      owners={owners}
      onContinue={() => {}}
      onRecords={() => {}}
      onHuman={openHuman}
    />,
  );
  const panel = () => document.querySelector('[role="dialog"][data-open]');
  const button = (text: string) =>
    [...(panel()?.querySelectorAll("button") ?? [])].find((element) =>
      element.textContent?.includes(text),
    );
  const card = (name: string) =>
    panel()?.querySelector<HTMLButtonElement>(`button[aria-label="查看 ${name} 的形象详情"]`);
  try {
    await dom.click(view.container.querySelector("button"));
    expect(panel()?.textContent).not.toContain(later.name);
    await dom.click(button("本剧备案进度"));
    expect(panel()?.textContent).toContain(later.name);
    expect(button("列表")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("全部 · 2 张")).toBeDefined();
    expect(panel()?.querySelector("summary")?.textContent).toContain("1 个角色暂无形象");
    expect(panel()?.querySelector("details")?.textContent).toContain(missing.name);
    await dom.click(button("已通过 · 1 张"));
    expect(panel()?.textContent).not.toContain(first.name);
    expect(panel()?.querySelector("summary")).toBeNull();
    await dom.click(button("平铺"));
    expect(button("已通过 · 1 张")?.getAttribute("aria-pressed")).toBe("true");
    const grid = panel()?.querySelector("ul");
    expect(grid?.querySelectorAll("li")).toHaveLength(1);
    expect(card(later.name)?.closest("li")?.textContent).toContain("2 个角色");
    const results = grid?.parentElement;
    expect(results).toBeDefined();
    results!.scrollTop = 125;
    await dom.click(card(later.name));
    expect(panel()?.textContent).toContain("当前形象详情");
    expect(panel()?.textContent).toContain(`${shared.name} · ${shared.look}`);
    expect(openHuman).not.toHaveBeenCalled();
    await dom.click(button("返回本剧备案进度"));
    expect(panel()?.querySelector("ul")?.parentElement?.scrollTop).toBe(125);
    expect(document.activeElement).toBe(card(later.name));
    expect(button("平铺")?.getAttribute("aria-pressed")).toBe("true");
    const select = panel()?.querySelector("select");
    expect(select).toBeDefined();
    await dom.act(() => {
      select!.value = "b";
      select!.dispatchEvent(new dom.win.Event("change", { bubbles: true }));
    });
    expect(panel()?.textContent).toContain("没有符合此状态的形象");
    expect(button("平铺")?.getAttribute("aria-pressed")).toBe("true");
    await dom.click(button("需处理 · 1 张"));
    await dom.click(card(later.name));
    expect(panel()?.textContent).toContain("渠道超时");
    await dom.click(button("返回本剧备案进度"));
    await dom.click(button("选图备案"));
    expect(panel()?.textContent).toContain(first.name);
    await dom.click(button("本剧备案进度"));
    await dom.click(button("平铺"));
    await dom.click(card(first.name));
    expect(panel()?.textContent).toContain("未备案");
    expect(button("查看备案操作")).toBeUndefined();
    await dom.click(button("返回本剧备案进度"));
    await dom.click(card(later.name));
    await dom.click(button("查看备案操作"));
    expect(openHuman).toHaveBeenCalledWith("human", "image");
  } finally {
    await view.unmount();
    await dom.flush();
    dom.restore();
  }
});

test("本剧进度加载时保留显示方式，加载失败后可重试", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const { useState } = await import("react");
  const character = item("已出图", "101");
  const failureEvent = "role-filing-status-error";
  function Harness() {
    const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
    const fail = () => setStatus("error");
    return (
      <div
        onClick={(event) => {
          if ((event.target as HTMLElement).id === failureEvent) fail();
        }}
      >
        <button id={failureEvent}>模拟状态读取失败</button>
        <RoleFilingEntry
          items={[character]}
          filter={{ kind: "all" }}
          selectedIds={new Set()}
          available={status === "ready"}
          loading={status === "loading"}
          unavailableReason={status === "error" ? "备案状态加载失败。" : undefined}
          channels={status === "ready" ? [{ key: "a", site: "cn-beijing" }] : []}
          onRetryConfiguration={() => setStatus("ready")}
          onContinue={() => {}}
          onRecords={() => {}}
        />
      </div>
    );
  }
  const view = await dom.mount(<Harness />);
  const panel = () => document.querySelector('[role="dialog"][data-open]');
  const button = (text: string) =>
    [...(panel()?.querySelectorAll("button") ?? [])].find((element) =>
      element.textContent?.includes(text),
    );
  try {
    await dom.click(view.container.querySelector('button[aria-haspopup="dialog"]'));
    await dom.click(button("本剧备案进度"));
    expect(panel()?.querySelector('[aria-label="正在加载备案状态"]')).toBeDefined();
    expect(button("全部")?.disabled).toBe(true);
    await dom.click(button("平铺"));
    await dom.click(view.container.querySelector(`#${failureEvent}`));
    expect(panel()?.textContent).toContain("备案状态加载失败。");
    await dom.click(button("重新加载"));
    expect(button("平铺")?.getAttribute("aria-pressed")).toBe("true");
    expect(panel()?.textContent).toContain(character.name);
  } finally {
    await view.unmount();
    await dom.flush();
    dom.restore();
  }
});

test("只有提示词时无法继续备案，当前形象保存后才可选", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const { useEffect, useState } = await import("react");
  const node = (id: string, data: Partial<CanvasNodeData> = {}): FlowNode => ({
    id,
    type: "canvas",
    position: { x: 0, y: 0 },
    data: { kind: "character", label: id, params: { prompt: "角色形象设定" }, ...data },
  });
  const submission = spyOn({ open(_assets: string[]) {} }, "open");
  const shapeSaved = "role-shape-saved";
  function Harness() {
    const [saved, setSaved] = useState(false);
    useEffect(() => {
      const onSaved = () => setSaved(true);
      dom.win.addEventListener(shapeSaved, onSaved);
      return () => dom.win.removeEventListener(shapeSaved, onSaved);
    }, []);
    const items = toAssetItems([
      node("只有提示词", saved ? { assetId: "101", src: "/files/101.png" } : {}),
      node("临时图片", { assetId: "102", src: "blob:local" }),
      node("仅有地址", { src: "/files/103.png" }),
      node("生成中", { assetId: "104", src: "/files/104.png", status: "running" }),
      node("音频素材", { assetId: "105", src: "/files/105.mp3", mediaType: "audio" }),
    ]);
    return (
      <RoleFilingEntry
        items={items}
        filter={{ kind: "all" }}
        selectedIds={new Set(items.map(({ id }) => id))}
        available
        onContinue={(assets) => submission(assets.map(({ id }) => id))}
        onRecords={() => {}}
      />
    );
  }
  const view = await dom.mount(<Harness />);
  const panel = () => document.querySelector('[role="dialog"][data-open]');
  const picks = () => [
    ...(panel()?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? []),
  ];
  const button = (label: string) =>
    [...(panel()?.querySelectorAll("button") ?? [])].find((button) =>
      button.textContent?.startsWith(label),
    );
  try {
    await dom.click(view.container.querySelector("button"));
    expect(picks().map(({ checked, disabled }) => [checked, disabled])).toEqual(
      Array.from({ length: 5 }, () => [false, true]),
    );
    expect(button("全选")?.disabled).toBe(true);
    expect(button("下一步")?.disabled).toBe(true);
    expect(submission).not.toHaveBeenCalled();
    await dom.act(async () => {
      dom.win.dispatchEvent(new dom.win.Event(shapeSaved));
    });
    expect(picks()[0]?.disabled).toBe(false);
    expect(button("下一步")?.disabled).toBe(true);
    await dom.click(button("全选"));
    expect(picks().map(({ checked }) => checked)).toEqual([true, false, false, false, false]);
    await dom.click(button("下一步"));
    expect(submission).toHaveBeenCalledWith(["101"]);
  } finally {
    await view.unmount();
    await dom.flush();
    dom.restore();
  }
});

test("角色备案保留有效选区，可全选当前集数的去重形象并取消选择", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const items = [
    item("母亲", "101"),
    item("母亲副本", "101"),
    item("林川", "102", []),
    item("未出图"),
    item("其他集", "103", [2]),
    { ...item("场景", "104"), type: "scene" as const },
  ];
  const view = await dom.mount(
    <RoleFilingEntry
      items={items}
      filter={{ kind: "episode", no: 1 }}
      selectedIds={new Set(["母亲副本", "其他集", "未出图"])}
      available
      onContinue={(assets) => expect(assets.map(({ id }) => id)).toEqual(["101", "102"])}
      onRecords={() => {}}
    />,
  );
  const dialog = () => document.querySelector('[role="dialog"][data-open]');
  const button = (label: string) =>
    [...(dialog()?.querySelectorAll("button") ?? [])].find((button) =>
      button.textContent?.startsWith(label),
    );
  try {
    await dom.click(view.container.querySelector("button"));
    const picks = [
      ...(dialog()?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? []),
    ];
    expect(picks.map((input) => [input.checked, input.disabled])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
    expect(dialog()?.textContent).not.toContain("其他集");
    expect(dialog()?.textContent).not.toContain("场景");
    expect(dialog()?.textContent).toContain("待生成形象");
    await dom.click(button("全选"));
    expect(picks.map(({ checked }) => checked)).toEqual([true, true, false]);
    await dom.click(button("取消全选"));
    expect(picks.map(({ checked }) => checked)).toEqual([false, false, false]);
    expect(button("下一步")?.disabled).toBe(true);
    await dom.click(button("全选"));
    await dom.click(picks[1]);
    expect(picks.map(({ checked }) => checked)).toEqual([true, false, false]);
    expect(button("全选")).toBeDefined();
    await dom.click(picks[1]);
    await dom.click(button("下一步"));
    expect(dialog()).toBeNull();
  } finally {
    await view.unmount();
    dom.restore();
  }
});

test("选图和进度在顶部切换，列表与平铺共用选区", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const submitted = spyOn({ continueWith(_assets: unknown) {} }, "continueWith");
  const view = await dom.mount(
    <RoleFilingEntry
      items={[item("母亲", "101"), item("林川", "102"), item("路人")]}
      filter={{ kind: "all" }}
      selectedIds={new Set(["母亲"])}
      available
      channels={[{ key: "a", site: "cn-beijing" }]}
      onContinue={submitted}
      onRecords={() => {}}
    />,
  );
  const dialog = () => document.querySelector('[role="dialog"][data-open]');
  const button = (text: string) =>
    [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (element) => element.textContent?.trim() === text,
    );
  const checkbox = (name: string) =>
    dialog()?.querySelector<HTMLInputElement>(`input[aria-label="选择 ${name}"]`);
  try {
    await dom.click(view.container.querySelector("button"));
    const tablist = dialog()?.querySelector('[role="tablist"]');
    expect(tablist?.textContent).toBe("选图备案本剧备案进度");
    expect(button("列表")?.getAttribute("aria-pressed")).toBe("true");
    expect(checkbox("母亲")?.checked).toBe(true);
    await dom.click(button("平铺"));
    expect(dialog()?.querySelector("ul")?.classList.contains("grid")).toBe(true);
    expect(checkbox("路人")?.disabled).toBe(true);
    expect(checkbox("母亲")?.checked).toBe(true);
    await dom.click(checkbox("林川"));
    await dom.click(button("列表"));
    expect(dialog()?.querySelector("ul")?.classList.contains("grid")).toBe(false);
    expect(checkbox("林川")?.checked).toBe(true);
    await dom.click(button("本剧备案进度"));
    expect(button("本剧备案进度")?.getAttribute("aria-selected")).toBe("true");
    expect(button("下一步（2）")).toBeUndefined();
    await dom.click(button("选图备案"));
    expect(dialog()?.textContent).toContain(`已选 2 / ${FILING_BATCH_LIMIT} 张`);
    expect(submitted).not.toHaveBeenCalled();
    await dom.click(button("下一步（2）"));
    expect(submitted).toHaveBeenCalledWith(
      [{ id: "101" }, { id: "102" }].map(expect.objectContaining),
    );
  } finally {
    await view.unmount();
    dom.restore();
  }
});

test("全选保留超过单批上限的选区，减少到上限后才可继续", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const items = Array.from({ length: FILING_BATCH_LIMIT + 1 }, (_, index) =>
    item(`角色 ${index + 1}`, String(101 + index)),
  );
  const view = await dom.mount(
    <RoleFilingEntry
      items={items}
      filter={{ kind: "all" }}
      selectedIds={new Set()}
      available
      onContinue={() => {}}
      onRecords={() => {}}
    />,
  );
  const dialog = () => document.querySelector('[role="dialog"][data-open]');
  const button = (label: string) =>
    [...(dialog()?.querySelectorAll("button") ?? [])].find((button) =>
      button.textContent?.startsWith(label),
    );
  try {
    await dom.click(view.container.querySelector("button"));
    await dom.click(button("全选"));
    const picks = dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect([...picks].filter(({ checked }) => checked)).toHaveLength(items.length);
    expect(dialog()?.textContent).toContain(`已选 ${items.length} / ${FILING_BATCH_LIMIT} 张`);
    expect(dialog()?.textContent).toContain(`单批最多 ${FILING_BATCH_LIMIT} 张，请减少选择`);
    expect(dialog()?.textContent).toContain("请减少选择（至少 1 张）");
    expect(button(`下一步（${items.length}）`)?.disabled).toBe(true);
    await dom.click(picks[0]);
    expect(dialog()?.textContent).toContain(
      `已选 ${FILING_BATCH_LIMIT} / ${FILING_BATCH_LIMIT} 张`,
    );
    expect(button(`下一步（${FILING_BATCH_LIMIT}）`)?.disabled).toBe(false);
  } finally {
    await view.unmount();
    dom.restore();
  }
});

test("提交后直接看批次，失败可重试，关闭后可从记录查找", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const { FilingBatchDialog } = await import("@/components/virtual-human/filing-batch-dialog");
  const { FilingRecords } = await import("@/components/virtual-human/filing-records");
  const { default: service } = await import("@/utils/requests/service");
  const { enrollTarget } = await import("@/utils/virtual-human/virtual-human");
  const { useState } = await import("react");
  const asset = enrollTarget(item("母亲", "101"))!;
  const row = { asset_id: "101", name: "母亲", state: "ready" };
  const batch = {
    id: "batch",
    paused: false,
    created_at: "2026-12-06T12:00:00Z",
    items: [{ ...row, state: "active", image_id: "image" }],
  };
  let current = {
    ...batch,
    items: [{ ...batch.items[0]!, state: "failed", can_retry: true }],
  };
  const post = spyOn(service, "post").mockImplementation(async (path) => {
    if (path.endsWith("/preview")) return [row] as never;
    if (path.endsWith("/retry"))
      current = { ...batch, items: [{ ...batch.items[0]!, can_retry: false }] };
    return current as never;
  });
  const get = spyOn(service, "get").mockImplementation(
    async (path) => (path.endsWith("/batch") ? current : { items: [current] }) as never,
  );
  function Harness() {
    const [assets, setAssets] = useState<(typeof asset)[] | null>(null);
    const [records, setRecords] = useState<{ seed?: typeof batch } | null>(null);
    return (
      <>
        <RoleFilingEntry
          items={[item("母亲", "101")]}
          filter={{ kind: "all" }}
          selectedIds={new Set()}
          available
          onContinue={setAssets}
          onRecords={() => setRecords({})}
        />
        <FilingBatchDialog
          assets={assets}
          humans={[]}
          openRecordsOnSubmit
          onClose={() => setAssets(null)}
          onDone={(seed) => {
            setAssets(null);
            setRecords({ seed: seed as typeof batch });
          }}
        />
        <FilingRecords
          open={!!records}
          seed={records?.seed}
          previewAssets={new Map([[asset.id, asset]])}
          onClose={() => setRecords(null)}
        />
      </>
    );
  }
  const view = await dom.mount(<Harness />);
  const panel = () => document.querySelector('[role="dialog"][data-open]');
  const button = (text: string) =>
    [...(panel()?.querySelectorAll("button") ?? [])].find((element) =>
      element.textContent?.trim().includes(text),
    );
  const entry = () => view.container.querySelector("button");
  try {
    await dom.click(entry());
    expect(button("下一步")?.disabled).toBe(true);
    await dom.click(panel()?.querySelector('input[type="checkbox"]'));
    await dom.click(button("下一步"));
    await dom.click(button("检查并预览"));
    await dom.click(button("提交 1 张"));
    expect(panel()?.textContent).toContain("备案记录");
    expect(panel()?.querySelector('img[alt="母亲"]')?.getAttribute("src")).toContain("101");
    await dom.click(button("重试 1 项"));
    expect(post).toHaveBeenCalledWith("/virtual-human-filings/batches/batch/actions/retry");
    expect(panel()?.textContent).toContain("1 项可用");
    await dom.click(panel()?.querySelector('[data-slot="sheet-close"]'));
    await dom.click(entry());
    await dom.click(button("备案记录"));
    expect(panel()?.textContent).toContain("已完成");
    expect(panel()?.textContent).toContain("1 项可用");
  } finally {
    await view.unmount();
    post.mockRestore();
    get.mockRestore();
    dom.restore();
  }
});

test("超过单批上限可缩减选区，渠道不可用时仍可查记录", async () => {
  const dom = await installDom();
  const { RoleFilingEntry } = await import("@/pages/drama/workspace/role-filing");
  const { useState } = await import("react");
  const items = Array.from({ length: 21 }, (_, index) =>
    item(`角色 ${index}`, String(index + 100)),
  );
  const records = spyOn({ open() {} }, "open");
  function Harness() {
    const [available, setAvailable] = useState(true);
    return (
      <RoleFilingEntry
        items={items}
        filter={{ kind: "all" }}
        selectedIds={new Set(items.map(({ id }) => id))}
        available={available}
        unavailableReason={available ? undefined : "备案配置加载失败。"}
        onRetryConfiguration={available ? undefined : () => setAvailable(true)}
        onContinue={() => setAvailable(false)}
        onRecords={records}
      />
    );
  }
  const view = await dom.mount(<Harness />);
  const panel = () => document.querySelector('[role="dialog"][data-open]');
  const button = (text: string) =>
    [...(panel()?.querySelectorAll("button") ?? [])].find((element) =>
      element.textContent?.includes(text),
    );
  try {
    await dom.click(view.container.querySelector("button"));
    expect(button("下一步")?.disabled).toBe(true);
    expect(panel()?.textContent).toContain("请减少选择");
    await dom.click(panel()?.querySelector("input"));
    expect(button("下一步")?.disabled).toBe(false);
    await dom.click(button("下一步"));
    await dom.click(view.container.querySelector("button"));
    expect(panel()?.textContent).toContain("备案配置加载失败");
    expect(button("重新加载")).toBeDefined();
    expect(button("下一步")?.disabled).toBe(true);
    await dom.click(button("备案记录"));
    expect(records).toHaveBeenCalledTimes(1);
  } finally {
    await view.unmount();
    dom.restore();
  }
});
