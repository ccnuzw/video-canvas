import { expect, mock, spyOn, test } from "bun:test";

import type { CanvasFilingRequest } from "@/components/canvas-editor/canvas-filing-dialog";
import type { TaskNodeModel } from "@/hooks/use-task-node";
import { installStaticMotionDom } from "@/tests/helpers/dom";

test("视频标题行统计待处理图片，清单可切换全部，处理中不能重复提交", async () => {
  const dom = await installStaticMotionDom();
  const { useState } = await import("react");
  const { ReactFlowProvider } = await import("@xyflow/react");
  const { RefStrip } = await import("@/components/canvas/ref-strip");
  const { VideoFiling } = await import("@/components/canvas-editor/video-filing");
  const { CanvasFilingProvider } = await import("@/components/canvas-editor/canvas-filing");
  const { default: service } = await import("@/utils/requests/service");
  const get = spyOn(service, "get").mockResolvedValue({
    filing_ready: true,
    filing_channels: [{ key: "ark", site: "ark" }],
    items: [],
  } as never);
  const images = ["101", "102", "103", "104"].map((id) => ({
    id,
    key: `source:${id}`,
    keys: [`source:${id}`],
    label: `素材 ${id}`,
  }));
  function Example() {
    const [done, setDone] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [failed, setFailed] = useState(false);
    return (
      <CanvasFilingProvider nodes={[]} locate={() => true}>
        <button onClick={() => setProcessing(true)}>模拟备案开始</button>
        <button onClick={() => setDone(true)}>模拟全部通过</button>
        <button onClick={() => setFailed(true)}>模拟检查失败</button>
        <RefStrip
          items={images.map((image) => ({ ...image, kind: "image", used: true }))}
          manual={[]}
          candidates={() => []}
          onLink={mock()}
          onUnlink={mock()}
          uploadKinds={[]}
          onUpload={mock()}
          onRemoveManual={mock()}
          errors={[]}
          humanPicker={{ channel: "ark", onConfirm: mock() }}
          headerActions={
            <VideoFiling
              vm={
                {
                  filingImages: images,
                  modelKey: "seedance",
                  refItems: [],
                  manualRefItems: [],
                } as unknown as TaskNodeModel
              }
              filing={{
                check: failed
                  ? undefined
                  : {
                      supported: true,
                      channel: "ark",
                      site: "ark",
                      images: images.map((image, index) => ({
                        asset_id: image.id,
                        state:
                          index % 2 === 0 || done
                            ? "active"
                            : index === 3 && processing
                              ? "pending"
                              : "missing",
                      })),
                    },
                reason: undefined,
                checkFailed: failed,
                reload: () => setFailed(false),
              }}
              disabled={false}
            />
          }
        />
      </CanvasFilingProvider>
    );
  }
  const view = await dom.mount(
    <ReactFlowProvider>
      <Example />
    </ReactFlowProvider>,
  );
  try {
    const trigger = view.container.querySelector('[aria-label="查看待备案图片 2 张"]');
    const header = trigger?.parentElement;
    expect(header?.textContent).not.toContain("参考素材");
    await dom.click(trigger);
    const dialog = () => document.querySelector('[role="dialog"]');
    const choose = (id: string) =>
      dialog()?.querySelector<HTMLInputElement>(`[aria-label="选择素材 ${id}"]`);
    const button = (text: string) =>
      Array.from(dialog()?.querySelectorAll("button") ?? []).find(
        (item) => item.textContent === text,
      );
    expect(choose("101")).toBeNull();
    expect(choose("103")).toBeNull();
    expect(choose("102")?.checked).toBe(true);
    expect(choose("104")?.checked).toBe(true);
    const demoButton = (text: string) =>
      [...view.container.querySelectorAll("button")].find((item) => item.textContent === text);
    await dom.click(demoButton("模拟备案开始"));
    expect(choose("104")?.disabled).toBe(true);
    expect(dialog()?.textContent).toContain("查看记录");
    await dom.click(button("全部 4"));
    expect(choose("101")?.disabled).toBe(true);
    expect(choose("103")?.disabled).toBe(true);
    await dom.click(button("取消"));
    await dom.click(demoButton("模拟检查失败"));
    const retry = view.container.querySelector('[aria-label="重新检查参考图备案"]');
    expect(retry?.parentElement).toBe(header);
    await dom.click(retry);
    expect(view.container.querySelector('[aria-label="查看待备案图片 2 张"]')).not.toBeNull();
    await dom.click(view.container.querySelector('button[aria-label="引用画布里的素材"]'));
    expect(document.querySelector('[role="menu"]')?.textContent).toContain("从真人库选择");
    await dom.click(demoButton("模拟全部通过"));
    expect(view.container.querySelector('[aria-label^="查看待备案图片"]')).toBeNull();
  } finally {
    await view.unmount();
    get.mockRestore();
    dom.restore();
  }
});

test("视频备案只对实际入队图片启用严格引用，提交后不跳到抽屉", async () => {
  const dom = await installStaticMotionDom();
  const { startVideoFiling } = await import("@/components/canvas-editor/video-filing");
  const { CanvasFilingProvider, useCanvasFiling } =
    await import("@/components/canvas-editor/canvas-filing");
  const { default: service } = await import("@/utils/requests/service");
  const images = ["101", "102"].map((id) => ({ id, key: `asset:${id}`, keys: [`asset:${id}`] }));
  const batch = {
    id: "video-filing-batch",
    mode: "each",
    items: [
      { asset_id: "101", image_id: "one", name: "图片 101", state: "queued" },
      { asset_id: "102", image_id: "previous", name: "图片 102", state: "skipped" },
    ],
  };
  const get = spyOn(service, "get").mockImplementation(async (path) => {
    if (path.startsWith("/assets/")) {
      return {
        id: Number(path.split("/").at(-1)),
        kind: "image",
        url: `${path}.png`,
        fileName: "图片",
      } as never;
    }
    return {
      items: [],
      filing_ready: true,
      filing_channels: [{ key: "ark", site: "cn-beijing" }],
    } as never;
  });
  const post = spyOn(service, "post").mockImplementation(async (path) =>
    path.endsWith("/preview")
      ? (batch.items.map((item) => ({ ...item, state: "ready" })) as never)
      : (batch as never),
  );
  const setFilingRequired = mock();
  const reload = mock();
  const start = mock<(request: CanvasFilingRequest) => void>();
  function Start() {
    const canvas = useCanvasFiling();
    return (
      <button
        onClick={() => {
          if (!canvas) return;
          startVideoFiling(
            {
              ...canvas,
              start: (request) => {
                start(request);
                canvas.start(request);
              },
            },
            { modelKey: "seedance", setFilingRequired } as unknown as TaskNodeModel,
            {
              check: { supported: true, channel: "ark", site: "cn-beijing", images: [] },
              checkFailed: false,
              reason: undefined,
              reload,
            },
            images,
          );
        }}
      >
        开始参考图备案
      </button>
    );
  }
  const view = await dom.mount(
    <CanvasFilingProvider nodes={[]} locate={() => true}>
      <Start />
    </CanvasFilingProvider>,
  );
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === text);
  try {
    await dom.click(button("开始参考图备案"));
    expect(start.mock.calls[0]?.[0]).toMatchObject({
      ids: ["101", "102"],
      channel: "ark",
      modelKey: "seedance",
    });
    await dom.click(button("检查并预览"));
    expect(setFilingRequired).not.toHaveBeenCalled();
    await dom.click(button("提交 2 张"));
    expect(setFilingRequired.mock.calls).toEqual([[[images[0]], true]]);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(button("查看备案进度")).toBeDefined();
    expect(document.querySelector('[data-slot="sheet-content"][data-open]')).toBeNull();
  } finally {
    await view.unmount();
    post.mockRestore();
    get.mockRestore();
    dom.restore();
  }
});

test("标题行没有内容时收起为 0 高，有内容时渐显展开，不是突然撑开", async () => {
  const dom = await installStaticMotionDom();
  const { ReactFlowProvider } = await import("@xyflow/react");
  const { RefStrip } = await import("@/components/canvas/ref-strip");
  const mount = (actions: React.ReactNode) =>
    dom.mount(
      <ReactFlowProvider>
        <RefStrip
          items={[]}
          manual={[]}
          candidates={() => []}
          onLink={mock()}
          onUnlink={mock()}
          uploadKinds={[]}
          onUpload={mock()}
          onRemoveManual={mock()}
          errors={[]}
          headerActions={actions}
        />
      </ReactFlowProvider>,
    );
  // 组件保持挂载（里面有备案弹窗），但渲染不出任何东西：行里没有子节点，外层默认收起为 0 高
  const Nothing = () => null;
  const empty = await mount(<Nothing />);
  const wrap = empty.container.querySelector('[data-slot="ref-strip-actions-wrap"]');
  const row = empty.container.querySelector('[data-slot="ref-strip-actions"]');
  expect(row?.childNodes.length).toBe(0);
  // 收起是默认态；出现内容时只靠 :has 切到展开，高度和透明度走过渡，并尊重减少动态效果
  const cls = wrap?.className ?? "";
  expect(cls).toContain("grid-rows-[0fr]");
  expect(cls).toContain("opacity-0");
  expect(cls).toContain("transition-[grid-template-rows,opacity,margin]");
  expect(cls).toContain("motion-reduce:transition-none");
  expect(cls).toMatch(/has-\[\[data-slot=ref-strip-actions\]>\*\]:grid-rows-\[1fr\]/);
  expect(cls).toMatch(/has-\[\[data-slot=ref-strip-actions\]>\*\]:opacity-100/);
  await empty.unmount();
  const filled = await mount(<button aria-label="待备案">2</button>);
  expect(
    filled.container.querySelector('[data-slot="ref-strip-actions"] [aria-label="待备案"]'),
  ).not.toBeNull();
  await filled.unmount();
});
