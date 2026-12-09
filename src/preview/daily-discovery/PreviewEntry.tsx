'use client';

import dynamic from 'next/dynamic';

// 브라우저 전용(localStorage·시뮬레이션 시계·네트워크 차단기)이므로 SSR 없이 로드
const PreviewApp = dynamic(() => import('./PreviewApp'), {
  ssr: false,
  loading: () => (
    <div className="h-dvh flex items-center justify-center bg-[#FAF7F2] text-stone-500 font-serif-warm text-sm">
      프리뷰를 준비하고 있어요...
    </div>
  ),
});

export default function PreviewEntry({ gratitude = false, bookshelf = false }: { gratitude?: boolean; bookshelf?: boolean }) {
  return <PreviewApp gratitude={gratitude} bookshelf={bookshelf} />;
}
