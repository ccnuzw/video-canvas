/**
 * 测试预加载（bunfig.toml 的 [test].preload）：用静态导入的翻译把 i18next 同步初始化成中文，
 * 组件测试照旧按中文文案断言。要测英文时在用例里 i18n.changeLanguage("en-US")，结束后切回中文。
 */
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import enAuth from "@/locales/en-US/auth.json";
import enCommon from "@/locales/en-US/common.json";
import enHome from "@/locales/en-US/home.json";
import zhAuth from "@/locales/zh-CN/auth.json";
import zhCommon from "@/locales/zh-CN/common.json";
import zhHome from "@/locales/zh-CN/home.json";

void i18n.use(initReactI18next).init({
  lng: "zh-CN",
  fallbackLng: "zh-CN",
  supportedLngs: ["zh-CN", "en-US"],
  defaultNS: "common",
  resources: {
    "zh-CN": { common: zhCommon, auth: zhAuth, home: zhHome },
    "en-US": { common: enCommon, auth: enAuth, home: enHome },
  },
  initAsync: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});
