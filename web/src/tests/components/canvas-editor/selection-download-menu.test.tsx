import { expect, mock, test } from "bun:test";

import { installDom } from "@/tests/helpers/dom";

async function mountMenu(props: { zipCount: number; eachCount: number; withZip?: boolean }) {
  const dom = await installDom();
  const { SelectionDownloadMenu } = await import("@/components/canvas-editor/selection-download");
  const onZip = mock(() => {});
  const onEach = mock(() => {});
  const mounted = await dom.mount(
    <SelectionDownloadMenu
      zipCount={props.zipCount}
      eachCount={props.eachCount}
      onZip={props.withZip === false ? undefined : onZip}
      onEach={onEach}
    />,
  );
  const trigger = () => mounted.container.querySelector<HTMLElement>('button[aria-label="下载"]');
  const items = () =>
    [...dom.win.document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => ({
      item,
      text: item.textContent?.replace(/\s+/g, "") ?? "",
    }));
  const stop = async () => {
    await mounted.unmount();
    dom.restore();
  };
  return { dom, trigger, items, onZip, onEach, stop };
}

test("两种下载合并成一个只有图标的入口，点开后选择打包或逐个", async () => {
  const { dom, trigger, items, onZip, onEach, stop } = await mountMenu({
    zipCount: 4,
    eachCount: 3,
  });
  try {
    expect(trigger()?.querySelector("svg")).not.toBeNull();
    expect(trigger()?.textContent?.trim()).toBe("");
    expect(items()).toHaveLength(0);
    await dom.click(trigger());
    expect(items().map(({ text }) => text)).toEqual(["打包为ZIP4个文件", "逐个下载3个文件"]);
    await dom.click(items()[0]?.item);
    expect(onZip).toHaveBeenCalledTimes(1);
    expect(onEach).not.toHaveBeenCalled();
  } finally {
    await stop();
  }
});

test("选逐个下载只触发逐个下载", async () => {
  const { dom, trigger, items, onZip, onEach, stop } = await mountMenu({
    zipCount: 4,
    eachCount: 3,
  });
  try {
    await dom.click(trigger());
    await dom.click(items()[1]?.item);
    expect(onEach).toHaveBeenCalledTimes(1);
    expect(onZip).not.toHaveBeenCalled();
  } finally {
    await stop();
  }
});

test("某种方式没有可下载的文件时对应选项禁用，没有打包能力时不显示打包", async () => {
  const empty = await mountMenu({ zipCount: 0, eachCount: 2 });
  try {
    await empty.dom.click(empty.trigger());
    const [zip, each] = empty.items();
    expect(zip?.item.hasAttribute("data-disabled")).toBe(true);
    expect(each?.item.hasAttribute("data-disabled")).toBe(false);
  } finally {
    await empty.stop();
  }
  const noZip = await mountMenu({ zipCount: 1, eachCount: 2, withZip: false });
  try {
    await noZip.dom.click(noZip.trigger());
    expect(noZip.items().map(({ text }) => text)).toEqual(["逐个下载2个文件"]);
  } finally {
    await noZip.stop();
  }
});
