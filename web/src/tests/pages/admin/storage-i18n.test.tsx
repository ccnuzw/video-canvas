import { afterAll, beforeAll, expect, test } from "bun:test";
import i18n from "i18next";

import type { LocalDefaultNotice as LocalDefaultNoticeComponent } from "@/pages/admin/storage/default-card";
import { installDom, type DomEnv } from "@/tests/helpers/dom";

let dom: DomEnv;
let LocalDefaultNotice: typeof LocalDefaultNoticeComponent;

beforeAll(async () => {
  dom = await installDom();
  LocalDefaultNotice = (await import("@/pages/admin/storage/default-card")).LocalDefaultNotice;
});

afterAll(() => dom?.restore());

test("存储提示随界面语言切换", async () => {
  const page = await dom.mount(<LocalDefaultNotice />);
  try {
    expect(page.container.textContent).toContain("当前默认是本地磁盘。");
    await dom.act(async () => {
      await i18n.changeLanguage("en-US");
    });
    expect(page.container.textContent).toContain("Local disk is the current default.");
  } finally {
    await page.unmount();
    await i18n.changeLanguage("zh-CN");
  }
});
