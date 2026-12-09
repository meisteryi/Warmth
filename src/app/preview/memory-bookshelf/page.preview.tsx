import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PreviewEntry from '@/preview/daily-discovery/PreviewEntry';

/**
 * [프리뷰 전용] /preview/memory-bookshelf — 빈티지 책장 수집 프리뷰 (가상 커플 · Firebase 미사용)
 * - `.preview.tsx` 확장자라서 개발 서버(next dev)에서만 라우트로 인식된다.
 * - 책 표지 영문 서체: Cinzel · Cormorant Garamond (Google Fonts, SIL Open Font License 1.1 — 상업적 이용 가능)
 */
export const metadata: Metadata = {
  title: '온기 · 빈티지 책장 프리뷰 (로컬 전용)',
  robots: { index: false, follow: false },
};

export default function MemoryBookshelfPreviewPage() {
  if (process.env.NODE_ENV === 'production' && process.env.WARMTH_ENABLE_PREVIEW !== 'true') {
    notFound();
  }
  return (
    <>
      <link
        rel="stylesheet"
        precedence="default"
        href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700&family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&display=swap"
      />
      <PreviewEntry gratitude bookshelf />
    </>
  );
}
