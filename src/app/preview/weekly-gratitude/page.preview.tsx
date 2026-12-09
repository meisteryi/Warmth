import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PreviewEntry from '@/preview/daily-discovery/PreviewEntry';

/**
 * [프리뷰 전용] /preview/weekly-gratitude — 감사일기 프리뷰 (가상 커플 · Firebase 미사용)
 * - `.preview.tsx` 확장자라서 개발 서버(next dev)에서만 라우트로 인식된다. (next.config.ts 참고)
 * - 이중 안전장치: 프로덕션 런타임에서는 명시적으로 허용하지 않는 한 404.
 */
export const metadata: Metadata = {
  title: '온기 · 감사일기 프리뷰 (로컬 전용)',
  robots: { index: false, follow: false },
};

export default function WeeklyGratitudePreviewPage() {
  if (process.env.NODE_ENV === 'production' && process.env.WARMTH_ENABLE_PREVIEW !== 'true') {
    notFound();
  }
  return <PreviewEntry gratitude />;
}
