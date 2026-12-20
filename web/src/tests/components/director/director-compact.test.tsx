import { expect, test } from "bun:test";
import { installStaticMotionDom } from "@/tests/helpers/dom";
import { DirectorDrawer } from "@/components/director/director-drawer";
import { useDirectorStore } from "@/store/director";
import { createDefaultScene } from "@/utils/director/scene";
import { DirectorSidebar } from "@/components/director/director-sidebar";
import { DirectorTimeline } from "@/components/director/director-timeline";
import { DirectorAssets } from "@/components/director/director-assets";

test("资产抽屉的折叠只关闭当前抽屉，不改变桌面偏好", async () => {
  const dom = await installStaticMotionDom();
  const store = useDirectorStore.getState();
  const scene = createDefaultScene();
  store.open("target", scene);
  store.setAssetTab("camera");
  const initial = useDirectorStore.getState();
  try {
    const view = await dom.mount(
      <DirectorDrawer title="打开资产" side="left" icon={<span />}>
        {(close) => <DirectorAssets onCameraFromView={() => {}} onCollapse={close} />}
      </DirectorDrawer>,
    );
    try {
      await dom.click(view.container.querySelector("button"));
      await dom.flush();
      expect(document.querySelector('[data-slot="sheet-content"]')).toBeTruthy();
      expect(document.querySelector('[data-slot="sheet-close"]')).toBeNull();
      expect(
        document.querySelector('[data-slot="sheet-title"]')?.classList.contains("sr-only"),
      ).toBe(true);
      await dom.click(document.querySelector('button[aria-label="折叠资产面板"]'));
      await dom.flush();
      expect(view.container.querySelector("button")?.getAttribute("aria-expanded")).toBe("false");
      expect(useDirectorStore.getState().assetsOpen).toBe(initial.assetsOpen);
      expect(useDirectorStore.getState().panels).toBe(initial.panels);
      expect(useDirectorStore.getState().scene).toBe(initial.scene);
    } finally {
      await view.unmount();
    }
  } finally {
    store.close();
    useDirectorStore.setState(store, true);
    dom.restore();
  }
});
test("属性和时间轴抽屉复用选中对象与播放位置", async () => {
  const dom = await installStaticMotionDom();
  const store = useDirectorStore.getState();
  const scene = createDefaultScene();
  store.open("target", scene);
  store.setAssetTab("camera");
  store.select(scene.characters[0]!.id);
  store.setTime(1);
  try {
    for (const side of ["right", "bottom"] as const) {
      const view = await dom.mount(
        <DirectorDrawer side={side} title="测试面板" icon={<span />}>
          {() => (side === "right" ? <DirectorSidebar /> : <DirectorTimeline />)}
        </DirectorDrawer>,
      );
      try {
        await dom.click(view.container.querySelector("button"));
        await dom.flush();
        const sheet = document.querySelector('[data-slot="sheet-content"]');
        expect(sheet?.querySelector(side === "right" ? "aside" : "section")).toBeTruthy();
        expect(sheet?.hasAttribute("data-director-menu")).toBe(true);
        expect(useDirectorStore.getState().t).toBe(1);
        expect(useDirectorStore.getState().selectedId).toBe(scene.characters[0]!.id);
      } finally {
        await view.unmount();
      }
    }
  } finally {
    store.close();
    useDirectorStore.setState(store, true);
    dom.restore();
  }
});
