import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import OurUniverseClient from '@/preview/our-universe/OurUniverseClient';

/**
 * [프리뷰 전용] /preview/our-universe — 우리의 우주 (가상 커플 지우 · 하린, Firebase 미사용)
 * - `.preview.tsx` 확장자라서 개발 서버, 또는 WARMTH_ENABLE_PREVIEW=true 로 만든 로컬 빌드에서만 라우트가 생긴다.
 */
export const metadata: Metadata = {
  title: '온기 · 우리의 우주 프리뷰 (로컬 전용)',
  robots: { index: false, follow: false },
};

export default function OurUniversePreviewPage() {
  if (process.env.NODE_ENV === 'production' && process.env.WARMTH_ENABLE_PREVIEW !== 'true') {
    notFound();
  }
  return <OurUniverseClient />;
}
