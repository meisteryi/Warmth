import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import WinterEntry from '@/preview/winter/WinterEntry';

/** [프리뷰 전용] /preview/winter — 겨울 시즌 디자인 시안 (가상 커플 · Firebase/날씨 API 미사용) */
export const metadata: Metadata = {
  title: '온기 · 겨울 시안 (로컬 전용)',
  robots: { index: false, follow: false },
};

export default function WinterPreviewPage() {
  if (process.env.NODE_ENV === 'production' && process.env.WARMTH_ENABLE_PREVIEW !== 'true') notFound();
  return <WinterEntry />;
}
