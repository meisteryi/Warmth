'use client';

import dynamic from 'next/dynamic';

const WinterDesign = dynamic(() => import('./WinterDesign'), { ssr: false });

export default function WinterEntry() {
  return <WinterDesign />;
}
