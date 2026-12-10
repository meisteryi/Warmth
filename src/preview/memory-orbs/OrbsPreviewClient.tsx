'use client';

import dynamic from 'next/dynamic';

/** 쿼리(?tab · ?scenario …)와 WebGL 이 모두 브라우저 전용이라 서버 렌더 없이 띄운다 */
const OrbsPreviewApp = dynamic(() => import('./OrbsPreviewApp'), { ssr: false, loading: () => <div className="fixed inset-0 bg-[#F3EDE2]" /> });

export default function OrbsPreviewClient() {
  return <OrbsPreviewApp />;
}
