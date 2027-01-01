/** [프리뷰 전용] 휴대폰 검수용 단독 페이지 진입점 (scripts/build-winter-lab.mjs 로 묶는다) */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@/lib/i18n';
import WinterLab from './WinterLab';

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <WinterLab iconSrc="icon-512.png" />
  </LanguageProvider>
);
