import { describe, expect, test } from "bun:test";

import type { CanvasNodeData } from "@/types";
import type { EditorClip } from "@/components/timeline-editor/types";
import { cutMediaForCanvas } from "@/utils/canvas/cut-timeline";

const clip: EditorClip = {
  id: "clip-1",
  type: "video",
  ref: null,
  startMs: 0,
  inMs: 0,
  outMs: 5000,
  muted: false,
  volume: 100,
  fadeInMs: 0,
  fadeOutMs: 0,
  overlay: null,
  text: null,
  host: { followNodeId: "video-1", src: "/old.mp4", assetId: "old", durationMs: 8000 },
};

describe("cutMediaForCanvas", () => {
  test("follows the connected node's selected imported version", () => {
    const source = {
      kind: "video",
      label: "原镜头",
      outputSelection: undefined,
      activeOutputId: "take-2",
      importedOutputs: [
        { id: "take-1", src: "/one.mp4", assetId: "1", mediaType: "video", createdAt: 1 },
        { id: "take-2", src: "/two.mp4", assetId: "2", mediaType: "video", createdAt: 2 },
      ],
    } as CanvasNodeData;

    expect(cutMediaForCanvas(clip, source)).toMatchObject({
      state: "ready",
      url: "/two.mp4",
      durationMs: 8000,
    });
  });

  test("shows a placeholder when the followed node has no adopted version", () => {
    const source = { kind: "video", label: "原镜头", outputSelection: "none" } as CanvasNodeData;
    expect(cutMediaForCanvas(clip, source)).toMatchObject({
      state: "placeholder",
      url: null,
      label: "原镜头",
    });
  });

  test("keeps fixed clips independent from later node changes", () => {
    const fixed = { ...clip, host: { src: "/fixed.mp4", label: "固定版本" } };
    expect(
      cutMediaForCanvas(fixed, { kind: "video", label: "镜头" } as CanvasNodeData),
    ).toMatchObject({
      state: "ready",
      url: "/fixed.mp4",
    });
  });
});
