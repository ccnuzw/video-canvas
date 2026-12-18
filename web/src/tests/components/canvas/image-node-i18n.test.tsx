import { expect, mock, test } from "bun:test";
import i18n from "i18next";
import { renderToStaticMarkup } from "react-dom/server";

import { NodeFillActions } from "@/components/canvas-editor/node-fill-actions";
import { ParamRow } from "@/components/canvas/video-param-panel";
import { NODE_META } from "@/constants/canvas/node-library";
import { defaultCapabilities } from "@/utils/admin/model-template";
import { openParams, paramSummary } from "@/utils/tasks/capabilities";

test("图片生成入口和参数使用当前语言，切换时沿用原有模型配置", async () => {
  const caps = defaultCapabilities("image");
  const fields = openParams(caps);
  const render = () =>
    renderToStaticMarkup(
      <>
        {NODE_META.get("image")?.placeholder}
        <NodeFillActions id="image" actions={{ pickFile: mock(), pickAsset: mock() }} />
        {fields.map((field) => (
          <ParamRow key={field.name} field={field} params={{}} onChange={mock()} />
        ))}
      </>,
    );

  try {
    await i18n.changeLanguage("en-US");
    const english = render();
    for (const text of [
      "Describe the image",
      "Upload",
      "Asset library",
      "Aspect ratio",
      "Resolution",
      "Output count",
      "Auto",
      "1 image",
      "2 images",
    ]) {
      expect(english).toContain(text);
    }
    expect(english).not.toMatch(/[\p{Script=Han}]/u);
    expect(paramSummary(caps, { count: 2 })).toBe("1:1 · 1K · 2 images");

    await i18n.changeLanguage("zh-CN");
    const chinese = render();
    for (const text of [
      "描述你想生成的图片",
      "上传",
      "素材库",
      "比例",
      "清晰度",
      "生成数量",
      "自动",
      "1张",
    ]) {
      expect(chinese).toContain(text);
    }
    expect(paramSummary(caps, { aspect_ratio: "Auto" })).toBe("自动 · 1K · 1张");
  } finally {
    await i18n.changeLanguage("zh-CN");
  }
});
