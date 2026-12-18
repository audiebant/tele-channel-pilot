import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone", // emit a self-contained .next/standalone for the Docker image
   // 添加开发环境允许的源
  allowedDevOrigins: ['127.0.0.1'],
  experimental: {
    // proxy.ts buffers every request body, 10MB by default — which made any video over
    // 10MB fail to upload with a parse error. Telegram takes 50MB videos (lib/media/limits.ts).
    proxyClientMaxBodySize: "55mb",
  },
};

export default withNextIntl(nextConfig);
