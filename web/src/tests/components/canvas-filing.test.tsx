import { expect, mock, spyOn, test } from "bun:test";

import type { CanvasNode } from "@/types";
import { installDom, installStaticMotionDom } from "@/tests/helpers/dom";

test("未选中图片在标题旁显示当前版本的备案状态，缩小后保留图标", async () => {
  const dom = await installStaticMotionDom();
  const originalImage = Object.getOwnPropertyDescriptor(globalThis, "Image");
  Object.defineProperty(globalThis, "Image", { configurable: true, value: dom.win.Image });
  const { ReactFlowProvider, useStoreApi } = await import("@xyflow/react");
  const { useState } = await import("react");
  const { CanvasFilingProvider } = await import("@/components/canvas-editor/canvas-filing");
  const { ImageCanvasNode } = await import("@/components/canvas-editor/video-node");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const asset = { id: 101, kind: "image", url: "/files/101.png" };
  let finishLoading: (value: never) => void = () => {};
  const request = spyOn(service, "get").mockImplementation(async (url) => {
    if (url !== "/virtual-humans") return [] as never;
    return new Promise<never>((resolve) => {
      finishLoading = resolve;
    });
  });
  function Example() {
    const [assetId, setAssetId] = useState("101");
    const store = useStoreApi();
    return (
      <>
        <button onClick={() => setAssetId("102")}>切换图片版本</button>
        <button onClick={() => store.setState({ transform: [0, 0, 0.45] })}>缩小</button>
        <button onClick={() => store.setState({ transform: [0, 0, 0.6] })}>缩放至 60%</button>
        <button onClick={() => store.setState({ transform: [0, 0, 0.65] })}>缩放至 65%</button>
        <ImageCanvasNode
          id="picture"
          data={{ kind: "image", label: "林夏主图", assetId, src: `/files/${assetId}.png` }}
        />
        <ImageCanvasNode id="empty" data={{ kind: "image", label: "空图片" }} />
      </>
    );
  }
  const view = await dom.mount(
    <ReactFlowProvider>
      <TooltipProvider>
        <CanvasFilingProvider nodes={[]} locate={() => false}>
          <Example />
        </CanvasFilingProvider>
      </TooltipProvider>
    </ReactFlowProvider>,
  );
  const status = () => view.container.querySelector('[aria-label="林夏主图"] [role="status"]');
  const button = (text: string) =>
    [...view.container.querySelectorAll("button")].find((item) => item.textContent === text);
  try {
    expect(status()).toBeNull();
    await dom.act(() => {
      finishLoading({
        filing_ready: true,
        filing_channels: [{ key: "ark", site: "cn-beijing" }],
        items: [
          {
            id: "human-101",
            images: [
              {
                id: "image-101",
                asset,
                filings: [
                  { channel: "ark", site: "cn-beijing", status: "active" },
                  { channel: "byteplus", site: "intl", status: "failed" },
                ],
              },
            ],
          },
        ],
      } as never);
    });
    expect(status()?.previousElementSibling?.textContent).toBe("林夏主图");
    expect(status()?.textContent).toBe("已备案");
    expect(view.container.querySelector('[aria-label="空图片"] [role="status"]')).toBeNull();
    await dom.click(button("切换图片版本"));
    expect(status()?.textContent).toBe("未备案");
    await dom.click(button("缩小"));
    // 清晰度档等缩放停下才切
    await dom.flush(300);
    expect(status()?.querySelector("svg")).not.toBeNull();
    expect(status()?.querySelector(".sr-only")?.textContent).toBe("未备案");
    // 尺寸变量只写在徽标自己身上：写在画布根节点会被所有后代继承，
    // 每个缩放帧都要把整张画布几千个元素的样式重算一遍
    const carriers = () =>
      [...view.container.querySelectorAll<HTMLElement>("*")].filter((element) =>
        element.style.getPropertyValue("--filing-badge-compact-size"),
      );
    expect(carriers()).toEqual([status() as HTMLElement]);
    const compactSize = () => status()?.style.getPropertyValue("--filing-badge-compact-size");
    expect(compactSize()).toBe(`${16 / 0.45}px`);
    await dom.click(button("缩放至 60%"));
    await dom.flush(300);
    expect(status()?.querySelector(".sr-only")).not.toBeNull();
    expect(compactSize()).toBe(`${16 / 0.6}px`);
    expect(carriers()).toEqual([status() as HTMLElement]);
    await dom.click(button("缩放至 65%"));
    await dom.flush(300);
    expect(status()?.querySelector(".sr-only")).toBeNull();
  } finally {
    await view.unmount();
    request.mockRestore();
    if (originalImage) Object.defineProperty(globalThis, "Image", originalImage);
    else Reflect.deleteProperty(globalThis, "Image");
    dom.restore();
  }
});

test("选中图片的备案入口与标题使用相同的跨渠道状态", async () => {
  const dom = await installStaticMotionDom();
  const originalImage = Object.getOwnPropertyDescriptor(globalThis, "Image");
  Object.defineProperty(globalThis, "Image", { configurable: true, value: dom.win.Image });
  const { ReactFlow } = await import("@xyflow/react");
  const { CanvasFilingProvider } = await import("@/components/canvas-editor/canvas-filing");
  const { canvasNodeTypes } = await import("@/components/canvas-editor/renderers");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const nodes: CanvasNode[] = [
    {
      id: "picture",
      type: "canvas",
      position: { x: 0, y: 0 },
      selected: true,
      data: { kind: "image", label: "林夏主图", assetId: "101", src: "/files/101.png" },
    },
  ];
  const request = spyOn(service, "get").mockImplementation(async (path) => {
    if (path !== "/virtual-humans") return [] as never;
    return {
      filing_ready: true,
      filing_channels: [{ key: "ark", site: "cn-beijing" }],
      items: [
        {
          id: "human-101",
          images: [
            {
              id: "image-101",
              asset: { id: 101, kind: "image", url: "/files/101.png" },
              filings: [
                { channel: "ark", site: "cn-beijing", status: "active" },
                { channel: "byteplus", site: "intl", status: "failed" },
              ],
            },
          ],
        },
      ],
    } as never;
  });
  const view = await dom.mount(
    <TooltipProvider>
      <CanvasFilingProvider nodes={nodes} locate={() => false}>
        <ReactFlow defaultNodes={nodes} nodeTypes={canvasNodeTypes} width={800} height={600} />
      </CanvasFilingProvider>
    </TooltipProvider>,
  );
  try {
    expect(
      view.container.querySelector('[aria-label="林夏主图"] [role="status"]')?.textContent,
    ).toBe("已备案");
    const entry = view.container.querySelector('[aria-label^="查看人像备案"]');
    expect(entry?.getAttribute("aria-label")).toBe("查看人像备案，已备案");
  } finally {
    await view.unmount();
    await dom.flush();
    request.mockRestore();
    if (originalImage) Object.defineProperty(globalThis, "Image", originalImage);
    else Reflect.deleteProperty(globalThis, "Image");
    dom.restore();
  }
});

test("首次读取失败时显示状态未知，重试成功后显示已备案并保留最后一次结果", async () => {
  const dom = await installStaticMotionDom();
  const { ReactFlowProvider } = await import("@xyflow/react");
  const { CanvasFilingProvider, useCanvasFiling } =
    await import("@/components/canvas-editor/canvas-filing");
  const { ImageFilingBadge } = await import("@/components/canvas-editor/image-filing-badge");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const asset = { id: 101, kind: "image", url: "/files/101.png" };
  let fail = true;
  const get = spyOn(service, "get").mockImplementation(async (url) => {
    if (url !== "/virtual-humans") return [] as never;
    if (fail) throw new Error("offline");
    return {
      filing_ready: true,
      filing_channels: [{ key: "ark", site: "cn-beijing" }],
      items: [{ id: "human-101", images: [{ id: "image-101", asset, status: "active" }] }],
    } as never;
  });
  function Reload() {
    const filing = useCanvasFiling();
    return <button onClick={() => filing?.show()}>刷新备案</button>;
  }
  const view = await dom.mount(
    <ReactFlowProvider>
      <TooltipProvider>
        <ImageFilingBadge assetId="101" shortSide={324} />
        <CanvasFilingProvider nodes={[]} locate={() => false}>
          <ImageFilingBadge assetId="101" shortSide={324} />
          <Reload />
        </CanvasFilingProvider>
      </TooltipProvider>
    </ReactFlowProvider>,
  );
  const status = () => view.container.querySelector('[role="status"]');
  const reload = () => dom.click(view.container.querySelector("button"));
  try {
    expect(view.container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(status()?.textContent).toBe("状态未知");
    fail = false;
    await reload();
    expect(status()?.textContent).toBe("已备案");
    fail = true;
    await reload();
    expect(status()?.textContent).toBe("已备案");
  } finally {
    await view.unmount();
    get.mockRestore();
    dom.restore();
  }
});

test("画布抽屉可关后重开，且已备案列表跨节点去重并排除画布外素材", async () => {
  const dom = await installDom();
  const { CanvasFilingEntry, CanvasFilingProvider } =
    await import("@/components/canvas-editor/canvas-filing");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const nodes: CanvasNode[] = ["first", "copy", "pending"].map((id) => ({
    id,
    type: "canvas",
    position: { x: 0, y: 0 },
    data: { kind: "image", label: id, assetId: id === "pending" ? "102" : "101" },
  }));
  const response = (asset: number, name: string, status: "active" | "failed") => ({
    id: `human-${asset}`,
    name,
    status,
    images: [
      {
        id: `image-${asset}`,
        status,
        error: "",
        asset: { id: asset, kind: "image", url: `/files/${asset}.png` },
        filings: [
          {
            channel: "ark",
            site: "cn-beijing",
            status,
            ...(status === "failed" && { error: "审核未通过，请换图" }),
          },
        ],
      },
    ],
  });
  const request = spyOn(service, "get").mockResolvedValue({
    filing_ready: true,
    filing_channels: [{ key: "ark", site: "cn-beijing" }],
    items: [
      response(101, "画布角色", "active"),
      response(102, "失败角色", "failed"),
      response(103, "其他画布", "active"),
    ],
  } as never);
  const locate = mock(() => true);
  const view = await dom.mount(
    <TooltipProvider>
      <CanvasFilingProvider nodes={nodes} locate={locate}>
        <CanvasFilingEntry />
      </CanvasFilingProvider>
    </TooltipProvider>,
  );
  const entry = () => view.container.querySelector('[aria-label="人像备案"]');
  const sheet = () => document.querySelector('[data-slot="sheet-content"][data-open]');
  const button = (text: string) =>
    [...(sheet()?.querySelectorAll("button") ?? [])].find(
      (item) => item.textContent?.trim() === text,
    );
  try {
    expect(entry()?.querySelector("svg")).not.toBeNull();
    expect(entry()?.textContent).toBe("");
    await dom.click(entry());
    expect(sheet()?.textContent).toContain("审核未通过，请换图");
    expect(button("处理")).toBeDefined();
    await dom.click(sheet()?.querySelector('[data-slot="sheet-close"]'));
    expect(sheet()).toBeNull();
    await dom.click(entry());
    await dom.click(button("已备案 1"));
    expect(sheet()?.textContent).toContain("画布角色");
    expect(sheet()?.textContent).not.toContain("失败角色");
    expect(sheet()?.textContent).not.toContain("其他画布");
    const thumbnails = sheet()?.querySelectorAll('[aria-label="定位 画布角色 的图片"]');
    expect(thumbnails).toHaveLength(1);
    await dom.click(thumbnails?.[0]);
    expect(locate).toHaveBeenCalledWith("first");
  } finally {
    await view.unmount();
    request.mockRestore();
    dom.restore();
  }
});

test("确认提交自动打开批次，关闭后可回到该批次并同步最新结果", async () => {
  const dom = await installDom();
  const { CanvasFilingEntry, CanvasFilingProvider, useCanvasFiling } =
    await import("@/components/canvas-editor/canvas-filing");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const asset = { id: 101, kind: "image", url: "/files/101.png", fileName: "画布角色.png" };
  const batch = {
    id: "canvas-batch",
    mode: "each",
    created_at: "2026-12-06T12:00:00Z",
    paused: false,
    items: [{ asset_id: "101", image_id: "image-101", name: "画布角色", state: "queued" }],
  };
  let currentBatch = batch;
  const get = spyOn(service, "get").mockImplementation(async (path) => {
    if (path === "/assets/101") return asset as never;
    if (path === "/virtual-human-filings/batches/canvas-batch") return currentBatch as never;
    return {
      items: [],
      filing_ready: true,
      filing_channels: [{ key: "ark", site: "cn-beijing" }],
    } as never;
  });
  const post = spyOn(service, "post").mockImplementation(async (path) =>
    path.endsWith("/preview")
      ? ([{ asset_id: "101", name: "画布角色", state: "ready" }] as never)
      : (batch as never),
  );
  const onAccepted = mock(() => {});
  const outside = mock(() => {});
  function Start() {
    const filing = useCanvasFiling();
    return <button onClick={() => filing?.start({ ids: ["101"], onAccepted })}>发起备案</button>;
  }
  const view = await dom.mount(
    <TooltipProvider>
      <CanvasFilingProvider nodes={[]} locate={() => false}>
        <CanvasFilingEntry />
        <Start />
        <button onClick={outside}>画布外部操作</button>
      </CanvasFilingProvider>
    </TooltipProvider>,
  );
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === text);
  const sheet = () => document.querySelector('[data-slot="sheet-content"][data-open]');
  try {
    await dom.click(button("发起备案"));
    await dom.click(button("检查并预览"));
    await dom.click(button("提交 1 张"));
    expect(onAccepted).toHaveBeenCalledTimes(1);
    expect(sheet()?.textContent).toContain("画布角色");
    expect(Boolean(document.querySelector('[data-slot="sheet-overlay"]'))).toBe(false);
    // 和任务历史一样从画布左侧弹出
    expect(sheet()?.getAttribute("data-side")).toBe("left");
    await dom.click(button("画布外部操作"));
    expect(outside).toHaveBeenCalledTimes(1);
    expect(Boolean(sheet())).toBe(true);
    await dom.click(sheet()?.querySelector('[data-slot="sheet-close"]'));
    expect(sheet()).toBeNull();
    currentBatch = {
      ...batch,
      items: batch.items.map((item) => ({ ...item, state: "active" })),
    };
    await dom.click(view.container.querySelector('[aria-label="人像备案"]'));
    expect(sheet()?.textContent).toContain("画布角色");
    expect(sheet()?.textContent).toContain("1 项可用");
  } finally {
    await view.unmount();
    post.mockRestore();
    get.mockRestore();
    dom.restore();
  }
});

test("批次全部被跳过时，查看备案进度不触发提交成功的回调", async () => {
  const dom = await installDom();
  const { CanvasFilingProvider, useCanvasFiling } =
    await import("@/components/canvas-editor/canvas-filing");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const asset = { id: 101, kind: "image", url: "/files/101.png", fileName: "画布角色.png" };
  const skipped = {
    id: "skipped-batch",
    mode: "each",
    created_at: "2026-12-06T12:00:00Z",
    paused: false,
    items: [{ asset_id: "101", name: "画布角色", state: "skipped", reason: "already_enrolled" }],
  };
  const get = spyOn(service, "get").mockImplementation(async (path) =>
    path === "/assets/101"
      ? (asset as never)
      : ({
          items: [],
          filing_ready: true,
          filing_channels: [{ key: "ark", site: "cn-beijing" }],
        } as never),
  );
  const post = spyOn(service, "post").mockImplementation(async (path) =>
    path.endsWith("/preview")
      ? ([{ asset_id: "101", name: "画布角色", state: "ready" }] as never)
      : (skipped as never),
  );
  const onAccepted = mock(() => {});
  function Start() {
    const filing = useCanvasFiling();
    return <button onClick={() => filing?.start({ ids: ["101"], onAccepted })}>发起备案</button>;
  }
  const view = await dom.mount(
    <TooltipProvider>
      <CanvasFilingProvider nodes={[]} locate={() => false}>
        <Start />
      </CanvasFilingProvider>
    </TooltipProvider>,
  );
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === text);
  try {
    await dom.click(button("发起备案"));
    await dom.click(button("检查并预览"));
    await dom.click(button("提交 1 张"));
    await dom.click(button("查看备案进度"));
    expect(onAccepted).not.toHaveBeenCalled();
  } finally {
    await view.unmount();
    post.mockRestore();
    get.mockRestore();
    dom.restore();
  }
});

test("管理员没配置人像库时，画布不显示备案徽标和入口", async () => {
  const dom = await installStaticMotionDom();
  const originalImage = Object.getOwnPropertyDescriptor(globalThis, "Image");
  Object.defineProperty(globalThis, "Image", { configurable: true, value: dom.win.Image });
  const { ReactFlowProvider } = await import("@xyflow/react");
  const { CanvasFilingEntry, CanvasFilingProvider } =
    await import("@/components/canvas-editor/canvas-filing");
  const { ImageCanvasNode } = await import("@/components/canvas-editor/video-node");
  const { TooltipProvider } = await import("@/components/ui/tooltip");
  const { default: service } = await import("@/utils/requests/service");
  const request = spyOn(service, "get").mockImplementation(async (url) =>
    url === "/virtual-humans"
      ? ({ items: [], filing_ready: false, filing_channels: [] } as never)
      : ([] as never),
  );
  const view = await dom.mount(
    <ReactFlowProvider>
      <TooltipProvider>
        <CanvasFilingProvider nodes={[]} locate={() => false}>
          <CanvasFilingEntry />
          <ImageCanvasNode
            id="picture"
            data={{ kind: "image", label: "林夏主图", assetId: "101", src: "/files/101.png" }}
          />
        </CanvasFilingProvider>
      </TooltipProvider>
    </ReactFlowProvider>,
  );
  try {
    expect(request).toHaveBeenCalled();
    expect(view.container.querySelector('[aria-label="林夏主图"]')).not.toBeNull();
    expect(view.container.querySelector('[aria-label="林夏主图"] [role="status"]')).toBeNull();
    expect(view.container.querySelector('[aria-label="人像备案"]')).toBeNull();
  } finally {
    await view.unmount();
    request.mockRestore();
    if (originalImage) Object.defineProperty(globalThis, "Image", originalImage);
    else Reflect.deleteProperty(globalThis, "Image");
    dom.restore();
  }
});
