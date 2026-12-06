import { describe, expect, test } from "bun:test";

import type { RefView, SegmentPlan } from "@/utils/drama/segment-input";
import { adaptHints, h3Form } from "@/utils/drama/h3-prompt";

describe("h3Form：认出转写稿是哪种 H3 写法", () => {
  test("六段式是全参考，三字段是文生，Seedance 原稿都不是", () => {
    expect(h3Form("subject_definitions:\n<Subject 1> is ...\n\nsummary:\n...")).toBe("reference");
    expect(h3Form("integrated_multimodal_description: [Shot 1] ...")).toBe("text");
    expect(h3Form("【时间轴】0-5秒：中景。")).toBeNull();
    // 段名要在行首，正文里提到不算
    expect(h3Form("It mentions subject_definitions: inline")).toBeNull();
  });
});

describe("adaptHints：转写请求带上这次的生成方式和每个引用的素材情况", () => {
  const view = (patch: Partial<RefView>): RefView => ({
    id: "n1",
    label: "林川",
    type: "character",
    state: "image",
    imageCount: 1,
    truncated: false,
    voice: "none",
    ...patch,
  });
  const plan = (op: SegmentPlan["op"], refs: RefView[], imageCount = 1, audioCount = 0) =>
    ({ op, refs, imageCount, audioCount }) as SegmentPlan;

  test("全能参考按全参考写法，引用标出有没有图、有没有声音", () => {
    const hints = adaptHints(
      plan("omni", [
        view({ voice: "used" }),
        view({ id: "n2", label: "村口", type: "scene" }),
        view({ id: "n3", label: "旁白", type: "audio", state: "audio", imageCount: 0 }),
        view({ id: "n4", label: "玉佩", type: "prop", state: "text", imageCount: 0 }),
        view({ id: "n5", label: "已删", type: null, state: "dead", imageCount: 0 }),
      ]),
    );
    expect(hints).toEqual({
      mode: "reference",
      refs: [
        { node_id: "n1", type: "character", image: true, voice: true },
        { node_id: "n2", type: "scene", image: true, voice: false },
        { node_id: "n3", type: "audio", image: false, voice: true },
        { node_id: "n4", type: "prop", image: false, voice: false },
        { node_id: "n5", image: false, voice: false },
      ],
    });
  });

  test("文生视频按文生写法", () => {
    expect(adaptHints(plan("t2v", [])).mode).toBe("text");
  });

  test("全能参考但这次一个素材都带不上：按文生写法，不写没有素材可指的六段稿", () => {
    const none = [view({ state: "text", imageCount: 0 })];
    expect(adaptHints(plan("omni", none, 0, 0)).mode).toBe("text");
    // 只带上故事板或只带上声音，也算有素材
    expect(adaptHints(plan("omni", none, 1, 0)).mode).toBe("reference");
    expect(adaptHints(plan("omni", none, 0, 1)).mode).toBe("reference");
  });
});
