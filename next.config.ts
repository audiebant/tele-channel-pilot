import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone", // emit a self-contained .next/standalone for the Docker image
   // 添加开发环境允许的源
  allowedDevOrigins: ['127.0.0.1'],
};

export default withNextIntl(nextConfig);
