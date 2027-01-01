'use client';

/** [프리뷰 전용] 운영 컴포넌트를 그대로 쓰는 가상 커플 홈 화면 */
import React, { memo, useState } from 'react';
import RoomHeader from '@/components/RoomHeader';
import HomeView from '@/components/HomeView';
import type { RoomData } from '@/types/diary';
import { DailyDiscoveryCard, getDiscoveryCycleKey, getKstDateKey, isTodayDiscoveryArrived, resolveDayQuestion } from '@/features/daily-discovery';
import { GratitudeHomeCard, getLatestArrivedWeekKey } from '@/features/weekly-gratitude';
import { emptyGratitudeState, ensureArrivedWeek } from '../weekly-gratitude/gratitudeStore';
import { PREVIEW_MEMBERS, createInitialState, ensureArrivedQuestion, getLatestDiary, openQuestion, sendDiary, makeMission, unsealDiary } from '../daily-discovery/previewStore';
import { SAMPLE_DIARIES } from '../daily-discovery/samples';

const noop = () => {};

function useSampleHome() {
  const [data] = useState(() => {
    const now = Date.now();
    const A = PREVIEW_MEMBERS.A;
    const B = PREVIEW_MEMBERS.B;
    let s = ensureArrivedQuestion({ ...createInitialState(now), viewer: 'A', diaries: [] });
    const key = getDiscoveryCycleKey(now);
    s = openQuestion(s, 'A', key);
    s = sendDiary(s, 'B', { ...SAMPLE_DIARIES[1], mission: makeMission() }).state;
    const sent = getLatestDiary(s);
    if (sent) s = unsealDiary(s, sent.diaryId).state;
    const day = s.days[key];
    const question = resolveDayQuestion(day);
    const g = ensureArrivedWeek(emptyGratitudeState(), now);
    const started = new Date(now - 412 * 86400000).toISOString();
    const roomData: RoomData = {
      roomId: 'PREVIEW', roomCode: 'PREVIEW', status: 'MATCHED', currentTurn: '',
      members: [A.id, B.id],
      memberInfo: {
        [A.id]: { nickname: A.name, role: 'CREATOR', birthDate: '1998-03-20' },
        [B.id]: { nickname: B.name, role: 'PARTNER', birthDate: '1997-10-08' },
      },
      matchedAt: started, createdAt: started,
    };
    return { now, A, B, diary: getLatestDiary(s), entry: day && question ? { day, question } : null, week: g.weeks[getLatestArrivedWeekKey(now)] ?? null, roomData };
  });
  return data;
}

export default memo(function SampleHome({ mainRef, hostRef }: { mainRef: React.Ref<HTMLElement>; hostRef?: React.Ref<HTMLDivElement> }) {
  const d = useSampleHome();
  return (
    <div className="h-screen h-dvh max-h-dvh flex flex-col overflow-hidden bg-[#FAF7F2] text-[#2C2A29]">
      <RoomHeader currentState="VIEW_HOME" onOpenArchive={noop} onGoHome={noop} onOpenMemoryJar={noop} onOpenSettings={noop} roomCode="PREVIEW" userName={d.A.name} partnerName={d.B.name} />
      <main ref={mainRef} className="flex-1 w-full flex flex-col items-center justify-start p-2 sm:p-4 pb-[max(env(safe-area-inset-bottom,0px),1.5rem)] relative overflow-y-auto overscroll-y-contain">
        <HomeView
          partnerName={d.B.name} userName={d.A.name} roomCode="" roomData={d.roomData} diary={d.diary} isMyTurn hasMyQuotaBeenUsedToday={false}
          userRole="CREATOR" userBirthDate="1998-03-20"
          onOpenWriteModal={noop} onOpenArchive={noop} onSendKnock={noop} onOpenSealedLetter={noop} onOpenDiary={noop}
          dailyDiscoverySlot={
            <>
              <DailyDiscoveryCard
                nowMs={d.now} todayKey={getKstDateKey(d.now)} arrived={isTodayDiscoveryArrived(d.now)} today={isTodayDiscoveryArrived(d.now) ? d.entry : null} previous={isTodayDiscoveryArrived(d.now) ? null : d.entry}
                myId={d.A.id} partnerId={d.B.id} userName={d.A.name} partnerName={d.B.name} onAnswer={noop} onViewReveal={noop} onOpenQuestion={noop}
              />
              <GratitudeHomeCard
                nowMs={d.now} week={d.week} me={{ id: d.A.id, name: d.A.name }} partner={{ id: d.B.id, name: d.B.name }} myCount={0} hasDraft={false}
                olderPendingWeekKeys={[]} revealedMomentCount={0} onOpenNote={noop} onWrite={noop} onViewReveal={noop} onOpenJar={noop} lockedUntilSunday
              />
            </>
          }
        />
        {hostRef && <div ref={hostRef} aria-hidden="true" className="absolute left-0 top-0 w-0 h-0 pointer-events-none z-10" />}
      </main>
    </div>
  );
});
