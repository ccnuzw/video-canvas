import { expect, spyOn, test } from "bun:test";
import { ReactFlowProvider } from "@xyflow/react";
import { useState } from "react";

import { installDom } from "@/tests/helpers/dom";
import { CanvasIdContext } from "@/utils/canvas/canvas-id";
import service from "@/utils/requests/service";

const entrySelector = 'button[aria-label^="下载任务"]';

test("切换画布时关闭旧下载弹窗，只恢复目标画布的任务", async () => {
  const dom = await installDom();
  const { SelectionToolbar } = await import("@/components/canvas-editor/selection-toolbar");
  const get = spyOn(service, "get").mockImplementation(async (url) => ({
    request_key: url.includes("canvas-a") ? "job-a" : "job-b",
    state: "ready",
    total: 1,
    processed: 1,
    included: [],
    failed: [],
    message: url.includes("canvas-a") ? "画布甲的任务" : "画布乙的任务",
  }));
  function Workbench() {
    const [canvasId, setCanvasId] = useState("canvas-a");
    return (
      <CanvasIdContext.Provider value={canvasId}>
        <button onClick={() => setCanvasId("canvas-b")}>切换画布</button>
        <SelectionToolbar onFanOut={() => {}} onGroup={() => {}} />
      </CanvasIdContext.Provider>
    );
  }
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider>
      <Workbench />
    </ReactFlowProvider>,
  );
  const button = (text: string) =>
    [...container.querySelectorAll("button")].find(
      (element) => element.textContent?.trim() === text,
    );
  const dialog = () => dom.win.document.querySelector('[role="dialog"]');
  try {
    await dom.click(container.querySelector(entrySelector));
    expect(dialog()?.textContent).toContain("画布甲的任务");
    await dom.click(button("切换画布"));
    expect(dialog()?.textContent).toBeUndefined();
    await dom.click(container.querySelector(entrySelector));
    expect(dialog()?.textContent).toContain("画布乙的任务");
    expect(
      get.mock.calls.map(([url]) => url).filter((url) => url.includes("/media-archives")),
    ).toEqual(["/canvas/canvas-a/media-archives", "/canvas/canvas-b/media-archives"]);
  } finally {
    await unmount();
    get.mockRestore();
    dom.restore();
  }
});

test("下载任务入口收进右上角的半透明胶囊，只有图标没有文字", async () => {
  const dom = await installDom();
  const { SelectionToolbar } = await import("@/components/canvas-editor/selection-toolbar");
  const { DownloadTaskSlot, DownloadTaskSlotProvider } =
    await import("@/components/canvas-workbench/download-task-slot");
  const get = spyOn(service, "get").mockResolvedValue({
    request_key: "job-a",
    state: "ready",
    total: 1,
    processed: 1,
    included: [],
    failed: [],
  });
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider>
      <DownloadTaskSlotProvider>
        <CanvasIdContext.Provider value="canvas-a">
          <div data-testid="zone">
            <DownloadTaskSlot />
          </div>
          <div data-testid="canvas">
            <SelectionToolbar onFanOut={() => {}} onGroup={() => {}} />
          </div>
        </CanvasIdContext.Provider>
      </DownloadTaskSlotProvider>
    </ReactFlowProvider>,
  );
  try {
    const entry = container.querySelector(`[data-testid="zone"] ${entrySelector}`);
    expect(entry).not.toBeNull();
    expect(container.querySelector(`[data-testid="canvas"] ${entrySelector}`)).toBeNull();
    expect(entry?.closest('[data-slot="chrome-pill"]')).not.toBeNull();
    expect(entry?.querySelector("svg")).not.toBeNull();
    expect(entry?.textContent?.trim()).toBe("");
  } finally {
    await unmount();
    get.mockRestore();
    dom.restore();
  }
});

test("打包进度用主题色的自绘进度条，不用浏览器自带的 progress", async () => {
  const dom = await installDom();
  const { SelectionToolbar } = await import("@/components/canvas-editor/selection-toolbar");
  const get = spyOn(service, "get").mockResolvedValue({
    request_key: "job-a",
    state: "running",
    total: 4,
    processed: 1,
    included: [],
    failed: [],
  });
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider>
      <CanvasIdContext.Provider value="canvas-a">
        <SelectionToolbar onFanOut={() => {}} onGroup={() => {}} />
      </CanvasIdContext.Provider>
    </ReactFlowProvider>,
  );
  try {
    await dom.click(container.querySelector(entrySelector));
    const dialog = dom.win.document.querySelector('[role="dialog"]');
    expect(dialog?.querySelector("progress")).toBeNull();
    const bar = dialog?.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute("aria-valuenow")).toBe("1");
    expect(bar?.getAttribute("aria-valuemax")).toBe("4");
    const fill = bar?.firstElementChild as HTMLElement | null | undefined;
    expect(fill?.className).toContain("bg-primary");
    expect(fill?.style.transform).toBe("scaleX(0.25)");
    // 进度中没有按钮可放，不留一条空的底栏
    expect(dialog?.querySelector('[data-slot="dialog-footer"]')).toBeNull();
  } finally {
    await unmount();
    get.mockRestore();
    dom.restore();
  }
});

const media = (id: string) => ({
  assetId: id,
  kind: "image" as const,
  label: `图${id}`,
  src: `https://cdn.test/${id}.png`,
});

async function mountDownload(files: ReturnType<typeof media>[], accepted: Record<string, unknown>) {
  const dom = await installDom();
  const { useSelectionDownload } = await import("@/components/canvas-editor/selection-download");
  const urls: string[] = [];
  const get = spyOn(service, "get").mockImplementation(async (url) => {
    urls.push(url);
    return url.endsWith("/file") ? new Blob(["zip"], { type: "application/zip" }) : null;
  });
  const post = spyOn(service, "post").mockResolvedValue({
    request_key: "job-a",
    total: files.length,
    processed: 0,
    included: [],
    failed: [],
    ...accepted,
  });
  Object.assign(URL, { createObjectURL: () => "blob:zip", revokeObjectURL: () => {} });
  function Harness() {
    const zip = useSelectionDownload("canvas-a", () => ({ files, skipped: [] }));
    return (
      <ReactFlowProvider>
        <button onClick={zip.begin}>开始</button>
        {zip.entry}
        {zip.dialog}
      </ReactFlowProvider>
    );
  }
  const mounted = await dom.mount(<Harness />);
  const start = () => dom.click(mounted.container.querySelector("button"));
  const stop = async () => {
    await mounted.unmount();
    get.mockRestore();
    post.mockRestore();
    dom.restore();
  };
  return { dom, post, urls, start, stop };
}

test("下载一步完成：点一次就提交打包，不弹确认窗，打好后自动保存 ZIP", async () => {
  const { dom, post, urls, start, stop } = await mountDownload([media("a"), media("b")], {
    state: "ready",
    processed: 2,
    included: [
      { asset_id: "a", label: "图a" },
      { asset_id: "b", label: "图b" },
    ],
  });
  try {
    await start();
    await dom.flush();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[1]).toMatchObject({
      items: [
        { asset_id: "a", label: "图a" },
        { asset_id: "b", label: "图b" },
      ],
    });
    expect(dom.win.document.querySelector('[role="dialog"]')).toBeNull();
    expect(urls).toContain("/canvas/canvas-a/media-archives/job-a/file");
  } finally {
    await stop();
  }
});

test("打包还在排队时点下载不会重复提交，也不会提前保存", async () => {
  const { dom, post, urls, start, stop } = await mountDownload([media("a")], { state: "queued" });
  try {
    await start();
    await dom.flush();
    await start();
    await dom.flush();
    expect(post).toHaveBeenCalledTimes(1);
    expect(urls.some((url) => url.endsWith("/file"))).toBe(false);
  } finally {
    await stop();
  }
});

test("没有可打包的文件或超过 100 个时不提交", async () => {
  const empty = await mountDownload([], { state: "ready" });
  try {
    await empty.start();
    await empty.dom.flush();
    expect(empty.post).not.toHaveBeenCalled();
  } finally {
    await empty.stop();
  }
  const many = await mountDownload(
    Array.from({ length: 101 }, (_, index) => media(String(index))),
    { state: "ready" },
  );
  try {
    await many.start();
    await many.dom.flush();
    expect(many.post).not.toHaveBeenCalled();
  } finally {
    await many.stop();
  }
});

test("打包中的入口带进度圈，打好后收起", async () => {
  const { dom, start, stop } = await mountDownload([media("a")], {
    state: "running",
    total: 4,
    processed: 1,
  });
  try {
    await start();
    await dom.flush();
    const entry = dom.win.document.querySelector(entrySelector);
    expect(entry?.getAttribute("aria-label")).toBe("下载任务 · 1/4");
    const ring = entry?.querySelector('[data-slot="download-ring"]');
    expect(ring).not.toBeNull();
    // ChromeButton 用 [&_svg]:size-4 把里面所有 svg 压成 16px，进度环要用 ! 盖回整圈，否则缩在角上
    expect(ring?.querySelector("svg")?.getAttribute("class")).toContain("size-full!");
  } finally {
    await stop();
  }
});

test("打包中的弹窗不加「关闭窗口不影响打包」这类操作说明小字", async () => {
  const dom = await installDom();
  const { SelectionToolbar } = await import("@/components/canvas-editor/selection-toolbar");
  const get = spyOn(service, "get").mockResolvedValue({
    request_key: "job-a",
    state: "running",
    total: 2,
    processed: 1,
    included: [],
    failed: [],
  });
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider>
      <CanvasIdContext.Provider value="canvas-a">
        <SelectionToolbar onFanOut={() => {}} onGroup={() => {}} />
      </CanvasIdContext.Provider>
    </ReactFlowProvider>,
  );
  try {
    await dom.click(container.querySelector(entrySelector));
    const dialog = dom.win.document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("正在打包");
    expect(dialog?.textContent).not.toContain("关闭窗口");
  } finally {
    await unmount();
    get.mockRestore();
    dom.restore();
  }
});
