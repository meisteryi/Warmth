'use client';

import dynamic from 'next/dynamic';

/** WebGL·WebAudio·localStorage 가 모두 브라우저 전용이라 서버 렌더 없이 띄운다 */
const OurUniverseApp = dynamic(() => import('./OurUniverseApp'), {
  ssr: false,
  loading: () => <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: '#0d0c0b' }} />,
});

export default function OurUniverseClient() {
  return <OurUniverseApp />;
}
