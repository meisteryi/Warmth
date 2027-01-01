/** [검수 전용] 실제 앱 화면(src/app/page.tsx)을 가상 데이터로 여는 단독 페이지 (scripts/build-winter-app-preview.mjs) */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '@/lib/i18n';
import { seed } from './memoryFirestore';
import { ROOM } from './sim';
import Home from '@/app/page';
import Panel from './Panel';
import { SAMPLE_DIARIES } from '../daily-discovery/samples';

const A = 'preview_a', B = 'preview_b';
const now = Date.now();
const iso = (h: number) => new Date(now - h * 3600000).toISOString();
const base = { photos: [], mission: { type: 'TEXT', prompt: '한 줄 남기기', isPassed: true } };
seed(`rooms/${ROOM}`, { roomId: ROOM, roomCode: ROOM, status: 'MATCHED', currentTurn: A, members: [A, B], memberInfo: { [A]: { nickname: '하린', role: 'CREATOR', birthDate: '1998-03-20' }, [B]: { nickname: '지우', role: 'PARTNER', birthDate: '1997-10-08' } }, roomSalt: 'preview-salt', createdAt: iso(412 * 24), matchedAt: iso(412 * 24), latestDiaryId: 'd3', lastWrittenByUser: { [B]: iso(1) } });
SAMPLE_DIARIES.slice(0, 3).forEach((d, i) => {
  const mine = i === 1;
  seed(`rooms/${ROOM}/diaries/d${i + 1}`, { ...base, diaryId: `d${i + 1}`, authorId: mine ? A : B, authorName: mine ? '하린' : '지우', recipientId: mine ? B : A, recipientName: mine ? '지우' : '하린', title: d.title, content: d.content, waxColor: d.waxColor ?? '#6B1724', createdAt: iso([49, 25, 1][i]), isWaxBroken: i < 2, ...(i < 2 ? { openedAt: iso([48, 24][i]) } : {}) });
});
try {
  for (const [k, v] of Object.entries({ warmth_user_uid: A, warmth_active_room_code: ROOM, warmth_active_user_name: '하린', warmth_active_partner_name: '지우', warmth_active_user_role: 'CREATOR', warmth_onboarding_done: 'true', warmth_google_banner_dismissed: '1' })) localStorage.setItem(k, v);
  sessionStorage.setItem('warmth_dismiss_notif_banner', 'true');
} catch {}
document.documentElement.dataset.winter = '1';

function App() {
  const [n, setN] = useState(0);
  return <><LanguageProvider key={n}><Home /></LanguageProvider><Panel restart={() => setN((x) => x + 1)} /></>;
}
createRoot(document.getElementById('root')!).render(<App />);
