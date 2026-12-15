/**
 * 以中文翻译文件为准声明 key 的类型：t("auth:login.submit") 写错 key 时 tsc 直接报错。
 * 新增命名空间时在这里加一行。
 */
import "i18next";

import type auth from "@/locales/zh-CN/auth.json";
import type common from "@/locales/zh-CN/common.json";
import type home from "@/locales/zh-CN/home.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: {
      common: typeof common;
      auth: typeof auth;
      home: typeof home;
    };
  }
}
