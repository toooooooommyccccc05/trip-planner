import type { NextConfig } from "next";

/**
 * 同一份程式碼有兩種建置方式：
 *  - 伺服器模式（預設）：npm run dev / npm run build，含 /api/*，金鑰放 .env.local。
 *  - 靜態模式（STATIC_EXPORT=1）：給 GitHub Pages 用，沒有後端。
 *    API 檔名是 route.api.ts，靜態模式不認得這個副檔名，所以會自動略過。
 */
const isStatic = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  pageExtensions: isStatic ? ["tsx", "ts"] : ["api.ts", "tsx", "ts"],
  env: {
    NEXT_PUBLIC_STATIC: isStatic ? "1" : "",
    NEXT_PUBLIC_BASE_PATH: (isStatic && process.env.BASE_PATH) || "",
  },
  ...(isStatic
    ? { output: "export" as const, basePath: process.env.BASE_PATH || undefined }
    : {}),
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
