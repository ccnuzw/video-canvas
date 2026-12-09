import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import type { MemoryRouter as MemoryRouterType } from "react-router";

import type { CanvasImportDialog as CanvasImportDialogType } from "@/pages/drama/workspace/canvas-import-dialog";
import type { DramaWorkspaceContext as DramaWorkspaceContextType } from "@/pages/drama/workspace/context";
import type { DramaWorkspace } from "@/pages/drama/workspace/use-workspace";
import { installDom, type DomEnv } from "@/tests/helpers/dom";
import service from "@/utils/requests/service";

let dom: DomEnv;
let CanvasImportDialog: typeof CanvasImportDialogType;
let DramaWorkspaceContext: typeof DramaWorkspaceContextType;
let MemoryRouter: typeof MemoryRouterType;

beforeAll(async () => {
  dom = await installDom();
  ({ CanvasImportDialog } = await import("@/pages/drama/workspace/canvas-import-dialog"));
  ({ DramaWorkspaceContext } = await import("@/pages/drama/workspace/context"));
  ({ MemoryRouter } = await import("react-router"));
});
afterAll(() => dom?.restore());

test("底部操作区固定在弹窗底部，只有内容区滚动", async () => {
  const history = spyOn(service, "get").mockResolvedValue([]);
  const workspace = {
    drama: { id: "drama-1", title: "试播短剧", episodes: [{ no: 1, title: "开场" }] },
    save: "saved",
  } as unknown as DramaWorkspace;
  const mounted = await dom.mount(
    <MemoryRouter>
      <DramaWorkspaceContext.Provider value={workspace}>
        <CanvasImportDialog />
      </DramaWorkspaceContext.Provider>
    </MemoryRouter>,
  );
  try {
    await dom.click(mounted.container.querySelector('button[aria-label="转到画布"]'));
    const content = dom.win.document.querySelector('[data-slot="dialog-content"]');
    const footer = content?.querySelector('[data-slot="dialog-footer"]');
    const scroller = content?.querySelector("#drama-import-title")?.closest(".overflow-y-auto");
    expect(content?.className).toContain("overflow-hidden");
    expect(content?.className).not.toContain("overflow-y-auto");
    expect(scroller).not.toBeNull();
    expect(scroller?.contains(footer ?? null)).toBe(false);
    expect(footer?.parentElement).toBe(content ?? null);
  } finally {
    await mounted.unmount();
    history.mockRestore();
  }
});

test("弹窗里不放标题下的副标题和预览前的说明块", async () => {
  const history = spyOn(service, "get").mockResolvedValue([]);
  const workspace = {
    drama: { id: "drama-1", title: "试播短剧", episodes: [{ no: 1, title: "开场" }] },
    save: "saved",
  } as unknown as DramaWorkspace;
  const mounted = await dom.mount(
    <MemoryRouter>
      <DramaWorkspaceContext.Provider value={workspace}>
        <CanvasImportDialog />
      </DramaWorkspaceContext.Provider>
    </MemoryRouter>,
  );
  try {
    await dom.click(mounted.container.querySelector('button[aria-label="转到画布"]'));
    const content = dom.win.document.querySelector('[data-slot="dialog-content"]');
    expect(content?.textContent).toContain("从短剧创建独立画布");
    expect(content?.textContent).not.toContain("默认承接全剧");
    expect(content?.textContent).not.toContain("会复制节点与连线");
    expect(content?.querySelector('[data-slot="dialog-description"]')).toBeNull();
    const episode = Array.from(content?.querySelectorAll("button") ?? []).find(
      (button) => button.textContent?.trim() === "第 1 集",
    );
    await dom.click(episode);
    expect(content?.textContent).not.toContain("选择剧集；再次取消全部选择");
  } finally {
    await mounted.unmount();
    history.mockRestore();
  }
});

test("从纯图标入口打开转换弹窗，默认名称随导入范围变化", async () => {
  const history = spyOn(service, "get").mockResolvedValue([]);
  const workspace = {
    drama: {
      id: "drama-1",
      title: "试播短剧",
      episodes: [
        { no: 1, title: "开场" },
        { no: 35, title: "尾声" },
      ],
    },
    save: "saved",
  } as unknown as DramaWorkspace;
  const mounted = await dom.mount(
    <MemoryRouter>
      <DramaWorkspaceContext.Provider value={workspace}>
        <CanvasImportDialog />
      </DramaWorkspaceContext.Provider>
    </MemoryRouter>,
  );
  try {
    const trigger = mounted.container.querySelector('button[aria-label="转到画布"]');
    expect(trigger?.querySelector("svg")).not.toBeNull();
    expect(trigger?.textContent).toBe("");
    await dom.click(trigger);
    expect(dom.win.document.querySelector('[role="dialog"]')?.textContent).toContain(
      "从短剧创建独立画布",
    );
    expect(history).toHaveBeenCalledWith("/dramas/drama-1/canvas-imports");
    const title = dom.win.document.querySelector<HTMLInputElement>("#drama-import-title");
    const scopeButton = (label: string) =>
      Array.from(dom.win.document.querySelectorAll('[role="dialog"] button')).find(
        (button) => button.textContent?.trim() === label,
      );
    expect(title?.value).toBe("试播短剧 · 全剧");
    await dom.click(scopeButton("第 35 集"));
    expect(title?.value).toBe("试播短剧 · 第 35 集");
    await dom.click(scopeButton("第 1 集"));
    expect(title?.value).toBe("试播短剧 · 选集");
    await dom.click(scopeButton("整部短剧 · 默认"));
    expect(title?.value).toBe("试播短剧 · 全剧");
    await dom.type(title, "交付剪辑版");
    await dom.click(scopeButton("第 35 集"));
    expect(title?.value).toBe("交付剪辑版");
  } finally {
    await mounted.unmount();
    history.mockRestore();
  }
});

const workspaceOf = () =>
  ({
    drama: { id: "drama-1", title: "试播短剧", episodes: [{ no: 1, title: "开场" }] },
    save: "saved",
  }) as unknown as DramaWorkspace;

test("创建中只显示进度，不加「可关闭窗口」这类操作说明小字", async () => {
  const queued = { id: "job-1", status: "queued", title: "试播短剧 · 全剧" };
  const get = spyOn(service, "get").mockImplementation(async (url: string) =>
    url.endsWith("/canvas-imports") ? [queued] : queued,
  );
  const mounted = await dom.mount(
    <MemoryRouter>
      <DramaWorkspaceContext.Provider value={workspaceOf()}>
        <CanvasImportDialog />
      </DramaWorkspaceContext.Provider>
    </MemoryRouter>,
  );
  try {
    await dom.click(mounted.container.querySelector('button[aria-label="转到画布"]'));
    const content = dom.win.document.querySelector('[data-slot="dialog-content"]');
    expect(content?.textContent).toContain("正在创建画布");
    expect(content?.textContent).not.toContain("可关闭窗口");
    expect(content?.textContent).not.toContain("最近导出");
  } finally {
    await mounted.unmount();
    get.mockRestore();
  }
});

test("关闭再打开，导入范围和画布名称从头开始，不带着上次的选择", async () => {
  const get = spyOn(service, "get").mockResolvedValue([]);
  const mounted = await dom.mount(
    <MemoryRouter>
      <DramaWorkspaceContext.Provider value={workspaceOf()}>
        <CanvasImportDialog />
      </DramaWorkspaceContext.Provider>
    </MemoryRouter>,
  );
  const trigger = () => mounted.container.querySelector('button[aria-label="转到画布"]');
  const title = () => dom.win.document.querySelector<HTMLInputElement>("#drama-import-title");
  const inDialog = (label: string) =>
    Array.from(dom.win.document.querySelectorAll('[role="dialog"] button')).find((button) =>
      button.textContent?.includes(label),
    );
  try {
    await dom.click(trigger());
    await dom.click(inDialog("第 1 集"));
    expect(title()?.value).toBe("试播短剧 · 第 1 集");

    await dom.click(inDialog("Close"));
    await dom.click(trigger());
    expect(title()?.value).toBe("试播短剧 · 全剧");
  } finally {
    await mounted.unmount();
    get.mockRestore();
  }
});
