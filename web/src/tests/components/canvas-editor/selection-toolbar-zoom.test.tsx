import { expect, spyOn, test } from "bun:test";
import { Profiler, useLayoutEffect } from "react";
import { ReactFlowProvider, useStoreApi } from "@xyflow/react";

import { installDom } from "@/tests/helpers/dom";
import { CanvasIdContext } from "@/utils/canvas/canvas-id";
import service from "@/utils/requests/service";

test("没有多选时缩放画布不重渲染选区工具条", async () => {
  const dom = await installDom();
  const { SelectionToolbar } = await import("@/components/canvas-editor/selection-toolbar");
  const get = spyOn(service, "get").mockImplementation(async () => null as never);
  let store: ReturnType<typeof useStoreApi> | undefined;
  function CaptureStore() {
    const flowStore = useStoreApi();
    useLayoutEffect(() => {
      store = flowStore;
    }, [flowStore]);
    return null;
  }
  let commits = 0;
  const { unmount } = await dom.mount(
    <ReactFlowProvider>
      <CaptureStore />
      <CanvasIdContext.Provider value="canvas-a">
        <Profiler id="toolbar" onRender={() => commits++}>
          <SelectionToolbar onFanOut={() => {}} onGroup={() => {}} />
        </Profiler>
      </CanvasIdContext.Provider>
    </ReactFlowProvider>,
  );
  try {
    await dom.flush(50);
    const before = commits;
    for (const zoom of [0.9, 0.8, 0.7]) {
      await dom.act(() => {
        store!.setState({ transform: [0, 0, zoom] });
      });
    }
    expect(commits).toBe(before);
  } finally {
    await unmount();
    get.mockRestore();
    dom.restore();
  }
});
