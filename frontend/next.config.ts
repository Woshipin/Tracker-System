/**
 * 文件说明：Next.js 15 前端构建与运行配置文件（追踪根目录与生产构建优化配置）
 */
import type { NextConfig } from 'next';
import path from 'path';

const nextConfig: NextConfig = {
  reactStrictMode: false,
  devIndicators: false,
  outputFileTracingRoot: path.join(__dirname),
};

export default nextConfig;
