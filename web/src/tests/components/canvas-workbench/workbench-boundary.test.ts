import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

const source = new URL("../../../", import.meta.url);
const workbench = new URL("components/canvas-workbench/", source);

test("工作台不依赖画布页面、会话持久化或任务请求", () => {
  for (const name of readdirSync(workbench)) {
    const content = readFileSync(new URL(name, workbench), "utf8");
    expect(content).not.toMatch(
      /from ["']@\/(?:pages\/|api\/|hooks\/use-canvas-(?:persistence|collaboration))/,
    );
  }
});

test.each(["canvas-chrome.tsx", "collaboration.tsx", "shared-reader.tsx"])(
  "%s 的主入口使用共同工作台布局",
  (name) => {
    const page = readFileSync(new URL(`pages/canvas/${name}`, source), "utf8");
    expect(page).toMatch(/<CanvasWorkbench[\s>]/);
    expect(page).not.toMatch(/<WorkspaceChrome[\s>]/);
  },
);
