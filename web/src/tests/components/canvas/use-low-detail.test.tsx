import { expect, test } from "bun:test";
import { ReactFlowProvider, useStoreApi } from "@xyflow/react";
import { useLayoutEffect } from "react";

import { useLowDetail } from "@/components/canvas/hooks/use-low-detail";
import { installDom } from "@/tests/helpers/dom";

test("缩放过程中不切清晰度档，停下后才切：跨阈值时几十张图一起重渲染会卡住那一帧", async () => {
  const dom = await installDom();
  let store: ReturnType<typeof useStoreApi> | undefined;
  function Probe({ name }: { name: string }) {
    const flowStore = useStoreApi();
    useLayoutEffect(() => {
      store = flowStore;
    }, [flowStore]);
    return <output data-name={name}>{useLowDetail() ? "low" : "high"}</output>;
  }
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider>
      <Probe name="a" />
      <Probe name="b" />
    </ReactFlowProvider>,
  );
  const values = () => [...container.querySelectorAll("output")].map((item) => item.textContent);
  try {
    expect(values()).toEqual(["high", "high"]);
    await dom.act(() => {
      store!.setState({ transform: [0, 0, 0.5] });
    });
    await dom.act(() => {
      store!.setState({ transform: [0, 0, 0.4] });
    });
    expect(values()).toEqual(["high", "high"]);
    await dom.flush(400);
    expect(values()).toEqual(["low", "low"]);
    // 中途回到滞回带上方又落回来，停下时仍在低清档：不翻转
    await dom.act(() => {
      store!.setState({ transform: [0, 0, 0.7] });
    });
    await dom.act(() => {
      store!.setState({ transform: [0, 0, 0.5] });
    });
    await dom.flush(400);
    expect(values()).toEqual(["low", "low"]);
    await dom.act(() => {
      store!.setState({ transform: [0, 0, 1] });
    });
    expect(values()).toEqual(["low", "low"]);
    await dom.flush(400);
    expect(values()).toEqual(["high", "high"]);
  } finally {
    await unmount();
    dom.restore();
  }
});
