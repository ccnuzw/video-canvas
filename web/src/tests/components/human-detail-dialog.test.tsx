import { expect, mock, spyOn, test } from "bun:test";

import type { VirtualHumanDto, VirtualHumanImageDto } from "@/api/virtual-human/type";
import { installDom } from "@/tests/helpers/dom";

const asset = (id: number) =>
  ({ id: String(id), kind: "image", url: `/files/${id}.png`, fileName: `${id}.png` }) as never;

const diagnostic = {
  message: "请检查火山引擎 IAM 密钥",
  code: "AccessDenied",
  request_id: "req-1",
};

const failedImage: VirtualHumanImageDto = {
  id: "img-failed",
  asset: asset(1),
  status: "failed",
  error: "",
  phase: "submission_failed",
  diagnostic,
  filings: [
    {
      channel: "ark",
      site: "cn-beijing",
      status: "failed",
      phase: "submission_failed",
      diagnostic,
    },
  ],
};
const activeImage: VirtualHumanImageDto = {
  id: "img-active",
  asset: asset(2),
  status: "active",
  error: "",
  filings: [{ channel: "ark", site: "cn-beijing", status: "active" }],
};
const busyImage: VirtualHumanImageDto = {
  id: "img-busy",
  asset: asset(3),
  status: "pending",
  error: "",
  phase: "processing",
  filings: [{ channel: "ark", site: "cn-beijing", status: "pending", phase: "processing" }],
};
const multiImage: VirtualHumanImageDto = {
  id: "img-multi",
  asset: asset(4),
  status: "active",
  error: "",
  filings: [
    { channel: "ark", site: "cn-beijing", status: "active" },
    {
      channel: "byteplus",
      site: "ap-southeast-1",
      status: "failed",
      phase: "submission_failed",
    },
  ],
};

const human = (images: VirtualHumanImageDto[]): VirtualHumanDto => ({
  id: "human-1",
  name: "备案演示",
  status: images.some((image) => image.status === "active") ? "active" : "failed",
  images,
  createdAt: "2026-12-12T00:00:00Z",
});

async function mountDetail(
  images: VirtualHumanImageDto[],
  channels = [{ key: "ark", site: "cn-beijing" }],
) {
  const dom = await installDom();
  const { HumanDetailDialog } = await import("@/components/virtual-human/human-detail-dialog");
  const { default: service } = await import("@/utils/requests/service");
  const get = spyOn(service, "get").mockResolvedValue({ items: [] } as never);
  const put = spyOn(service, "put").mockResolvedValue({
    id: "human-1",
    name: "备案演示",
    status: "active",
    images: [],
    created_at: "2026-12-12T00:00:00Z",
  } as never);
  const onChange = mock(() => {});
  const subject = human(images);
  const view = await dom.mount(
    <HumanDetailDialog
      human={subject}
      humans={[subject]}
      filingReady
      channels={channels}
      onClose={() => {}}
      onChange={onChange}
      onRemoved={() => {}}
    />,
  );
  await dom.flush();
  const doc = dom.win.document;
  const cards = () => [...doc.querySelectorAll<HTMLElement>('[data-slot="human-image-card"]')];
  const menuButton = (card: HTMLElement) =>
    card.querySelector<HTMLElement>('button[aria-label="更多操作"]');
  const menuItems = () =>
    [...doc.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => ({
      item,
      text: item.textContent?.trim() ?? "",
    }));
  const buttons = (root: ParentNode) =>
    [...root.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
  const stop = async () => {
    await view.unmount();
    get.mockRestore();
    put.mockRestore();
    dom.restore();
  };
  return { dom, doc, cards, menuButton, menuItems, buttons, put, stop };
}

test("标题行用图片数量代替重复的状态徽标", async () => {
  const { doc, stop } = await mountDetail([failedImage, activeImage]);
  try {
    const dialog = doc.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("2 / 5 张");
    expect(dialog?.querySelector('input[aria-label="真人名称"]')).not.toBeNull();
    // 名称旁不再有整体状态徽标
    const header = dialog?.querySelector('input[aria-label="真人名称"]')?.parentElement;
    expect(header?.querySelector('[data-slot="filing-status"]')).toBeNull();
  } finally {
    await stop();
  }
});

test("单渠道的卡片只在封面角标说一次状态，渠道行不重复状态", async () => {
  const { cards, stop } = await mountDetail([failedImage, activeImage]);
  try {
    const [failed, active] = cards();
    expect(failed?.querySelectorAll('[data-slot="filing-status"]')).toHaveLength(1);
    expect(failed?.textContent).toContain("方舟 · ark");
    expect(active?.querySelectorAll('[data-slot="filing-status"]')).toHaveLength(1);
  } finally {
    await stop();
  }
});

test("多渠道时每个渠道行带自己的状态，角标概括整体", async () => {
  const { cards, stop } = await mountDetail(
    [multiImage],
    [
      { key: "ark", site: "cn-beijing" },
      { key: "byteplus", site: "ap-southeast-1" },
    ],
  );
  try {
    const [card] = cards();
    expect(card?.querySelectorAll('[data-slot="filing-status"]')).toHaveLength(3);
    expect(card?.textContent).toContain("方舟 · ark");
    expect(card?.textContent).toContain("BytePlus · byteplus");
  } finally {
    await stop();
  }
});

test("失败卡片可见的只有主操作和更多，次要操作都收进菜单", async () => {
  const { dom, cards, menuButton, menuItems, buttons, stop } = await mountDetail([
    activeImage,
    failedImage,
  ]);
  try {
    const failed = cards()[1] as HTMLElement;
    expect(buttons(failed)).toEqual(["重新提交", ""]);
    expect(menuItems()).toHaveLength(0);
    await dom.click(menuButton(failed));
    expect(menuItems().map(({ text }) => text)).toEqual(["复制诊断", "换图", "设为封面", "移除"]);
  } finally {
    await stop();
  }
});

test("封面图的菜单没有设为封面；正常的图没有主操作按钮", async () => {
  const { dom, cards, menuButton, menuItems, buttons, stop } = await mountDetail([
    activeImage,
    multiImage,
  ]);
  try {
    const cover = cards()[0] as HTMLElement;
    expect(buttons(cover)).toEqual([""]);
    await dom.click(menuButton(cover));
    expect(menuItems().map(({ text }) => text)).toEqual(["移除"]);
  } finally {
    await stop();
  }
});

test("设为封面走菜单，并请求设封面接口", async () => {
  const { dom, cards, menuButton, menuItems, put, stop } = await mountDetail([
    activeImage,
    failedImage,
  ]);
  try {
    await dom.click(menuButton(cards()[1] as HTMLElement));
    await dom.click(menuItems().find(({ text }) => text === "设为封面")?.item);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[0]).toBe("/virtual-humans/human-1/cover");
  } finally {
    await stop();
  }
});

test("备案进行中的图片不能移除：菜单项置灰", async () => {
  const { dom, cards, menuButton, menuItems, stop } = await mountDetail([activeImage, busyImage]);
  try {
    await dom.click(menuButton(cards()[1] as HTMLElement));
    const remove = menuItems().find(({ text }) => text === "移除")?.item;
    expect(remove?.hasAttribute("data-disabled")).toBe(true);
  } finally {
    await stop();
  }
});

test("添加图片卡片和图片卡片同在网格里", async () => {
  const { doc, stop } = await mountDetail([activeImage]);
  try {
    const add = [...doc.querySelectorAll("button")].find((b) => b.textContent === "添加图片");
    expect(add).toBeDefined();
    expect(add?.closest("ul")?.querySelectorAll('[data-slot="human-image-card"]')).toHaveLength(1);
  } finally {
    await stop();
  }
});
