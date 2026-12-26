/**
 * 文件说明：Next.js App Router 页面切换全局加载态组件（复用 3D 金属品牌加载器）
 */
import { BrandLoader } from '@/components/BrandLoader';

export default function Loading() {
  return <BrandLoader compact label="Loading Page..." />;
}
