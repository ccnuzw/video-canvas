/**
 * 以中文翻译文件为准声明 key 的类型：t("auth:login.submit") 写错 key 时 tsc 直接报错。
 * 新增命名空间时在这里加一行。
 */
import "i18next";

import type agent from "@/locales/zh-CN/agent.json";
import type auth from "@/locales/zh-CN/auth.json";
import type canvas from "@/locales/zh-CN/canvas.json";
import type collab from "@/locales/zh-CN/collab.json";
import type common from "@/locales/zh-CN/common.json";
import type director from "@/locales/zh-CN/director.json";
import type editor from "@/locales/zh-CN/editor.json";
import type generation from "@/locales/zh-CN/generation.json";
import type home from "@/locales/zh-CN/home.json";
import type presets from "@/locales/zh-CN/presets.json";
import type storyboard from "@/locales/zh-CN/storyboard.json";
import type timeline from "@/locales/zh-CN/timeline.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: {
      common: typeof common;
      auth: typeof auth;
      home: typeof home;
      canvas: typeof canvas;
      editor: typeof editor;
      agent: typeof agent;
      collab: typeof collab;
      director: typeof director;
      timeline: typeof timeline;
      storyboard: typeof storyboard;
      presets: typeof presets;
      generation: typeof generation;
    };
  }
}
