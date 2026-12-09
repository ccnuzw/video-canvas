import { describe, expect, test } from "bun:test";

import type { CanvasNodeData } from "@/types";
import { NODE_TOOLBAR } from "@/constants/node-toolbar";
import { canReplaceImage } from "@/utils/canvas/fill-upload";
import { canAddToLibrary } from "@/utils/canvas/library-entry";
import { activeSelectionMedia, selectionMediaManifest } from "@/utils/canvas/selection-media";

import { makeData } from "../tasks/fixtures";

function media(kind: CanvasNodeData["kind"], assetId: string, label: string) {
  return makeData({ kind, assetId, src: `/files/${assetId}`, label });
}

describe("画布选区素材", () => {
  test("普通角色卡共享图片工具，不需要集数信息", () => {
    const character = makeData({ ...media("character", "10", "角色"), status: "done" });
    expect(NODE_TOOLBAR.character).toEqual(NODE_TOOLBAR.image);
    expect(canReplaceImage(character)).toBe(true);
    expect(canAddToLibrary(character)).toBe(true);
    const audio = makeData({ ...character, mediaType: "audio" });
    expect(canReplaceImage(audio)).toBe(false);
    expect(canAddToLibrary(audio)).toBe(false);
  });
  test("图片、视频和角色主图使用同一份清单，按素材 ID 去重", () => {
    const manifest = selectionMediaManifest([
      media("character", "10", "雨夜角色"),
      media("image", "10", "同一张定妆照"),
      media("video", "20", "雨夜空镜"),
      media("audio", "30", "雨声"),
    ]);
    expect(manifest.files.map(({ assetId, kind }) => [assetId, kind])).toEqual([
      ["10", "image"],
      ["20", "video"],
    ]);
    expect(manifest.skipped.map(({ label, reason }) => [label, reason])).toEqual([
      ["同一张定妆照", "duplicate"],
      ["雨声", "unsupported"],
    ]);
  });

  test("已采用历史版本优先，生成中新版本不妨碍下载已有版本", () => {
    const data = makeData({
      kind: "image",
      status: "running",
      src: "/files/previous",
      assetId: "20",
      activeOutputId: "adopted",
      outputs: [
        { id: "adopted", src: "/files/adopted", assetId: "10", mediaType: "image", createdAt: 1 },
        { id: "newer", src: "/files/newer", assetId: "20", mediaType: "image", createdAt: 2 },
      ],
    });
    expect(activeSelectionMedia(data)).toMatchObject({ assetId: "10", src: "/files/adopted" });
  });

  test("未采用、临时上传和空节点不能下载", () => {
    const manifest = selectionMediaManifest([
      makeData({ ...media("image", "10", "未采用"), outputSelection: "none" }),
      makeData({ ...media("character", "11", "本地预览"), src: "blob:pending" }),
      makeData({ kind: "video", label: "生成中", status: "running" }),
    ]);
    expect(manifest.files).toEqual([]);
    expect(manifest.skipped.map(({ reason }) => reason)).toEqual([
      "unadopted",
      "missing",
      "running",
    ]);
  });
});
