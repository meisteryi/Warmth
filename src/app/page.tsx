'use client';

import { useEmotionalRoom } from '@/features/emotional-memories/useEmotionalRoom';
import { EmotionalAnalysisSettings } from '@/features/emotional-memories/EmotionalAnalysisSettings';
import { confirmDiaryMission, confirmDiaryOpening } from '@/features/emotional-memories/client';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import RoomHeader from '@/components/RoomHeader';
import OnboardingView from '@/components/OnboardingView';
import Envelope from '@/components/Envelope';
import MissionModal from '@/components/MissionModal';
import OpenedLetter from '@/components/OpenedLetter';
import WaitingLetter from '@/components/WaitingLetter';
import EmptyDeskView from '@/components/EmptyDeskView';
import WriteDiaryModal from '@/components/WriteDiaryModal';
import KnockNotificationModal from '@/components/KnockNotificationModal';
import ArchiveModal from '@/components/ArchiveModal';
import HomeView from '@/components/HomeView';
import ProfileEditModal from '@/components/ProfileEditModal';
import SettingsView from '@/components/SettingsView';
import {
  DailyQuestionHomeCard,
  DailyQuestionLetterSection,
  DailyQuestionLibrary,
  DailyQuestionSettings,
  DAILY_QUESTION_ENABLED,
} from '@/features/daily-discovery/live/DailyQuestionLive';
import { getLiveCopy } from '@/features/daily-discovery/copy';
import { GratitudeHome, GratitudeLibrary, GratitudeSettings, WEEKLY_GRATITUDE_ENABLED } from '@/features/weekly-gratitude/live/GratitudeLive';
import { WinterHome } from '@/features/winter/live/WinterHome';
import { WinterSeal, WinterSplash } from '@/features/winter/live/WinterSplash';
import { WeatherRegionSettings } from '@/features/winter/live/WeatherRegionSettings';
import dynamic from 'next/dynamic';

// 추억 감상 [왁스 | 구슬 | 책장] — 책장은 NEXT_PUBLIC_MEMORY_BOOKSHELF_ENABLED=false 면 기존 화면과 같다
const MemoryCollectionLive = dynamic(() => import('@/features/memory-bookshelf/live/MemoryCollectionLive'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[calc(100vh-4.5rem)] flex flex-col items-center justify-center gap-3 bg-[#FBF9F5] text-stone-500">
      <div className="w-8 h-8 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
      <span className="text-xs font-serif-warm font-medium">추억 공간을 준비하는 중...</span>
    </div>
  ),
});

const MemoryJarView = dynamic(
  () => import('@/features/memory-jar-3d').then((mod) => mod.MemoryJarView),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-[calc(100vh-4.5rem)] flex flex-col items-center justify-center gap-3 bg-[#FBF9F5] text-stone-500">
        <div className="w-8 h-8 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-serif-warm font-medium">3D 온기 유리병 불러오는 중...</span>
      </div>
    ),
  }
);
import { DiaryData, DiaryReaction, KnockData, UIState, WaxColor, RoomData, isDiaryWrittenByMe } from '@/types/diary';
import { isDiaryWrittenInCurrentCycle, getTimeUntilNextReset, ResetCountdownInfo } from '@/lib/dateUtils';
import { soundEngine } from '@/lib/audio';
import { motion, AnimatePresence } from 'framer-motion';
import { LogOut } from 'lucide-react';
import { forceScrollToTop } from '@/lib/scrollUtils';
import {
  saveDiaryToFirestore,
  updateMissionInFirestore,
  unsealDiaryInFirestore,
  sendKnockInFirestore,
  subscribeRoom,
  subscribeDiary,
  leaveRoomInFirestore,
  getOrCreateUserId,
  setExplicitUserId,
  savePushSubscriptionToRoom,
  getPartnerMemberInfo,
  updateUserProfileInFirestore,
  isRoomUnmatchedExpired,
  backfillRoomDiariesWarmthOnce,
  bindAuthUidToRoom,
  lookupMyRoomByGoogleAuth
} from '@/lib/roomService';
import { decryptDiaryData, decryptKnockData } from '@/lib/crypto';
import { doc, getDoc, deleteDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  ensureFirebaseAuth,
  isGoogleUser,
  signInWithGoogle,
  completeGoogleRedirectIfNeeded,
  signOutGoogle,
  subscribeAuthUser,
  waitForAuthReady,
} from '@/lib/firebase';
import {
  registerServiceWorker,
  subscribeToWebPush,
  sendServerWebPush,
  sendLocalNotification,
  requestNotificationPermission,
  refreshNotificationPermissionAsync,
} from '@/lib/notifications';
import { Capacitor } from '@capacitor/core';

// 초기 PRD 스펙 기반 샘플 일기 데이터 (데모 전환 및 폴백용)
const INITIAL_DIARY: DiaryData = {
  diaryId: 'diary-demo-01',
  authorId: 'UID_B',
  authorName: '연인',
  recipientId: 'UID_A',
  recipientName: '나',
  title: '서촌 골목길을 걷다가',
  content: `오늘 날씨가 정말 선선해서 걸어가는 내내 네 생각이 많이 났어.

오랜만에 서촌의 한적한 돌담길을 천천히 걸었는데, 작은 독립서점 쇼윈도 앞에서 우리가 작년에 함께 골랐던 시집이 놓여있더라. 문득 그날 우리가 나눴던 시시콜콜한 농담들이 떠올라 나도 모르게 혼자 피식 웃었지 뭐야.

유난히 피곤하고 길었던 한 주였지만, 네가 어제 남겨준 다정한 일기 한 편을 퇴근길에 꺼내 읽으며 마음에 큰 위로를 얻었어.

내일 저녁엔 우리 그때 그 골목 카페에서 따뜻한 차 한잔 같이 할까?
오늘 밤도 찬바람 들지 않게 이불 포근하게 덮고, 편안한 꿈꾸길 바라.`,
  photos: [
    'https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=800&q=80',
  ],
  photoCaption: '서촌 골목길에서 문득 마주친 시집 한 권',
  waxColor: '#6B1724' as WaxColor,
  paperTheme: 'IVORY',
  createdAt: '2026-09-28T21:00:00.000Z',
  mission: {
    type: 'QUIZ',
    prompt: '저번에 내가 가장 행복했다고 말했던 순간이 언제였게?',
    quizAnswer: '너랑 통화할 때',
    quizHint: '매일 밤 네 목소리가 들리는 시간이야!',
    isCustom: true,
    submission: null,
    isPassed: false,
  },
  isWaxBroken: false,
  openedAt: null,
  warmthScore: {
    temperature: 37.8,
    comment: '서촌 골목길의 바람마저 다정하게 녹여낸 따뜻한 온기',
    keywords: ['#서촌골목길', '#돌담길시집', '#따뜻한차한잔'],
  },
};

const STORAGE_KEYS = {
  ROOM_CODE: 'warmth_active_room_code',
  USER_NAME: 'warmth_active_user_name',
  PARTNER_NAME: 'warmth_active_partner_name',
  USER_ROLE: 'warmth_active_user_role',
};

// 동일 브라우저 다중 탭/창 격리 및 새로고침/PWA 복원을 지원하는 하이브리드 세션 스토리지
const sessionStore = {
  get: (key: string): string | null => {
    if (typeof window === 'undefined') return null;
    try {
      const sess = sessionStorage.getItem(key);
      if (sess !== null && sess !== '') return sess;
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, val: string) => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(key, val);
      localStorage.setItem(key, val);
    } catch { }
  },
  remove: (key: string) => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    } catch { }
  },
};

export default function HomePage() {
  const [uiState, setUiState] = useState<UIState>(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedRoom = sessionStore.get(STORAGE_KEYS.ROOM_CODE);
        const savedUser = sessionStore.get(STORAGE_KEYS.USER_NAME);
        const savedPartner = sessionStore.get(STORAGE_KEYS.PARTNER_NAME);
        if (savedRoom && savedUser && savedPartner) {
          return 'VIEW_HOME';
        }
      } catch { }
    }
    return 'VIEW_ONBOARDING';
  });
  const [roomCode, setRoomCode] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStore.get(STORAGE_KEYS.ROOM_CODE);
        if (saved) return saved;
      } catch { }
    }
    return '';
  });
  const [userName, setUserName] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStore.get(STORAGE_KEYS.USER_NAME);
        if (saved) return saved;
      } catch { }
    }
    return '나';
  });
  const [partnerName, setPartnerName] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStore.get(STORAGE_KEYS.PARTNER_NAME);
        if (saved) return saved;
      } catch { }
    }
    return '상대방';
  });

  // 방장(CREATOR) vs 초대받은 사람(PARTNER) 역할 상태
  const [userRole, setUserRole] = useState<'CREATOR' | 'PARTNER'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStore.get(STORAGE_KEYS.USER_ROLE) as 'CREATOR' | 'PARTNER';
        if (saved === 'CREATOR' || saved === 'PARTNER') return saved;
      } catch { }
    }
    return 'CREATOR';
  });

  // 초기 상태: 작성된 편지가 없을 때는 null (맨 처음 편지 쓰기 플로우 우선)
  const [diary, setDiary] = useState<DiaryData | null>(null);
  const [selectedArchiveDiary, setSelectedArchiveDiary] = useState<DiaryData | null>(null);
  const [diaryReturnView, setDiaryReturnView] = useState<'VIEW_ARCHIVE' | 'VIEW_MEMORY_JAR'>('VIEW_ARCHIVE');
  const [roomData, setRoomData] = useState<RoomData | null>(null);

  // activeRoomCode: 항상 유효한 방 코드를 보장 (roomCode, roomData.roomCode, roomData.roomId, sessionStore 순으로 fallback)
  const activeRoomCode = useMemo(() => {
    if (roomCode && roomCode.trim()) return roomCode.trim();
    if (roomData?.roomCode && roomData.roomCode.trim()) return roomData.roomCode.trim();
    if (roomData?.roomId && roomData.roomId.trim()) return roomData.roomId.trim();
    if (typeof window !== 'undefined') {
      const stored = sessionStore.get(STORAGE_KEYS.ROOM_CODE);
      if (stored && stored.trim()) return stored.trim();
    }
    return '';
  }, [roomCode, roomData]);
  const emotionalRoom = useEmotionalRoom(activeRoomCode);

  // 방 코드가 state에 동기화되지 않은 경우 즉시 동기화
  useEffect(() => {
    if (activeRoomCode && roomCode !== activeRoomCode) {
      queueMicrotask(() => {
        setRoomCode(activeRoomCode);
      });
    }
  }, [activeRoomCode, roomCode]);

  const [writeModalInitialTitle, setWriteModalInitialTitle] = useState<string | undefined>(undefined);
  const [isMissionModalOpen, setIsMissionModalOpen] = useState(false);
  const [isWriteModalOpen, setIsWriteModalOpen] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [archiveInitialTab, setArchiveInitialTab] = useState<'LIST' | 'REPORT' | 'HIGHLIGHTS' | undefined>(undefined);
  const [archiveInitialMonth, setArchiveInitialMonth] = useState<string | undefined>(undefined);
  // 서재 구분 탭(교환일기 | 오늘의 질문)과 문답집에서 바로 펼칠 날짜
  const [archiveInitialSection, setArchiveInitialSection] = useState<'DIARY' | 'QUESTION' | 'GRATITUDE' | undefined>(undefined);
  const [archiveQuestionFocus, setArchiveQuestionFocus] = useState<string | null>(null);
  const [isLeaveConfirmOpen, setIsLeaveConfirmOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [userBirthDate, setUserBirthDate] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      try {
        return sessionStore.get('warmth_active_user_birthdate') || '';
      } catch { }
    }
    return '';
  });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isInitialSyncReady, setIsInitialSyncReady] = useState(false);
  const [isSplashMinElapsed, setIsSplashMinElapsed] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isGoogleAuthBusy, setIsGoogleAuthBusy] = useState(false);
  const [showGoogleLinkBanner, setShowGoogleLinkBanner] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('warmth_google_banner_dismissed') !== '1';
    } catch {
      return true;
    }
  });

  // 실시간 노크 수신 상태
  const [receivedKnock, setReceivedKnock] = useState<KnockData | null>(null);
  const [isKnockModalOpen, setIsKnockModalOpen] = useState(false);
  const handledKnockTimeRef = useRef<string | null>(null);
  const handledDiaryIdRef = useRef<string | null>(null);
  const diaryUnsubRef = useRef<(() => void) | null>(null);
  const currentDiaryRef = useRef<DiaryData | null>(null);
  const isInitialDiarySyncDoneRef = useRef<boolean>(false);
  const notifiedDiaryArrivalIdRef = useRef<string | null>(null);
  const hasInitialPushSyncedRef = useRef<boolean>(false);

  // 상대방 연결 해제 수신 모달 상태
  const [isPartnerDisconnectedModalOpen, setIsPartnerDisconnectedModalOpen] = useState(false);
  const [partnerDisconnectedNickname, setPartnerDisconnectedNickname] = useState('');
  const handledDisconnectionTimeRef = useRef<string | null>(null);

  // 마지막 남은 퇴장자 여부 및 2차 방 코드 기억 경고 모달 상태
  const [isLastPersonRemaining, setIsLastPersonRemaining] = useState(false);
  const [isLastLeaverWarningOpen, setIsLastLeaverWarningOpen] = useState(false);
  const [hasCopiedLeaveCode, setHasCopiedLeaveCode] = useState(false);
  const isLeavingRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);

  // iOS Safari 홈 화면 PWA 상단 바 시스템 블러 렌더링 글리치 강제 리페인트 (WebKit Compositing Reset)
  useEffect(() => {
    if (typeof window !== 'undefined' && ((window.navigator as unknown as { standalone?: boolean }).standalone || window.matchMedia('(display-mode: standalone)').matches)) {
      const timer = setTimeout(() => {
        window.scrollTo(0, 0);
        document.body.style.transform = 'translateZ(0)';
        requestAnimationFrame(() => {
          document.body.style.transform = '';
        });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, []);

  // 화면 전환(홈 <-> 일기 열람, 서재에서 일기 선택 등) 시 이전 화면의 외부 스크롤 위치가 유지되는 문제 방지
  useEffect(() => {
    const cleanup = forceScrollToTop(mainRef.current);
    return cleanup;
  }, [uiState, selectedArchiveDiary?.diaryId]);

  // 모달(서재, 일기 작성, 미션, 프로필 등)이 열려 있을 때 배경 스크롤 위치가 밀리거나 체이닝되는 현상 방지
  useEffect(() => {
    const isAnyModalOpen =
      isArchiveOpen ||
      isWriteModalOpen ||
      isMissionModalOpen ||
      isProfileModalOpen ||
      isLeaveConfirmOpen ||
      isKnockModalOpen ||
      isPartnerDisconnectedModalOpen ||
      isLastLeaverWarningOpen;

    if (isAnyModalOpen) {
      const prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevBodyOverflow;
      };
    }
  }, [
    isArchiveOpen,
    isWriteModalOpen,
    isMissionModalOpen,
    isProfileModalOpen,
    isLeaveConfirmOpen,
    isKnockModalOpen,
    isPartnerDisconnectedModalOpen,
    isLastLeaverWarningOpen,
  ]);

  // 앱 진입 시 스플래시 화면: 최소 900ms 유지 + Google/Firebase 세션 복원 + 초기 방/일기 서버 연결 완료 대기 (최대 4.5초 안전 상한)
  useEffect(() => {
    let active = true;
    queueMicrotask(() => setIsMounted(true));
    const minSplash = new Promise<void>((resolve) => setTimeout(resolve, 900));
    const authRestore = waitForAuthReady(2200).then((restoredUser) => {
      if (active && isGoogleUser(restoredUser)) {
        setGoogleUser(restoredUser);
      }
    });
    Promise.all([minSplash, authRestore]).finally(() => {
      if (active) setIsSplashMinElapsed(true);
    });
    // 오프라인/극저속 네트워크에서도 스플래시가 멈추지 않도록 최대 4.5초 후 강제 해제
    const maxSplashTimer = setTimeout(() => {
      if (active) setShowSplash(false);
    }, 4500);
    return () => {
      active = false;
      clearTimeout(maxSplashTimer);
    };
  }, []);

  // 최소 스플래시 시간 경과 + 초기 서버 연결(방·일기 동기화) 완료 시 스플래시 페이드아웃
  useEffect(() => {
    if (!isSplashMinElapsed || !isInitialSyncReady) return;
    const settleTimer = setTimeout(() => {
      setShowSplash(false);
    }, 150);
    return () => clearTimeout(settleTimer);
  }, [isSplashMinElapsed, isInitialSyncReady]);

  // 매일 새벽 04:00 리셋 타이머 (1초 간격 갱신)
  const [countdown, setCountdown] = useState<ResetCountdownInfo>(() => getTimeUntilNextReset());

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown(getTimeUntilNextReset());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 내가 오늘(새벽 4시 이후) 이미 편지를 썼는지 검사 (각자 하루 1통 규칙)
  const hasMyQuotaBeenUsedToday = useMemo(() => {
    // 🍎 애플 심사위원 및 테스트 전용 방(#777777)은 일기 작성 체험을 위해 쿼터 제한 해제
    if (roomCode === '777777' || activeRoomCode === '777777') {
      return false;
    }

    const myUid = getOrCreateUserId();
    const isLatestWrittenByMe = Boolean(diary && isDiaryWrittenByMe(diary, userName, myUid, partnerName));

    // 만약 현재 최신 일기가 상대방이 작성한 일기라면, 교환일기 특성상 내가 답장을 작성할 차례이므로 쿼터 미사용으로 간주
    if (diary && !isLatestWrittenByMe) {
      return false;
    }

    // 1) Firestore roomData의 lastWrittenByUser 확인
    const myLastTime = roomData?.lastWrittenByUser?.[myUid] || roomData?.lastWrittenByUser?.[userName];
    if (myLastTime && isDiaryWrittenInCurrentCycle(myLastTime)) {
      return true;
    }
    // 2) 현재 최신 일기가 내가 작성한 것이고 오늘 주기인 경우
    if (diary && isLatestWrittenByMe && isDiaryWrittenInCurrentCycle(diary.createdAt)) {
      return true;
    }
    // 3) 로컬 세션스토리지 확인 (내가 마지막 일기를 작성한 경우에만 적용)
    const targetCode = activeRoomCode || roomCode;
    const localLast = sessionStore.get(`warmth_last_written_${targetCode}_${userName}`);
    if (localLast && isDiaryWrittenInCurrentCycle(localLast)) {
      return true;
    }
    return false;
  }, [roomData, diary, userName, partnerName, roomCode, activeRoomCode]);

  // 턴 로테이션 판별:
  // 1) 아직 일기가 없는 초기 상태: "코드를 써서 로그인하면, 무조건 방장이 아닌 사람이 편지를 먼저 써야 해."
  // 2) 이미 일기가 있는 상태: 번갈아가며 로테이션 (마지막 일기를 쓴 사람이 아니면 내 턴)
  const isMyTurn = useMemo(() => {
    // 🍎 애플 심사위원 및 테스트 전용 방(#777777)은 언제든 일기 작성을 체험해볼 수 있도록 항상 내 턴 허용
    if (roomCode === '777777' || activeRoomCode === '777777') {
      return true;
    }
    if (!diary) {
      return userRole === 'PARTNER';
    }
    const myUid = getOrCreateUserId();
    return !isDiaryWrittenByMe(diary, userName, myUid, partnerName);
  }, [diary, userRole, userName, partnerName, roomCode, activeRoomCode]);

  const handleOpenWriteModal = (initialTitle?: unknown) => {
    if (uiState === 'VIEW_WRITE') {
      setWriteModalInitialTitle(undefined);
      handleGoHome();
      return;
    }
    const validTitle = typeof initialTitle === 'string' && initialTitle.trim() ? initialTitle.trim() : undefined;
    if (!isMyTurn) {
      const myUid = getOrCreateUserId();
      if (!diary) {
        showToast(`초대받은 ${partnerName} 님이 첫 번째 편지를 먼저 작성할 차례입니다.`);
      } else if (isDiaryWrittenByMe(diary, userName, myUid, partnerName) && !diary.isWaxBroken) {
        showToast(`${partnerName} 님이 아직 편지를 읽지 않았습니다. 상대방이 편지를 읽고 답장을 보낸 후에 새 편지를 쓸 수 있습니다.`);
      } else {
        showToast(`지금은 ${partnerName} 님의 답장 차례입니다. 답장이 도착하면 새 편지를 쓸 수 있습니다.`);
      }
      return;
    }
    if (hasMyQuotaBeenUsedToday) {
      showToast(`오늘의 편지는 이미 작성하셨습니다 (하루 각자 1통). 다음 편지는 내일 새벽 04:00(남은 시간: ${countdown.formattedKorean})에 열립니다.`);
      return;
    }
    setWriteModalInitialTitle(validTitle);
    setUiState('VIEW_WRITE');
    forceScrollToTop(mainRef.current);
  };

  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const showToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimeoutRef.current = null;
    }, 3500);
  }, []);

  const [showNotifPromptBanner, setShowNotifPromptBanner] = useState(false);

  // 앱 복귀(백그라운드 -> 포그라운드) 시 밀린 알림이 한꺼번에 쏟아지는 현상 방지용 Ref
  const isResumingRef = useRef(false);
  const resumeTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        isResumingRef.current = true;
        if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
        resumeTimeoutRef.current = setTimeout(() => {
          isResumingRef.current = false;
        }, 3000);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
    };
  }, []);

  // 백그라운드 Web Push 구독 정보 Firestore 동기화
  const syncPushSubscription = useCallback(async (targetCode?: string) => {
    const code = targetCode || roomCode;
    if (!code || typeof window === 'undefined') return;
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const sub = await subscribeToWebPush();
        if (sub) {
          const myUid = getOrCreateUserId();
          await savePushSubscriptionToRoom(code, myUid, sub, userName);
        }
      }
    } catch (e) {
      console.warn('Push subscription sync error:', e);
    }
  }, [roomCode, userName]);

  const syncPushSubscriptionRef = useRef(syncPushSubscription);
  useEffect(() => {
    syncPushSubscriptionRef.current = syncPushSubscription;
  }, [syncPushSubscription]);

  // 알림 권한 허용 이벤트 수신 시 구독 동기화
  useEffect(() => {
    const handlePermissionGranted = () => {
      syncPushSubscription();
    };
    window.addEventListener('warmth-notification-permission-granted', handlePermissionGranted);
    return () => {
      window.removeEventListener('warmth-notification-permission-granted', handlePermissionGranted);
    };
  }, [syncPushSubscription]);

  // 알림 유도 배너 권한 요청 핸들러
  const handleEnableNotificationsFromBanner = async () => {
    try {
      const res = await requestNotificationPermission();
      if (res === 'granted') {
        setShowNotifPromptBanner(false);
        showToast('🔔 알림이 켜졌습니다! 상대방의 편지와 반응을 실시간으로 알려드릴게요.');
        syncPushSubscription();
      } else if (res === 'denied') {
        setShowNotifPromptBanner(false);
        const deniedMsg = Capacitor.isNativePlatform()
          ? '알림 권한이 차단되어 있습니다. 기기 [설정 > 온기]에서 알림을 허용해주세요.'
          : '알림 권한이 차단되어 있습니다. 브라우저 설정에서 알림을 허용해주세요.';
        showToast(deniedMsg);
      }
    } catch {
      setShowNotifPromptBanner(false);
    }
  };

  const handleDismissNotifBanner = () => {
    setShowNotifPromptBanner(false);
    try {
      sessionStorage.setItem('warmth_dismiss_notif_banner', 'true');
    } catch {}
  };

  // 알림 권한이 아직 'default'인 경우 상단 배너 노출 체크 (iOS 네이티브 및 웹 통합 지원)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const isDismissed = sessionStorage.getItem('warmth_dismiss_notif_banner') === 'true';
      if (isDismissed || uiState === 'VIEW_ONBOARDING') {
        queueMicrotask(() => setShowNotifPromptBanner(false));
        return;
      }
      refreshNotificationPermissionAsync()
        .then((perm) => {
          queueMicrotask(() => {
            setShowNotifPromptBanner(perm === 'default');
          });
        })
        .catch(() => {});
    } catch {}
  }, [uiState]);

  // 1. 앱 마운트 시 저장된 세션(방 코드 및 닉네임) 자동 복구 & 재접속 및 서비스 워커 등록
  useEffect(() => {
    queueMicrotask(() => {
      setIsMounted(true);
    });
    if (typeof window === 'undefined') return;
    registerServiceWorker();
    try {
      const savedRoom = sessionStore.get(STORAGE_KEYS.ROOM_CODE);
      const savedUser = sessionStore.get(STORAGE_KEYS.USER_NAME);
      const savedPartner = sessionStore.get(STORAGE_KEYS.PARTNER_NAME);

      if (savedRoom && savedUser && savedPartner) {
        queueMicrotask(() => {
          setRoomCode(savedRoom);
          setUserName(savedUser);
          setPartnerName(savedPartner);
          setUiState((curr) => (curr === 'VIEW_ONBOARDING' ? 'VIEW_HOME' : curr));
        });

        (async () => {
          try {
            await ensureFirebaseAuth();
            setIsAuthReady(true);
            const roomRef = doc(db, 'rooms', savedRoom);
            const snap = await getDoc(roomRef);
            if (snap.exists()) {
              const loadedRoomData = snap.data() as RoomData;
              setRoomData(loadedRoomData);

              if (loadedRoomData.memberInfo) {
                const myUid = getOrCreateUserId();
                const entry = Object.entries(loadedRoomData.memberInfo).find(([uid, info]) => {
                  return uid === myUid || (info.nickname && info.nickname.trim().toLowerCase() === savedUser.trim().toLowerCase());
                });
                if (entry) {
                  const myInfo = entry[1];
                  const role = myInfo.role;
                  setUserRole(role);
                  sessionStore.set(STORAGE_KEYS.USER_ROLE, role);
                  // Firestore 방에 등록된 본인 실제 UID로 확정 바인딩
                  setExplicitUserId(entry[0]);

                  if (myInfo.birthDate) {
                    setUserBirthDate(myInfo.birthDate);
                    sessionStore.set('warmth_active_user_birthdate', myInfo.birthDate);
                  }
                }

                // 상대방 정보 동기화 (상대방이 닉네임을 변경한 경우 자동 반영, 본인 닉네임과 중복 방지)
                const currentMe = savedUser;
                const partnerEntry = Object.entries(loadedRoomData.memberInfo).find(([uid, info]) => {
                  const isNotMeByUid = uid !== myUid;
                  const isNotMeByName = !currentMe || (info?.nickname && info.nickname.trim().toLowerCase() !== currentMe.trim().toLowerCase());
                  return isNotMeByUid && isNotMeByName;
                }) || Object.entries(loadedRoomData.memberInfo).find(([uid]) => uid !== myUid);
                if (partnerEntry && partnerEntry[1]?.nickname) {
                  const pName = partnerEntry[1].nickname;
                  setPartnerName(pName);
                  sessionStore.set(STORAGE_KEYS.PARTNER_NAME, pName);
                }
              }

              // 본인 실제 방 UID 바인딩 완료 후 푸시 구독 동기화 및 Firebase Auth UID 무중단 바인딩
              syncPushSubscriptionRef.current(savedRoom);
              void bindAuthUidToRoom(savedRoom, getOrCreateUserId());

              // 🍎 24시간 동안 매칭되지 않고 방치된 미연결 방인지 안전 검증 (연결된 방은 절대 만료되지 않음)
              if (isRoomUnmatchedExpired(loadedRoomData)) {
                deleteDoc(doc(db, 'rooms', savedRoom)).catch(() => {});
                sessionStore.remove(STORAGE_KEYS.ROOM_CODE);
                sessionStore.remove(STORAGE_KEYS.USER_NAME);
                sessionStore.remove(STORAGE_KEYS.PARTNER_NAME);
                sessionStore.remove(STORAGE_KEYS.USER_ROLE);
                showToast('⏳ 초대코드의 유효시간(24시간)이 만료되었습니다. 새 방을 생성해주세요.');
                setUiState('VIEW_ONBOARDING');
                return;
              }

              if (loadedRoomData.members) {
                const myUid = getOrCreateUserId();
                const partnerLeft = Boolean(
                  (loadedRoomData.lastDisconnection && loadedRoomData.lastDisconnection.leaverUid !== myUid) ||
                  (loadedRoomData.members.length === 1 && loadedRoomData.members.includes(myUid))
                );
                setIsLastPersonRemaining(partnerLeft);
              }

              if (loadedRoomData.latestDiaryId) {
                const diaryRef = doc(db, 'rooms', savedRoom, 'diaries', loadedRoomData.latestDiaryId);
                const diarySnap = await getDoc(diaryRef);
                if (diarySnap.exists()) {
                  const rawDiary = diarySnap.data() as DiaryData;
                  const decrypted = await decryptDiaryData(savedRoom, rawDiary, loadedRoomData.roomSalt);
                  currentDiaryRef.current = decrypted;
                  handledDiaryIdRef.current = loadedRoomData.latestDiaryId;
                  isInitialDiarySyncDoneRef.current = true;
                  setDiary(decrypted);
                  setUiState((curr) => (curr === 'VIEW_ONBOARDING' ? 'VIEW_HOME' : curr));
                  return;
                }
              }
              // 일기가 아직 없는 방 -> 커플 홈 화면으로 복귀
              currentDiaryRef.current = null;
              handledDiaryIdRef.current = null;
              isInitialDiarySyncDoneRef.current = true;
              setDiary(null);
              setUiState((curr) => (curr === 'VIEW_ONBOARDING' ? 'VIEW_HOME' : curr));
              setIsWriteModalOpen(false);
            } else {
              // 방이 삭제되었거나 존재하지 않는 경우 초기화
              sessionStore.remove(STORAGE_KEYS.ROOM_CODE);
              sessionStore.remove(STORAGE_KEYS.USER_NAME);
              sessionStore.remove(STORAGE_KEYS.PARTNER_NAME);
              sessionStore.remove(STORAGE_KEYS.USER_ROLE);
              setUiState('VIEW_ONBOARDING');
            }
          } catch (err) {
            console.warn('Auto-reconnect failed:', err);
          } finally {
            setIsInitialSyncReady(true);
          }
        })();
      } else {
        void ensureFirebaseAuth().finally(() => {
          setIsAuthReady(true);
          setIsInitialSyncReady(true);
        });
      }
    } catch (e) {
      console.warn('Failed to load session:', e);
      queueMicrotask(() => {
        setIsAuthReady(true);
        setIsInitialSyncReady(true);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 실시간 Firestore 룸 및 일기 구독 (상대방의 노크 및 새 일기 실시간 감지 + E2EE 복호화 + 웹 푸시 알림)
  useEffect(() => {
    if (!roomCode || !isAuthReady) return;
    const myUid = getOrCreateUserId();

    // 기존 저장된 편지들에 대해 1회 한정 Gemini AI 온기 온도·코멘트·해시태그 자동 적용
    backfillRoomDiariesWarmthOnce(roomCode, (updatedDiaries) => {
      const curr = currentDiaryRef.current;
      if (curr?.diaryId) {
        const matched = updatedDiaries.find((d) => d.diaryId === curr.diaryId);
        if (matched?.warmthScore) {
          const next = { ...curr, warmthScore: matched.warmthScore };
          currentDiaryRef.current = next;
          setDiary(next);
        }
      }
    });

    const unsubscribe = subscribeRoom(roomCode, async (room) => {
      if (isLeavingRef.current) return;

      // 🍎 24시간 동안 매칭되지 않은 미연결 방이면 안전하게 온보딩으로 복귀 (연결된 방은 절대 건드리지 않음)
      if (isRoomUnmatchedExpired(room)) {
        deleteDoc(doc(db, 'rooms', roomCode)).catch(() => {});
        sessionStore.remove(STORAGE_KEYS.ROOM_CODE);
        sessionStore.remove(STORAGE_KEYS.USER_NAME);
        sessionStore.remove(STORAGE_KEYS.PARTNER_NAME);
        sessionStore.remove(STORAGE_KEYS.USER_ROLE);
        showToast('⏳ 초대코드의 유효시간(24시간)이 만료되었습니다. 새 방을 생성해주세요.');
        setUiState('VIEW_ONBOARDING');
        return;
      }

      setRoomData(room);

      // 0. 방 멤버 정보로부터 내 역할(CREATOR vs PARTNER) 동기화 및 닉네임/생년월일 동기화
      if (room.memberInfo) {
        const myUid = getOrCreateUserId();
        const myEntry = Object.entries(room.memberInfo).find(([uid, info]) => {
          return uid === myUid || (info.nickname && info.nickname.trim().toLowerCase() === userName.trim().toLowerCase());
        });
        if (myEntry) {
          const myInfo = myEntry[1];
          const role = myInfo.role;
          setUserRole(role);
          if (myInfo.nickname && myInfo.nickname !== userName) {
            setUserName(myInfo.nickname);
            sessionStore.set(STORAGE_KEYS.USER_NAME, myInfo.nickname);
          }
          if (myInfo.birthDate !== undefined) {
            setUserBirthDate(myInfo.birthDate || '');
            if (myInfo.birthDate) {
              sessionStore.set('warmth_active_user_birthdate', myInfo.birthDate);
            } else {
              sessionStore.remove('warmth_active_user_birthdate');
            }
          }
          try {
            sessionStore.set(STORAGE_KEYS.USER_ROLE, role);
            setExplicitUserId(myEntry[0]);
          } catch { }
        }

        // 상대방 정보 동기화 (상대방이 닉네임을 변경한 경우 자동 반영)
        const partnerEntry = Object.entries(room.memberInfo).find(([uid]) => uid !== myUid);
        if (partnerEntry && partnerEntry[1]?.nickname && partnerEntry[1].nickname !== partnerName) {
          setPartnerName(partnerEntry[1].nickname);
          sessionStore.set(STORAGE_KEYS.PARTNER_NAME, partnerEntry[1].nickname);
        }
      }

      // 0-1. 마지막 남은 사람(상대방이 이미 퇴장함) 여부 판별 (777777 심사위원/데모 방은 영구 면제)
      if (room.members && roomCode !== '777777') {
        const partnerLeft = Boolean(
          (room.lastDisconnection && room.lastDisconnection.leaverUid !== myUid) ||
          (room.members.length === 1 && room.members.includes(myUid))
        );
        setIsLastPersonRemaining(partnerLeft);
      } else {
        setIsLastPersonRemaining(false);
      }

      // 0-2. 내 Web Push 구독 정보 동기화 (VAPID 키 회전 시 구버전 구독 자동 재발급 및 최신화)
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        if (!hasInitialPushSyncedRef.current) {
          hasInitialPushSyncedRef.current = true;
          syncPushSubscription(roomCode);
        }
      }

      // 1. 방에 상대방이 보낸 새 노크가 있는지 실시간 감지 & E2EE 복호화
      if (room.latestKnock) {
        const rawKnock = room.latestKnock;
        const isFromPartner = rawKnock.senderUid !== myUid;

        // 최초 마운트 시에는 기존 노크 타임스탬프만 기억하고 중복 알림은 울리지 않음
        if (!handledKnockTimeRef.current) {
          handledKnockTimeRef.current = rawKnock.knockedAt;
        } else {
          const isNewKnock = rawKnock.knockedAt !== handledKnockTimeRef.current;
          const isRecent = Date.now() - new Date(rawKnock.knockedAt).getTime() < 10 * 60 * 1000;

          if (isFromPartner && isNewKnock && isRecent) {
            handledKnockTimeRef.current = rawKnock.knockedAt;
            soundEngine.playWindChimeKnock();
            const decryptedKnock = await decryptKnockData(roomCode, rawKnock, room.roomSalt);
            setReceivedKnock(decryptedKnock);
            setIsKnockModalOpen(true);
            const knockSender = decryptedKnock?.senderName || partnerName || '상대방';
            const knockMsg = decryptedKnock?.message || '똑똑, 교환일기 왔어요!';
            // 앱이 백그라운드이거나 다른 창 사용 중일 때만 로컬 시스템 알림 발송 (앱 복귀 직후 밀린 알림 폭탄 방지)
            const isAppNotFocused = typeof document !== 'undefined' && (document.hidden || !document.hasFocus());
            const shouldNotify = isAppNotFocused && !isResumingRef.current;
            if (shouldNotify) {
              sendLocalNotification('🔔 노크가 도착했습니다!', `${knockSender}: "${knockMsg}"`, 'warmth-knock');
            }
          }
        }
      } else if (!handledKnockTimeRef.current) {
        // 최초 마운트 시점에 노크가 없었음을 기록하여, 방의 '첫 번째 노크'도 정상 알림이 울리도록 처리
        handledKnockTimeRef.current = '__INITIAL_NONE__';
      }

      // 2. 방에 최신 일기(latestDiaryId)가 업데이트되었을 때 실시간 동기화 & E2EE 복호화
      if (room.latestDiaryId) {
        if (room.latestDiaryId !== handledDiaryIdRef.current || !diaryUnsubRef.current) {
          const prevHandledId = handledDiaryIdRef.current;
          handledDiaryIdRef.current = room.latestDiaryId;

          // 백그라운드/비포커스 상태에서 상대방의 새 일기 도착이 감지되면, 무거운 사진 복호화 전에 노크처럼 즉시(1ms) OS 알림 발송
          const isTurnForMe = room.currentTurn === userName || room.currentTurn === getOrCreateUserId();
          const isAppNotFocusedNow = typeof document !== 'undefined' && (document.hidden || !document.hasFocus());
          const shouldNotifyFast = isAppNotFocusedNow && !isResumingRef.current;
          if (
            isInitialDiarySyncDoneRef.current &&
            prevHandledId !== room.latestDiaryId &&
            isTurnForMe &&
            shouldNotifyFast &&
            notifiedDiaryArrivalIdRef.current !== room.latestDiaryId
          ) {
            notifiedDiaryArrivalIdRef.current = room.latestDiaryId;
            sendLocalNotification(
              '📬 새 편지가 도착했습니다!',
              `${partnerName || '상대방'} 님이 비밀 편지를 봉인하여 보냈습니다.`,
              `warmth-diary-${room.latestDiaryId}`
            );
          }

          if (diaryUnsubRef.current) {
            diaryUnsubRef.current();
            diaryUnsubRef.current = null;
          }

          diaryUnsubRef.current = subscribeDiary(roomCode, room.latestDiaryId, (latestDiary) => {
            const prev = currentDiaryRef.current;
            const isAppNotFocused = typeof document !== 'undefined' && (document.hidden || !document.hasFocus());
            const shouldNotify = isAppNotFocused && !isResumingRef.current;

            // 앱 최초 로드 시점(첫 동기화)에는 현재 상태만 저장하고 중복 알림은 발송하지 않음 (단, 빈방에서 도착한 '첫 편지'는 알림 발송)
            if (!prev && !isInitialDiarySyncDoneRef.current) {
              isInitialDiarySyncDoneRef.current = true;
              currentDiaryRef.current = latestDiary;
              setDiary(latestDiary);
              return;
            }
            isInitialDiarySyncDoneRef.current = true;

            const isWrittenByMe = isDiaryWrittenByMe(latestDiary, userName, myUid, partnerName);

            // 1) 내가 보낸 편지를 상대방이 개봉했을 때 실시간 감지 & 차임벨 & 축하 토스트
            if (
              prev &&
              prev.diaryId === latestDiary.diaryId &&
              !prev.isWaxBroken &&
              latestDiary.isWaxBroken &&
              isWrittenByMe
            ) {
              soundEngine.playWaxCrackSound();
              const toastMsg = `💌 ${partnerName} 님이 내가 보낸 편지의 실링 왁스를 개봉했습니다! 💖`;
              showToast(toastMsg);
              if (shouldNotify) {
                sendLocalNotification(
                  '💌 편지 개봉 알림',
                  `${partnerName} 님이 내가 보낸 편지의 실링 왁스를 개봉했습니다!`,
                  `warmth-unseal-${latestDiary.diaryId}`
                );
              }
            }

            // 2) 상대방이 작성한 새 편지가 실시간 도착했을 때 (방의 첫 번째 편지 포함)
            if (
              (!prev || prev.diaryId !== latestDiary.diaryId) &&
              !isWrittenByMe &&
              !latestDiary.isWaxBroken
            ) {
              soundEngine.playPaperRustle();
              const toastMsg = `📬 ${latestDiary.authorName} 님에게서 새 편지가 도착했습니다!`;
              showToast(toastMsg);
              if (shouldNotify && notifiedDiaryArrivalIdRef.current !== latestDiary.diaryId) {
                notifiedDiaryArrivalIdRef.current = latestDiary.diaryId;
                sendLocalNotification(
                  '📬 새 편지가 도착했습니다!',
                  `${latestDiary.authorName} 님이 비밀 편지를 봉인하여 보냈습니다.`,
                  `warmth-diary-${latestDiary.diaryId}`
                );
              }
              setUiState((p) => (p === 'VIEW_WAITING' || p === 'VIEW_EMPTY' || p === 'VIEW_OPENED_DIARY' || p === 'VIEW_WAX_READY' ? 'VIEW_HOME' : p));
            }

            // 3) 내가 쓴 편지에 상대방이 이모티콘 마음 반응(포스트잇)을 남겼거나 코멘트를 수정했을 때 실시간 감지
            if (
              prev &&
              prev.diaryId === latestDiary.diaryId &&
              latestDiary.reaction &&
              (prev.reaction?.emoji !== latestDiary.reaction.emoji ||
                (prev.reaction?.comment || '') !== (latestDiary.reaction.comment || '')) &&
              isWrittenByMe
            ) {
              soundEngine.playMissionPassChime();
              const reactor = latestDiary.reaction.reactorName || partnerName;
              const cleanComment = latestDiary.reaction.comment ? `: "${latestDiary.reaction.comment.trim()}"` : '';
              const toastMsg = `💌 ${reactor} 님이 편지에 ${latestDiary.reaction.emoji} 반응을 남겼습니다! ✨${cleanComment}`;
              showToast(toastMsg);
              if (shouldNotify) {
                sendLocalNotification(
                  '📌 포스트잇 마음 알림',
                  `${reactor} 님이 편지에 ${latestDiary.reaction.emoji} 포스트잇을 남겼어요${cleanComment}`,
                  `warmth-reaction-${latestDiary.diaryId}`
                );
              }
            }

            currentDiaryRef.current = latestDiary;
            setDiary(latestDiary);
          });
        }
      } else {
        if (diaryUnsubRef.current) {
          diaryUnsubRef.current();
          diaryUnsubRef.current = null;
        }
        handledDiaryIdRef.current = null;
        currentDiaryRef.current = null;
        isInitialDiarySyncDoneRef.current = true;
        setDiary(null);
      }

      // 3. 상대방이 일기장 연결을 해제(방 나가기)했을 때 실시간 감지 및 알림 (777777 심사위원 방은 영구 면제)
      if (room.lastDisconnection && roomCode !== '777777') {
        const disc = room.lastDisconnection;
        const isFromPartner = disc.leaverUid !== myUid;
        const isNewDisconnection = disc.disconnectedAt !== handledDisconnectionTimeRef.current;

        if (isFromPartner && isNewDisconnection) {
          handledDisconnectionTimeRef.current = disc.disconnectedAt;
          soundEngine.playWindChimeKnock();
          const leaver = disc.leaverNickname || partnerName || '상대방';
          setPartnerDisconnectedNickname(leaver);
          setIsPartnerDisconnectedModalOpen(true);
          showToast(`💔 ${leaver} 님이 일기장 연결을 해제했습니다.`);
          const isAppNotFocusedDisc = typeof document !== 'undefined' && (document.hidden || !document.hasFocus());
          const shouldNotify = isAppNotFocusedDisc && !isResumingRef.current;
          if (shouldNotify) {
            sendLocalNotification(
              '💔 일기장 연결 해제 알림',
              `${leaver} 님이 일기장 연결을 해제했습니다.`,
              `warmth-leave-${disc.disconnectedAt}`
            );
          }
        }
      }
    });

    return () => {
      unsubscribe();
      if (diaryUnsubRef.current) {
        diaryUnsubRef.current();
        diaryUnsubRef.current = null;
      }
    };
  }, [roomCode, isAuthReady, userName, partnerName, showToast, syncPushSubscription]);

  // 모바일 PWA 환경 백그라운드 복귀(잠금 해제, 앱 전환) 시 최신 방/일기 즉각 재검증
  useEffect(() => {
    if (!roomCode) return;

    const handleVisibilityOrFocus = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        try {
          const roomRef = doc(db, 'rooms', roomCode);
          const snap = await getDoc(roomRef);
          if (snap.exists()) {
            const freshRoom = snap.data() as RoomData;
            setRoomData(freshRoom);
            if (freshRoom.latestDiaryId) {
              const diaryRef = doc(db, 'rooms', roomCode, 'diaries', freshRoom.latestDiaryId);
              const dSnap = await getDoc(diaryRef);
              if (dSnap.exists()) {
                const rawDiary = dSnap.data() as DiaryData;
                const decrypted = await decryptDiaryData(roomCode, rawDiary, freshRoom.roomSalt);
                const prev = currentDiaryRef.current;

                // 화면 복귀 시점에 새로 도착한 편지가 발견되면 알림이 삼켜지지 않도록 효과음 및 토스트 표시
                const myUid = getOrCreateUserId();
                const isWrittenByMe = isDiaryWrittenByMe(decrypted, userName, myUid, partnerName);
                if (
                  isInitialDiarySyncDoneRef.current &&
                  (!prev || prev.diaryId !== decrypted.diaryId) &&
                  !isWrittenByMe &&
                  !decrypted.isWaxBroken
                ) {
                  soundEngine.playPaperRustle();
                  showToast(`📬 ${decrypted.authorName} 님에게서 새 편지가 도착했습니다!`);
                  setUiState((p) => (p === 'VIEW_WAITING' || p === 'VIEW_EMPTY' || p === 'VIEW_OPENED_DIARY' || p === 'VIEW_WAX_READY' ? 'VIEW_HOME' : p));
                }

                isInitialDiarySyncDoneRef.current = true;
                handledDiaryIdRef.current = freshRoom.latestDiaryId;
                currentDiaryRef.current = decrypted;
                setDiary(decrypted);
              }
            }
          }
        } catch (e) {
          console.warn('Visibility resume sync check failed:', e);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [roomCode, userName, partnerName, showToast]);

  // 0. 초대코드 매칭 완료 처리
  const handleMatched = async (code: string, me: string, partner: string, role?: 'CREATOR' | 'PARTNER') => {
    setRoomCode(code);
    setUserName(me);
    setPartnerName(partner);
    syncPushSubscription(code);
    void bindAuthUidToRoom(code, getOrCreateUserId());

    const detectedRole = role || (userRole === 'PARTNER' ? 'PARTNER' : 'CREATOR');
    setUserRole(detectedRole);

    // 세션 영구 보관 (PWA 재접속 시 자동 매칭 복구 & 탭 격리 보장)
    sessionStore.set(STORAGE_KEYS.ROOM_CODE, code);
    sessionStore.set(STORAGE_KEYS.USER_NAME, me);
    sessionStore.set(STORAGE_KEYS.PARTNER_NAME, partner);
    sessionStore.set(STORAGE_KEYS.USER_ROLE, detectedRole);

    // 방에 기존 일기 및 정보가 있는지 Firestore에서 즉시 확인
    try {
      const roomRef = doc(db, 'rooms', code);
      const snap = await getDoc(roomRef);
      if (snap.exists()) {
        const loadedRoom = snap.data() as RoomData;
        setRoomData(loadedRoom);
        if (loadedRoom.latestDiaryId) {
          const diaryRef = doc(db, 'rooms', code, 'diaries', loadedRoom.latestDiaryId);
          const diarySnap = await getDoc(diaryRef);
          if (diarySnap.exists()) {
            const rawDiary = diarySnap.data() as DiaryData;
            const decrypted = await decryptDiaryData(code, rawDiary, loadedRoom.roomSalt);
            setDiary(decrypted);
          }
        }
      }
    } catch (e) {
      console.warn('Check room on match:', e);
    }

    // 매칭 완료 후 메인 홈 화면(이어진 지 N일 차)으로 진입
    setUiState('VIEW_HOME');
    setIsWriteModalOpen(false);
    showToast(`🎉 ${partner} 님과 연결되었습니다! 둘만의 온기 홈에 오신 것을 환영합니다.`);
  };

  // Google 계정 로그인 상태 구독 및 리다이렉트 복귀 처리
  const handleMatchedRef = useRef(handleMatched);
  useEffect(() => {
    handleMatchedRef.current = handleMatched;
  });

  useEffect(() => {
    let active = true;
    const unsub = subscribeAuthUser((user) => {
      if (!active) return;
      setGoogleUser(isGoogleUser(user) ? user : null);
    });

    completeGoogleRedirectIfNeeded()
      .then(async (redirectUser) => {
        if (!active || !redirectUser || !isGoogleUser(redirectUser)) return;
        setGoogleUser(redirectUser);
        const savedRoom = sessionStore.get(STORAGE_KEYS.ROOM_CODE);
        if (savedRoom) {
          await bindAuthUidToRoom(savedRoom, getOrCreateUserId(), redirectUser);
          showToast(`✅ Google 계정(${redirectUser.email || '연결됨'})이 일기장에 연결되었습니다.`);
        } else {
          setIsGoogleAuthBusy(true);
          try {
            const found = await lookupMyRoomByGoogleAuth(redirectUser);
            if (!active) return;
            if (found.found && found.roomCode && found.memberUid) {
              setExplicitUserId(found.memberUid);
              await handleMatchedRef.current(
                found.roomCode,
                found.userName || '나',
                found.partnerName || '상대방',
                found.role
              );
            } else {
              showToast('연결된 일기장을 찾지 못했어요. 기존 방 코드로 한 번 입장한 뒤 설정에서 연결해 주세요.');
            }
          } finally {
            if (active) setIsGoogleAuthBusy(false);
          }
        }
      })
      .catch((err) => {
        console.warn('[auth] Google redirect completion failed:', err);
      });

    return () => {
      active = false;
      unsub();
    };
  }, [showToast]);

  // 로그인된 Google 계정이 있고 방에 입장해 있으면 자동으로 rooms/{roomCode}.authMap에 바인딩 유지
  useEffect(() => {
    if (!googleUser || !activeRoomCode || uiState === 'VIEW_ONBOARDING') return;
    void bindAuthUidToRoom(activeRoomCode, getOrCreateUserId(), googleUser);
  }, [googleUser, activeRoomCode, uiState]);

  const handleLinkGoogleAccount = async () => {
    if (isGoogleAuthBusy) return;
    setIsGoogleAuthBusy(true);
    try {
      const result = await signInWithGoogle();
      if (result.redirected) return; // 모바일/PWA 리다이렉트 진행 중
      if (result.cancelled) {
        showToast('Google 로그인이 취소되었습니다.');
        return;
      }
      if (!result.user) {
        showToast(result.error || 'Google 계정 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setGoogleUser(result.user);
      if (activeRoomCode) {
        await bindAuthUidToRoom(activeRoomCode, getOrCreateUserId(), result.user);
      }
      showToast(`✅ Google 계정(${result.user.email || '연결됨'})이 일기장에 연결되었습니다!`);
    } catch (err) {
      console.warn('[auth] Google link failed:', err);
      showToast('Google 계정 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setIsGoogleAuthBusy(false);
    }
  };

  const handleGoogleOnboardingLogin = async () => {
    if (isGoogleAuthBusy) return;
    setIsGoogleAuthBusy(true);
    try {
      let authedUser: User | null = googleUser && isGoogleUser(googleUser) ? googleUser : null;
      if (!authedUser) {
        const result = await signInWithGoogle();
        if (result.redirected) return; // 리다이렉트 진행 중
        if (result.cancelled) {
          showToast('Google 로그인이 취소되었습니다.');
          return;
        }
        if (!result.user) {
          showToast(result.error || 'Google 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.');
          return;
        }
        authedUser = result.user;
      }
      setGoogleUser(authedUser);
      const found = await lookupMyRoomByGoogleAuth(authedUser);
      if (found.found && found.roomCode && found.memberUid) {
        setExplicitUserId(found.memberUid);
        await handleMatched(
          found.roomCode,
          found.userName || '나',
          found.partnerName || '상대방',
          found.role
        );
      } else {
        showToast('아직 이 Google 계정에 연결된 일기장이 없습니다. 방 코드로 입장 후 설정에서 연결해 주세요.');
      }
    } catch (err) {
      console.warn('[auth] Google onboarding login failed:', err);
      showToast('Google 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setIsGoogleAuthBusy(false);
    }
  };

  const handleSignOutGoogle = async () => {
    if (isGoogleAuthBusy) return;
    setIsGoogleAuthBusy(true);
    try {
      await signOutGoogle();
      setGoogleUser(null);
      showToast('Google 계정 로그아웃되었습니다. 기존 일기장은 그대로 유지됩니다.');
    } catch {
      showToast('로그아웃 처리 중 오류가 발생했습니다.');
    } finally {
      setIsGoogleAuthBusy(false);
    }
  };

  const handleDismissGoogleBanner = () => {
    setShowGoogleLinkBanner(false);
    try {
      localStorage.setItem('warmth_google_banner_dismissed', '1');
    } catch {}
  };

  // 방 나가기 (1단계로 깔끔하게 처리)
  const handleLeaveRoom = () => {
    // 둘 중 마지막에 나가는 사람은 곧바로 방 코드 기억 경고 모달을 띄워 1단계로 안내
    if (isLastPersonRemaining) {
      setIsLastLeaverWarningOpen(true);
    } else {
      setIsLeaveConfirmOpen(true);
    }
  };

  // 1차 모달에서 '연결 해제하기'를 눌렀을 때
  const confirmLeaveRoom = () => {
    setIsLeaveConfirmOpen(false);
    executeLeaveRoom(false);
  };

  // 상대방이 먼저 방을 나가서 뜬 모달에서 '확인(시작 화면으로 이동)'을 눌렀을 때
  const handleAcknowledgePartnerDisconnect = () => {
    setIsPartnerDisconnectedModalOpen(false);
    executeLeaveRoom(false);
  };

  // 실제 방 나가기 및 세션 클리어 수행 (경쟁 상태 없이 1번에 즉각 퇴장)
  const executeLeaveRoom = async (withCopyNotice: boolean = false) => {
    isLeavingRef.current = true;
    setIsLeaveConfirmOpen(false);
    setIsLastLeaverWarningOpen(false);
    setIsPartnerDisconnectedModalOpen(false);

    const targetRoomCode = roomCode;

    // 즉시 로컬 세션 삭제 및 온보딩 화면으로 전환 (UI 즉각 반영)
    sessionStore.remove(STORAGE_KEYS.ROOM_CODE);
    sessionStore.remove(STORAGE_KEYS.USER_NAME);
    sessionStore.remove(STORAGE_KEYS.PARTNER_NAME);
    sessionStore.remove(STORAGE_KEYS.USER_ROLE);

    setDiary(null);
    setSelectedArchiveDiary(null);
    setRoomCode('');
    setIsLastPersonRemaining(false);
    setUiState('VIEW_ONBOARDING');

    if (withCopyNotice) {
      showToast('초대코드가 복사되었습니다. 일기장 연결이 해제되었습니다.');
    } else {
      showToast('일기장 연결이 해제되었습니다.');
    }

    // 백그라운드에서 Firestore 비동기 상태 갱신 및 상대방에게 백그라운드 푸시 전송 (777777 데모방은 보존)
    if (targetRoomCode && targetRoomCode !== '777777') {
      try {
        const myUid = getOrCreateUserId();

        // 상대방에게 백그라운드 Web Push 발송 (일기장 연결 해제 알림)
        try {
          const roomSnap = await getDoc(doc(db, 'rooms', targetRoomCode));
          if (roomSnap.exists()) {
            const freshRoom = roomSnap.data() as RoomData;
            const partner = getPartnerMemberInfo(freshRoom, myUid, userName);
            if (partner?.info?.pushSubscription) {
              await sendServerWebPush(
                partner.info.pushSubscription,
                '💔 일기장 연결 해제 알림',
                `${userName} 님이 일기장 연결을 해제했습니다.`,
                `warmth-leave-${Date.now()}`,
                targetRoomCode
              );
            }
          }
        } catch (pushErr) {
          console.warn('Disconnect background web push send failed:', pushErr);
        }

        await leaveRoomInFirestore(targetRoomCode, myUid, userName);
      } catch (e) {
        console.warn('Failed to leave room in firestore:', e);
      }
    }

    setTimeout(() => {
      isLeavingRef.current = false;
    }, 1000);
  };


  // 1. 미션 통과 처리 -> Firestore 동기화 & VIEW_WAX_READY
  const handlePassMission = async (submissionText: string, proof?: string) => {
    if (!diary) return;
    const updatedDiary: DiaryData = {
      ...diary,
      mission: {
        ...diary.mission,
        isPassed: true,
        submission: {
          text: submissionText,
          submittedAt: new Date().toISOString(),
        },
      },
    };
    currentDiaryRef.current = updatedDiary;
    setDiary(updatedDiary);
    setUiState('VIEW_WAX_READY');
    showToast('✨ 미션을 완료했습니다! 이제 실링 왁스를 3초 동안 눌러 봉인을 풀어보세요.');

    try {
      const targetRoomCode = activeRoomCode || roomCode;
      if (targetRoomCode) {
        if (emotionalRoom && proof) void confirmDiaryMission(targetRoomCode, diary.diaryId, proof).catch(() => {});
        await updateMissionInFirestore(targetRoomCode, diary.diaryId, submissionText);
      }
    } catch (e) {
      console.warn('Firestore update mission sync:', e);
    }
  };

  // 2. 3초 실링 왁스 해제 완료 -> Firestore 동기화 & VIEW_OPENED_DIARY
  const handleUnsealComplete = async () => {
    if (!diary) return;
    soundEngine.playPaperRustle();
    const unsealed: DiaryData = {
      ...diary,
      isWaxBroken: true,
      openedAt: new Date().toISOString(),
    };
    currentDiaryRef.current = unsealed;
    setDiary(unsealed);
    setSelectedArchiveDiary(null);
    setUiState('VIEW_OPENED_DIARY');
    forceScrollToTop(mainRef.current);
    showToast('📬 편지 봉인이 해제되었습니다. 정성스레 적은 편지를 읽어보세요.');

    try {
      const targetRoomCode = activeRoomCode || roomCode;
      if (targetRoomCode) {
        const reveal = await unsealDiaryInFirestore(targetRoomCode, diary.diaryId);
        if (emotionalRoom) void confirmDiaryOpening(targetRoomCode, diary.diaryId).catch(() => {});
        // 오늘의 질문: 이전에 봉인돼 있던 질문들이 함께 공개된 경우 안내
        if (reveal && reveal.carryOver.length > 0) {
          showToast(`🔓 ${getLiveCopy('ko').revealedWithCarry(reveal.carryOver.length)}`);
        }
      }

      // 작성자(상대방)에게 실링 왁스 개봉 알림 백그라운드 Web Push 발송
      try {
        const myUid = getOrCreateUserId();
        const roomSnap = targetRoomCode ? await getDoc(doc(db, 'rooms', targetRoomCode)) : null;
        if (roomSnap && roomSnap.exists()) {
          const freshRoom = roomSnap.data() as RoomData;
          const partner = getPartnerMemberInfo(freshRoom, myUid, userName);
          if (partner?.info?.pushSubscription) {
            await sendServerWebPush(
              partner.info.pushSubscription,
              '💌 편지 개봉 알림',
              `${userName} 님이 내가 보낸 편지의 실링 왁스를 개봉했습니다! 💖`,
              `warmth-unseal-${diary.diaryId}`,
              targetRoomCode || undefined
            );
          }
        }
      } catch (pushErr) {
        console.warn('Unseal web push send failed:', pushErr);
      }
    } catch (e) {
      console.warn('Firestore unseal sync:', e);
    }
  };

  // 3. 새 일기 작성 완료 -> Firestore 저장 & VIEW_WAITING (상대방 턴으로 전환)
  const handleSaveDiary = async (newDiaryPart: Partial<DiaryData>): Promise<boolean> => {
    const myUid = getOrCreateUserId();
    const nowIso = new Date().toISOString();
    
    // 이전 일기의 상태(포스트잇 reaction, isWaxBroken 등)가 절대 새 일기로 누출되지 않도록 명시적으로 격리 생성
    const updated: DiaryData = {
      diaryId: 'diary-' + Date.now(),
      authorId: myUid,
      authorName: userName,
      recipientId: diary?.authorId || 'partner',
      recipientName: partnerName,
      title: newDiaryPart.title || '',
      content: newDiaryPart.content || '',
      photos: newDiaryPart.photos || [],
      photoCaption: newDiaryPart.photoCaption || null,
      photoCaptions: newDiaryPart.photoCaptions || [],
      waxColor: newDiaryPart.waxColor || (diary?.waxColor || '#6B1724'),
      paperTheme: newDiaryPart.paperTheme || (diary?.paperTheme || 'IVORY'),
      createdAt: newDiaryPart.createdAt || nowIso,
      mission: newDiaryPart.mission || INITIAL_DIARY.mission,
      isWaxBroken: false,
      openedAt: null,
      warmthScore: newDiaryPart.warmthScore ?? null,
      stamp: newDiaryPart.stamp ?? null,
      reaction: null, // 새 일기는 항상 포스트잇 반응이 없는 깨끗한 상태로 시작
    };

    const targetRoomCode = activeRoomCode || roomCode;
    if (!targetRoomCode) {
      showToast('⚠️ 방 정보를 찾을 수 없습니다. 새로고침 후 다시 시도해주세요.');
      return false;
    }

    try {
      // 1. Firestore에 먼저 안전하게 저장 및 턴 검증
      await saveDiaryToFirestore(targetRoomCode, updated);

      // 상대방에게 백그라운드 Web Push 발송 (앱이 꺼져 있어도 OS 잠금 화면에 알림 표시)
      try {
        const roomSnap = await getDoc(doc(db, 'rooms', targetRoomCode));
        if (roomSnap.exists()) {
          const freshRoom = roomSnap.data() as RoomData;
          const partner = getPartnerMemberInfo(freshRoom, myUid, userName);
          if (partner?.info?.pushSubscription) {
            await sendServerWebPush(
              partner.info.pushSubscription,
              '📬 새 편지가 도착했습니다!',
              `${userName} 님이 비밀 편지를 봉인하여 보냈습니다.`,
              `warmth-diary-${updated.diaryId}`,
              targetRoomCode
            );
          }
        }
      } catch (pushErr) {
        console.warn('Diary background web push send failed:', pushErr);
      }

      // 2. 저장이 성공했을 때만 로컬 상태 및 UI 턴 전환
      currentDiaryRef.current = updated;
      sessionStore.set(`warmth_last_written_${targetRoomCode}_${userName}`, updated.createdAt || nowIso);
      setDiary(updated);
      setUiState('VIEW_WAITING');
      showToast(`📮 편지가 왁스로 단단히 봉인되어 ${partnerName} 님에게 전달되었습니다!`);
      return true;
    } catch (e: unknown) {
      console.warn('Firestore save diary sync:', e);
      const errMsg = e instanceof Error ? e.message : '알 수 없는 오류';
      if (errMsg.includes('턴') || errMsg.includes('전송')) {
        showToast('⚠️ 현재 상대방의 작성 턴이거나 이미 상대방의 새 편지가 도착하여 전송되지 않았습니다.');
      } else {
        showToast(`⚠️ 편지 전송에 실패했습니다: ${errMsg}`);
      }
      return false;
    }
  };


  // 3-2. 상대방의 일기에 이모티콘 및 포스트잇 마음 반응 등록 / 수정 / 삭제 처리
  const handleUpdateDiaryReaction = async (
    diaryId: string,
    reaction: DiaryReaction | null,
    diaryTitle?: string
  ) => {
    if (diary && diary.diaryId === diaryId) {
      const updated = { ...diary, reaction };
      setDiary(updated);
      currentDiaryRef.current = updated;
    }
    if (selectedArchiveDiary && selectedArchiveDiary.diaryId === diaryId) {
      setSelectedArchiveDiary((prev) => (prev ? { ...prev, reaction } : null));
    }
    if (reaction) {
      showToast(`💌 편지에 ${reaction.emoji} 포스트잇으로 마음을 남겼습니다.`);

      // 상대방에게 백그라운드 Web Push 발송 (앱이 꺼져 있어도 OS 잠금 화면에 알림 표시)
      if (activeRoomCode) {
        try {
          const myUid = getOrCreateUserId();
          const roomSnap = await getDoc(doc(db, 'rooms', activeRoomCode));
          if (roomSnap.exists()) {
            const freshRoom = roomSnap.data() as RoomData;
            const partner = getPartnerMemberInfo(freshRoom, myUid, userName);

            if (partner?.info?.pushSubscription) {
              const trimmedTitle = (diaryTitle || '').trim();
              const targetTitle = trimmedTitle ? `「${trimmedTitle}」 ` : '';
              const cleanComment = reaction.comment ? reaction.comment.trim().replace(/\s+/g, ' ') : '';
              const commentPreview = cleanComment ? `: "${cleanComment}"` : '';
              await sendServerWebPush(
                partner.info.pushSubscription,
                '📌 포스트잇 마음 알림',
                `${userName} 님이 ${targetTitle}편지에 ${reaction.emoji} 포스트잇을 남겼어요${commentPreview}`,
                `warmth-reaction-${diaryId}`,
                activeRoomCode
              );
            }
          }
        } catch (pushErr) {
          console.warn('Post-it reaction web push send error:', pushErr);
        }
      }
    } else {
      showToast('포스트잇 마음 반응이 삭제되었습니다.');
    }
  };

  // 4. 노크 보내기 처리 (Firestore에 기록하여 상대방에게 실시간 인앱 노크 전송)
  const handleSendKnock = async (message: string) => {
    const cleanMessage = message.trim() || '오늘의 일기를 기다리고 있어요 ✉️';
    const targetRoomCode = activeRoomCode || roomCode;
    if (!targetRoomCode) return;
    try {
      await sendKnockInFirestore(targetRoomCode, userName, cleanMessage);
      showToast(`🔔 ${partnerName} 님에게 은은한 노크를 전했습니다.`);

      // 상대방에게 백그라운드 Web Push 발송 (앱이 꺼져 있어도 OS 잠금 화면에 알림 표시)
      try {
        const myUid = getOrCreateUserId();
        const roomSnap = await getDoc(doc(db, 'rooms', targetRoomCode));
        if (roomSnap.exists()) {
          const freshRoom = roomSnap.data() as RoomData;
          const partner = getPartnerMemberInfo(freshRoom, myUid, userName);
          if (partner?.info?.pushSubscription) {
            await sendServerWebPush(
              partner.info.pushSubscription,
              `🔔 ${userName} 님의 노크가 도착했습니다!`,
              cleanMessage,
              `warmth-knock-${Date.now()}`,
              targetRoomCode
            );
          }
        }
      } catch (pushErr) {
        console.warn('Knock web push send failed:', pushErr);
      }
    } catch (e) {
      console.warn('Firestore knock sync:', e);
      showToast(`🔔 ${partnerName} 님에게 은은한 노크를 전했습니다.`);
    }
  };

  // 내 프로필 (이름, 생년월일) 저장 및 Firestore & 로컬 실시간 동기화
  const handleSaveProfile = async (newName: string, newBirthDate: string) => {
    const trimmedName = newName.trim();
    const oldName = userName;
    const myUid = getOrCreateUserId();

    setUserName(trimmedName);
    setUserBirthDate(newBirthDate);
    sessionStore.set(STORAGE_KEYS.USER_NAME, trimmedName);
    if (newBirthDate) {
      sessionStore.set('warmth_active_user_birthdate', newBirthDate);
    } else {
      sessionStore.remove('warmth_active_user_birthdate');
    }

    // 현재 열려 있거나 메모리에 올라와 있는 최신 편지의 작성자명/수신자명도 즉시 동기화 (닉네임 변경 직후 내 편지가 상대 편지로 오판되는 현상 방지)
    setDiary((prev) => {
      if (!prev) return prev;
      const isMine = isDiaryWrittenByMe(prev, oldName, myUid, partnerName);
      const nextDiary: DiaryData = {
        ...prev,
        authorName: isMine ? trimmedName : prev.authorName,
        recipientName: !isMine && prev.recipientName === oldName ? trimmedName : prev.recipientName,
      };
      currentDiaryRef.current = nextDiary;
      return nextDiary;
    });

    setSelectedArchiveDiary((prev) => {
      if (!prev) return prev;
      const isMine = isDiaryWrittenByMe(prev, oldName, myUid, partnerName);
      return {
        ...prev,
        authorName: isMine ? trimmedName : prev.authorName,
        recipientName: !isMine && prev.recipientName === oldName ? trimmedName : prev.recipientName,
      };
    });

    const targetRoomCode = roomCode || activeRoomCode;
    if (targetRoomCode) {
      try {
        await updateUserProfileInFirestore(targetRoomCode, myUid, trimmedName, newBirthDate, oldName);
      } catch (err) {
        console.error('Failed to update profile in Firestore:', err);
      }
    }
    showToast(`내 프로필이 '${trimmedName}'(으)로 변경되었습니다. ✨`);
  };

  if (!isMounted) {
    return (
      <div className="fixed inset-0 z-[100] min-h-screen min-h-dvh flex flex-col items-center justify-between bg-[#FDFBF7] text-[#2C2A29] pt-[max(env(safe-area-inset-top,0px),2.5rem)] pb-[max(env(safe-area-inset-bottom,0px),2.5rem)] px-6 select-none">
        <div className="w-full h-8" />
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="relative">
            <WinterSeal>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon-512.png"
                alt="온기"
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-[24px] sm:rounded-[28px] object-cover shadow-xl shadow-stone-900/15 border border-[#E6DDD0]/80"
              />
            </WinterSeal>
          </div>
          <div className="space-y-1.5 pt-1">
            <h1 className="font-serif-warm font-bold text-3xl sm:text-4xl text-stone-900 tracking-wider">
              온기
            </h1>
            <p className="font-serif-warm text-xs sm:text-sm text-stone-400 tracking-[0.3em] uppercase">
              W A R M T H
            </p>
          </div>
        </div>
        <div className="text-center">
          <p className="font-serif-warm text-xs text-stone-400/90 tracking-widest">
            둘만의 다정한 아날로그 교환일기
          </p>
        </div>
      </div>
    );
  }

  // 홈 화면 복귀 공통 헬퍼 (서재 열람 임시 상태 초기화)
  const handleGoHome = () => {
    setSelectedArchiveDiary(null);
    setUiState('VIEW_HOME');
    forceScrollToTop(mainRef.current);
  };

  // 둘만의 서재 뷰 전환 헬퍼 (상단바 고정 인라인 뷰 모드)
  // 편지 속 '서재 문답집에서 보기' → 서재의 오늘의 질문 영역에서 해당 날짜를 펼친다
  const handleOpenQuestionArchive = (dateKey: string) => {
    setArchiveInitialTab(undefined);
    setArchiveInitialMonth(undefined);
    setArchiveInitialSection('QUESTION');
    setArchiveQuestionFocus(dateKey);
    setSelectedArchiveDiary(null);
    setUiState('VIEW_ARCHIVE');
    forceScrollToTop(mainRef.current);
  };

  const handleOpenArchive = (tab?: 'LIST' | 'REPORT' | 'HIGHLIGHTS', month?: string) => {
    setArchiveInitialTab(tab);
    setArchiveInitialMonth(month);
    setArchiveInitialSection(undefined);
    setArchiveQuestionFocus(null);
    setUiState('VIEW_ARCHIVE');
    forceScrollToTop(mainRef.current);
  };

  return (
    <div className="h-screen h-dvh max-h-dvh flex flex-col overflow-hidden bg-[#FAF7F2] text-[#2C2A29] selection:bg-[#6B1724]/20 selection:text-[#6B1724]">
      {/* 앱 시작 시 온기 감성 스플래시 화면 (자연스러운 단일 페이드아웃) */}
      <AnimatePresence>
        {showSplash && (
          <motion.div
            key="warmth-splash"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: 'easeInOut' }}
            className="fixed inset-0 z-[100] flex flex-col items-center justify-between bg-[#FDFBF7] text-[#2C2A29] pt-[max(env(safe-area-inset-top,0px),2.5rem)] pb-[max(env(safe-area-inset-bottom,0px),2.5rem)] px-6 select-none pointer-events-none"
          >
            <div className="w-full h-8" />
            <div className="flex flex-col items-center text-center space-y-4">
              <div className="relative">
                <WinterSeal>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/icon-512.png"
                    alt="온기"
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-[24px] sm:rounded-[28px] object-cover shadow-xl shadow-stone-900/15 border border-[#E6DDD0]/80"
                  />
                </WinterSeal>
              </div>
              <div className="space-y-1.5 pt-1">
                <h1 className="font-serif-warm font-bold text-3xl sm:text-4xl text-stone-900 tracking-wider">
                  온기
                </h1>
                <p className="font-serif-warm text-xs sm:text-sm text-stone-400 tracking-[0.3em] uppercase">
                  W A R M T H
                </p>
              </div>
            </div>
            <div className="text-center">
              <p className="font-serif-warm text-xs text-stone-400/90 tracking-widest">
                둘만의 다정한 아날로그 교환일기
              </p>
            </div>
            <WinterSplash roomCode={activeRoomCode} />
          </motion.div>
        )}
      </AnimatePresence>
      {/* 서재 상단 바 (정식 상용 헤더) */}
      <RoomHeader
        currentState={uiState}
        onOpenWriteModal={handleOpenWriteModal}
        onOpenArchive={() => handleOpenArchive()}
        onLeaveRoom={handleLeaveRoom}
        onGoHome={handleGoHome}
        onOpenMemoryJar={() => {
          setUiState('VIEW_MEMORY_JAR');
          forceScrollToTop(mainRef.current);
        }}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        onOpenSettings={() => {
          setUiState('VIEW_SETTINGS');
          forceScrollToTop(mainRef.current);
        }}
        roomCode={activeRoomCode}
        userName={userName}
        partnerName={partnerName}
        isMyTurn={isMyTurn}
        isTodayDiaryWritten={hasMyQuotaBeenUsedToday}
        countdownFormatted={countdown.formatted}
      />

      {/* 겨울: 홈 카드 위의 눈 (카드와 분리된 장식 레이어) */}
      <WinterHome mainRef={mainRef} roomCode={activeRoomCode} active={uiState === 'VIEW_HOME' && Boolean(activeRoomCode)} />

      {/* 메인 뷰 컨테이너 (상단바 고정 및 내부 독립 스크롤) */}
      <main
        ref={mainRef}
        className={`flex-1 w-full flex flex-col items-center justify-start p-2 sm:p-4 pb-[max(env(safe-area-inset-bottom,0px),1.5rem)] relative overflow-y-auto overscroll-y-contain ${
          uiState === 'VIEW_MEMORY_JAR' ? '!p-0 !pb-0 overflow-hidden w-full h-full' : ''
        }`}
      >
        {/* 토스트 알림 (iOS 홈 바 위로 안전 배치 및 부드러운 페이드 인/아웃 애니메이션) */}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.95 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] z-[120] px-4.5 py-2.5 rounded-full bg-stone-900/90 text-amber-100 text-xs sm:text-sm font-sans-ui shadow-2xl backdrop-blur-md border border-amber-900/40 max-w-[90vw] text-center pointer-events-none"
            >
              {toastMessage}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 웹 앱 알림 권한 유도 배너 (권한이 아직 'default'일 때 노출) */}
        {showNotifPromptBanner && uiState !== 'VIEW_ONBOARDING' && uiState !== 'VIEW_MEMORY_JAR' && (
          <div className="w-full max-w-sm sm:max-w-md mx-auto mb-3 px-3.5 py-2.5 rounded-xl bg-[#FAF5EC] border border-[#E8DFC8] shadow-sm flex items-center justify-between gap-2.5 text-xs text-stone-700 z-10 transition-all">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-base flex-shrink-0">🔔</span>
              <span className="truncate text-[12px] sm:text-[13px] font-sans-ui text-stone-700">
                새 편지와 개봉 소식을 알림으로 받으시겠어요?
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={handleEnableNotificationsFromBanner}
                className="px-2.5 py-1 rounded-md bg-[#6B1724] hover:bg-[#831F2E] text-white text-[11px] font-medium transition-colors shadow-xs active:scale-95"
              >
                알림 켜기
              </button>
              <button
                onClick={handleDismissNotifBanner}
                className="p-1 text-stone-400 hover:text-stone-600 transition-colors text-[13px]"
                aria-label="닫기"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Google 계정 연결 유도 배너 (세션 복원 완료 후, 홈 화면에서 아직 Google 미연결 시 1줄 안내) */}
        {isAuthReady && showGoogleLinkBanner && !googleUser && uiState === 'VIEW_HOME' && activeRoomCode && activeRoomCode !== '777777' && (
          <div className="w-full max-w-sm sm:max-w-md mx-auto mb-3 px-3.5 py-2.5 rounded-xl bg-[#FAF5EC] border border-[#E8DFC8] shadow-sm flex items-center justify-between gap-2.5 text-xs text-stone-700 z-10 transition-all">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-base flex-shrink-0">🔐</span>
              <span className="truncate text-[12px] sm:text-[13px] font-sans-ui text-stone-700">
                Google 연결로 일기장을 안전하게 보호하세요
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={handleLinkGoogleAccount}
                disabled={isGoogleAuthBusy}
                className="px-2.5 py-1 rounded-md bg-[#6B1724] hover:bg-[#831F2E] text-white text-[11px] font-medium transition-colors shadow-xs active:scale-95 disabled:opacity-50"
              >
                {isGoogleAuthBusy ? '연결 중...' : 'Google 연결'}
              </button>
              <button
                onClick={handleDismissGoogleBanner}
                className="p-1 text-stone-400 hover:text-stone-600 transition-colors text-[13px]"
                aria-label="닫기"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* 0. VIEW_ONBOARDING: 방 생성(6자리 코드 발급) 및 1:1 초대코드 매칭 */}
          {uiState === 'VIEW_ONBOARDING' && (
            <OnboardingView
              key="view-onboarding"
              onMatched={handleMatched}
              googleEmail={googleUser?.email ?? null}
              isGoogleLoading={isGoogleAuthBusy}
              onGoogleLogin={handleGoogleOnboardingLogin}
            />
          )}

          {/* 1. VIEW_HOME: 우리가 온기로 이어진 지 N일 차 커플 메인 홈 화면 */}
          {uiState === 'VIEW_HOME' && (
            <HomeView
              key="view-home"
              partnerName={partnerName}
              userName={userName}
              roomCode={activeRoomCode}
              roomData={roomData}
              diary={diary}
              isMyTurn={isMyTurn}
              hasMyQuotaBeenUsedToday={hasMyQuotaBeenUsedToday}
              userRole={userRole}
              userBirthDate={userBirthDate}
              onOpenWriteModal={handleOpenWriteModal}
              onOpenArchive={() => handleOpenArchive()}
              onOpenMonthlyRecap={(monthKey) => handleOpenArchive('REPORT', monthKey)}
              dailyDiscoverySlot={activeRoomCode ? (
                <>
                  <DailyQuestionHomeCard
                    roomCode={activeRoomCode}
                    roomData={roomData}
                    userName={userName}
                    onToast={showToast}
                  />
                  <GratitudeHome roomCode={activeRoomCode} roomData={roomData} userName={userName} onToast={showToast} />
                </>
              ) : null}
              onSendKnock={handleSendKnock}
              onOpenSealedLetter={() => {
                if (!diary) return;
                setSelectedArchiveDiary(null);
                setUiState(diary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
                forceScrollToTop(mainRef.current);
              }}
              onOpenDiary={() => {
                if (!diary) return;
                const myUid = getOrCreateUserId();
                const isMine = isDiaryWrittenByMe(diary, userName, myUid, partnerName);
                setSelectedArchiveDiary(null);
                if (!isMine && !diary.isWaxBroken) {
                  setUiState(diary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
                  forceScrollToTop(mainRef.current);
                  return;
                }
                setUiState('VIEW_OPENED_DIARY');
                forceScrollToTop(mainRef.current);
              }}
            />
          )}

          {/* 2. VIEW_EMPTY: 초기 상태 - 방 화면(책상) */}
          {uiState === 'VIEW_EMPTY' && (
            <EmptyDeskView
              key="view-empty"
              partnerName={partnerName}
              userName={userName}
              onOpenWriteModal={handleOpenWriteModal}
              onSendKnock={() => handleSendKnock('첫 번째 편지를 기다리고 있어요 ✉️')}
              roomCode={roomCode}
              isMyTurn={isMyTurn}
              userRole={userRole}
            />
          )}

          {/* 3. VIEW_WAITING: 내가 작성 후 상대방 턴 진행 중 (답장 대기) */}
          {uiState === 'VIEW_WAITING' && (
            <WaitingLetter
              key="view-waiting"
              partnerName={partnerName}
              onSendKnock={handleSendKnock}
              onGoHome={handleGoHome}
            />
          )}

          {/* 4. VIEW_SEALED_LETTER & VIEW_WAX_READY: 봉인된 편지 및 미션 클리어 후 3초 실링 왁스 롱프레스 개봉 */}
          {(uiState === 'VIEW_SEALED_LETTER' || uiState === 'VIEW_WAX_READY') && (
            diary ? (
              <Envelope
                key="view-envelope"
                diary={diary}
                isLocked={!diary.mission?.isPassed}
                onOpenMission={() => setIsMissionModalOpen(true)}
                onUnsealComplete={handleUnsealComplete}
                onGoHome={handleGoHome}
              />
            ) : (
              <EmptyDeskView
                key="view-envelope-empty"
                partnerName={partnerName}
                userName={userName}
                onOpenWriteModal={handleOpenWriteModal}
                onSendKnock={() => handleSendKnock('첫 번째 편지를 기다리고 있어요 ✉️')}
                roomCode={roomCode}
                isMyTurn={isMyTurn}
                userRole={userRole}
              />
            )
          )}

          {/* 6. VIEW_OPENED_DIARY: 왁스 개봉 완료, 일기 본문 열람 (서재에서 선택한 특정 일기 우선 표시, 미개봉 상대 편지 원천 차단) */}
          {uiState === 'VIEW_OPENED_DIARY' && (() => {
            const targetDiary = selectedArchiveDiary || diary;
            if (!targetDiary) {
              return (
                <EmptyDeskView
                  key="view-opened-empty"
                  partnerName={partnerName}
                  userName={userName}
                  onOpenWriteModal={handleOpenWriteModal}
                  onSendKnock={() => handleSendKnock('첫 번째 교환일기장을 기다리고 있어요 ✉️')}
                  roomCode={activeRoomCode}
                  isMyTurn={isMyTurn}
                  userRole={userRole}
                />
              );
            }
            const myUid = getOrCreateUserId();
            const isUnopenedPartnerLetter =
              !isDiaryWrittenByMe(targetDiary, userName, myUid, partnerName) && !targetDiary.isWaxBroken;
            if (isUnopenedPartnerLetter) {
              return (
                <Envelope
                  key={`view-envelope-guard-${targetDiary.diaryId}`}
                  diary={targetDiary}
                  isLocked={!targetDiary.mission?.isPassed}
                  onOpenMission={() => setIsMissionModalOpen(true)}
                  onUnsealComplete={handleUnsealComplete}
                  onGoHome={handleGoHome}
                />
              );
            }
            return (
              <OpenedLetter
                key={selectedArchiveDiary ? `view-opened-${selectedArchiveDiary.diaryId || selectedArchiveDiary.createdAt || 'archive'}` : `view-opened-${targetDiary.diaryId || targetDiary.createdAt || 'latest'}`}
                diary={targetDiary}
                onWriteReply={handleOpenWriteModal}
                onResetView={() => {
                  if (selectedArchiveDiary) {
                    setSelectedArchiveDiary(null);
                    setUiState(diaryReturnView);
                    forceScrollToTop(mainRef.current);
                  } else {
                    handleGoHome();
                  }
                }}
                userName={userName}
                partnerName={partnerName}
                canWriteReply={isMyTurn && !hasMyQuotaBeenUsedToday}
                roomCode={activeRoomCode}
                onUpdateDiaryReaction={handleUpdateDiaryReaction}
                onBlockPartner={handleLeaveRoom}
                afterLetterSlot={activeRoomCode ? (
                  <DailyQuestionLetterSection
                    roomCode={activeRoomCode}
                    roomData={roomData}
                    userName={userName}
                    diary={targetDiary}
                    onOpenArchive={handleOpenQuestionArchive}
                  />
                ) : null}
              />
            );
          })()}

          {/* 7. VIEW_MEMORY_JAR: 3D 온기 유리병 & 실링 왁스 뷰 */}
          {uiState === 'VIEW_MEMORY_JAR' && (
            <MemoryCollectionLive
              key="view-memory-collection"
              roomCode={activeRoomCode}
              roomData={roomData}
              userName={userName}
              partnerName={partnerName}
              onToast={showToast}
              renderJar={(jarSlot) => (
                <MemoryJarView
                  key="view-memory-jar"
                  {...jarSlot}
                  roomCode={activeRoomCode}
                  currentUserName={userName}
                  partnerName={partnerName}
                  onGoHome={handleGoHome}
                  onSelectDiary={(selectedDiary) => {
                    const myUid = getOrCreateUserId();
                    const isMine = isDiaryWrittenByMe(selectedDiary, userName, myUid, partnerName);
                    if (!isMine && !selectedDiary.isWaxBroken) {
                      setSelectedArchiveDiary(null);
                      if (!diary || diary.diaryId !== selectedDiary.diaryId) {
                        currentDiaryRef.current = selectedDiary;
                        setDiary(selectedDiary);
                      }
                      setUiState(selectedDiary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
                      forceScrollToTop(mainRef.current);
                      showToast('🔒 아직 개봉하지 않은 편지입니다. 관문을 풀고 실링 왁스를 녹여주세요!');
                      return;
                    }
                    setDiaryReturnView('VIEW_MEMORY_JAR');
                    setSelectedArchiveDiary(selectedDiary);
                    setUiState('VIEW_OPENED_DIARY');
                    forceScrollToTop(mainRef.current);
                    showToast(`📖 ${selectedDiary.authorName} 님의 '${selectedDiary.title}' 일기를 펼쳤습니다.`);
                  }}
                />
              )}
            />
          )}

          {/* 8. VIEW_ARCHIVE: 둘만의 서재 (상단바 고정 인라인 뷰) */}
          {uiState === 'VIEW_ARCHIVE' && (
            <ArchiveModal
              key="view-archive"
              isOpen={true}
              isInlineView={true}
              onClose={handleGoHome}
              roomCode={activeRoomCode}
              currentUserName={userName}
              partnerName={partnerName}
              initialTab={archiveInitialTab}
              initialReportMonth={archiveInitialMonth}
              initialSection={archiveInitialSection}
              onSectionChange={(next) => {
                setArchiveInitialSection(next);
                setArchiveQuestionFocus(null);
              }}
              renderQuestionArchive={activeRoomCode && DAILY_QUESTION_ENABLED ? ({ openDiaryById }) => (
                <DailyQuestionLibrary
                  roomCode={activeRoomCode}
                  roomData={roomData}
                  userName={userName}
                  focusDateKey={archiveQuestionFocus}
                  onOpenDiary={(diaryId) => {
                    // 문답집 → 일기 → 뒤로가기 시 문답집으로 돌아오도록 구분 탭 유지
                    setArchiveInitialSection('QUESTION');
                    setArchiveQuestionFocus(null);
                    openDiaryById(diaryId);
                  }}
                />
              ) : undefined}
              renderGratitudeArchive={activeRoomCode && WEEKLY_GRATITUDE_ENABLED ? () => (
                <GratitudeLibrary roomCode={activeRoomCode} roomData={roomData} userName={userName} onToast={showToast} />
              ) : undefined}
              onSelectDiary={(selectedDiary) => {
                const myUid = getOrCreateUserId();
                const isMine = isDiaryWrittenByMe(selectedDiary, userName, myUid, partnerName);
                if (!isMine && !selectedDiary.isWaxBroken) {
                  setSelectedArchiveDiary(null);
                  if (!diary || diary.diaryId !== selectedDiary.diaryId) {
                    currentDiaryRef.current = selectedDiary;
                    setDiary(selectedDiary);
                  }
                  setUiState(selectedDiary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
                  forceScrollToTop(mainRef.current);
                  showToast('🔒 아직 개봉하지 않은 편지입니다. 관문을 풀고 실링 왁스를 녹여주세요!');
                  return;
                }
                setDiaryReturnView('VIEW_ARCHIVE');
                setSelectedArchiveDiary(selectedDiary);
                setUiState('VIEW_OPENED_DIARY');
                forceScrollToTop(mainRef.current);
                showToast(`📖 ${selectedDiary.authorName} 님의 '${selectedDiary.title}' 일기를 서재에서 펼쳤습니다.`);
              }}
              onOpenSealedLetter={() => {
                if (!diary) return;
                setSelectedArchiveDiary(null);
                setUiState(diary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
                forceScrollToTop(mainRef.current);
              }}
            />
          )}

          {/* 9. VIEW_SETTINGS: 설정 탭 (상단바 고정 인라인 뷰) */}
          {uiState === 'VIEW_SETTINGS' && (
            <SettingsView
              key="view-settings"
              onClose={handleGoHome}
              onOpenProfile={() => setIsProfileModalOpen(true)}
              onLeaveRoom={handleLeaveRoom}
              roomCode={activeRoomCode}
              userName={userName}
              googleEmail={googleUser?.email ?? null}
              isGoogleLinking={isGoogleAuthBusy}
              onLinkGoogle={handleLinkGoogleAccount}
              onSignOutGoogle={handleSignOutGoogle}
              extraSection={activeRoomCode ? (
                <>
                  {emotionalRoom && process.env.NEXT_PUBLIC_COMPLEX_EMOTION_ORBS === 'true' && <EmotionalAnalysisSettings room={activeRoomCode} />}
                  <DailyQuestionSettings
                    roomCode={activeRoomCode}
                    roomData={roomData}
                    userName={userName}
                    onToast={showToast}
                  />
                  <GratitudeSettings roomCode={activeRoomCode} roomData={roomData} userName={userName} onToast={showToast} />
                  <WeatherRegionSettings roomCode={activeRoomCode} onToast={showToast} />
                </>
              ) : null}
            />
          )}

          {/* 10. VIEW_WRITE: 새 편지 작성 (상단바 고정 인라인 뷰) */}
          {uiState === 'VIEW_WRITE' && (
            <WriteDiaryModal
              key="view-write"
              isOpen={true}
              isInlineView={true}
              onClose={() => {
                setWriteModalInitialTitle(undefined);
                handleGoHome();
              }}
              onSaveDiary={handleSaveDiary}
              currentUserName={userName}
              partnerName={partnerName}
              roomCode={activeRoomCode}
              fallbackPreviousDiary={diary}
              initialTitle={writeModalInitialTitle}
            />
          )}

        </AnimatePresence>

        {/* 푸터 (스크롤 맨 아래로 내렸을 때만 자연스럽게 노출 - 하단 고정 바 아님, 왁스 병/서재/설정/작성 탭에서는 비표시) */}
        {uiState !== 'VIEW_MEMORY_JAR' && uiState !== 'VIEW_ARCHIVE' && uiState !== 'VIEW_SETTINGS' && uiState !== 'VIEW_WRITE' && (
          <footer className="w-full mt-10 pt-6 pb-2 text-center text-[10px] sm:text-[11px] text-stone-400 font-serif-warm border-t border-[#EAE1D5]/40 flex flex-col items-center gap-1 select-none">
            <p>온기 (Warmth) · 하루걸러 띄우는 우리 둘만의 아날로그 비밀 교환일기</p>
            <p className="text-[10px] text-stone-400/90 font-sans-ui flex items-center justify-center gap-2 flex-wrap">
              <span>제작자 문의:</span>
              <a
                href="mailto:yjh020701@gmail.com"
                className="text-stone-500 hover:text-stone-800 underline underline-offset-2 transition-colors font-mono"
              >
                yjh020701@gmail.com
              </a>
              <span>·</span>
              <a
                href="/privacy"
                className="text-stone-500 hover:text-stone-800 underline underline-offset-2 transition-colors font-semibold"
              >
                개인정보 처리방침 (Privacy Policy)
              </a>
            </p>
          </footer>
        )}
      </main>

      {/* 실시간 인앱 노크 도착 알림 팝업 모달 */}
      <KnockNotificationModal
        isOpen={isKnockModalOpen}
        knock={receivedKnock}
        onClose={() => setIsKnockModalOpen(false)}
        onWriteDiary={() => handleOpenWriteModal()}
      />

      {/* 미션 수행 팝업 모달 */}
      <MissionModal
        isOpen={isMissionModalOpen}
        onClose={() => setIsMissionModalOpen(false)}
        mission={diary?.mission || INITIAL_DIARY.mission}
        onPassMission={handlePassMission}
        diaryId={diary?.diaryId}
        diaryPhoto={diary?.photos && diary.photos.length > 0 ? diary.photos[0] : undefined}
        partnerName={partnerName}
      />

      {/* 일기 작성 모달 */}
      <WriteDiaryModal
        isOpen={isWriteModalOpen}
        onClose={() => {
          setIsWriteModalOpen(false);
          setWriteModalInitialTitle(undefined);
        }}
        onSaveDiary={handleSaveDiary}
        currentUserName={userName}
        partnerName={partnerName}
        roomCode={activeRoomCode}
        fallbackPreviousDiary={diary}
        initialTitle={writeModalInitialTitle}
      />

      {/* 둘만의 서재(아카이브) 모달 (E2EE 암호화 해제 열람) */}
      <ArchiveModal
        isOpen={isArchiveOpen}
        onClose={() => {
          setIsArchiveOpen(false);
          setArchiveInitialTab(undefined);
          setArchiveInitialMonth(undefined);
        }}
        roomCode={activeRoomCode}
        currentUserName={userName}
        partnerName={partnerName}
        initialTab={archiveInitialTab}
        initialReportMonth={archiveInitialMonth}
        onSelectDiary={(selectedDiary) => {
          const myUid = getOrCreateUserId();
          const isMine = isDiaryWrittenByMe(selectedDiary, userName, myUid, partnerName);
          setIsArchiveOpen(false);
          if (!isMine && !selectedDiary.isWaxBroken) {
            setSelectedArchiveDiary(null);
            if (!diary || diary.diaryId !== selectedDiary.diaryId) {
              currentDiaryRef.current = selectedDiary;
              setDiary(selectedDiary);
            }
            setUiState(selectedDiary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
            forceScrollToTop(mainRef.current);
            showToast('🔒 아직 개봉하지 않은 편지입니다. 관문을 풀고 실링 왁스를 녹여주세요!');
            return;
          }
          setDiaryReturnView('VIEW_ARCHIVE');
          setSelectedArchiveDiary(selectedDiary);
          setUiState('VIEW_OPENED_DIARY');
          forceScrollToTop(mainRef.current);
          showToast(`📖 ${selectedDiary.authorName} 님의 '${selectedDiary.title}' 일기를 서재에서 펼쳤습니다.`);
        }}
        onOpenSealedLetter={() => {
          setIsArchiveOpen(false);
          if (!diary) return;
          setSelectedArchiveDiary(null);
          setUiState(diary.mission?.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
          forceScrollToTop(mainRef.current);
        }}
      />

      {/* 일기장 연결 해제 확인 인앱 모달 */}
      <AnimatePresence>
        {isLeaveConfirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 25 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-sm bg-[#FFFDF9] rounded-2xl p-5 sm:p-6 paper-texture border border-[#E8DFC8] shadow-2xl space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700 mx-auto shadow-2xs">
                <LogOut className="w-6 h-6" />
              </div>
              <div className="text-center space-y-1.5">
                <h3 className="font-serif-warm font-bold text-stone-900 text-lg">
                  일기장 연결을 해제하시겠습니까?
                </h3>
                <p className="text-xs text-stone-600 font-serif-warm leading-relaxed">
                  현재 기기에서 일기장의 연결을 끊고 초기 화면으로 돌아갑니다.
                  <br />
                  <span className="font-mono font-semibold text-amber-950 bg-amber-100/70 px-1.5 py-0.5 rounded border border-amber-200">
                    초대코드 #{roomCode}
                  </span>{' '}
                  로 언제든 다시 연결하실 수 있습니다.
                </p>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsLeaveConfirmOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-100 text-stone-700 text-xs font-semibold font-sans-ui cursor-pointer active:scale-95 transition-all"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={confirmLeaveRoom}
                  className="flex-1 py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-xs font-bold font-sans-ui shadow-xs cursor-pointer active:scale-95 transition-all"
                >
                  연결 해제하기
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 상대방이 일기장 연결을 해제했을 때의 안내 모달 */}
      <AnimatePresence>
        {isPartnerDisconnectedModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 25 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-sm bg-[#FFFDF9] rounded-2xl p-5 sm:p-6 paper-texture border border-[#E8DFC8] shadow-2xl space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-stone-100 border border-stone-200 flex items-center justify-center text-xl mx-auto shadow-2xs">
                🍂
              </div>
              <div className="text-center space-y-1.5">
                <h3 className="font-serif-warm font-bold text-stone-900 text-lg">
                  상대방이 일기장을 떠났습니다
                </h3>
                <p className="text-xs text-stone-600 font-serif-warm leading-relaxed">
                  <span className="font-semibold text-stone-800">
                    {partnerDisconnectedNickname || partnerName || '상대방'}
                  </span>
                  {' '}님이 일기장 연결을 해제했습니다.
                  <br />
                  함께 작성했던 소중한 시간들이 마무리되었습니다.
                  <br />
                  나중에 다시 접속하시려면 아래 초대코드를 기억해주세요.
                </p>

                {/* 방 코드 복사 카드 */}
                {activeRoomCode && (
                  <div className="mt-2 p-2.5 rounded-xl bg-amber-50/90 border border-amber-300/80 flex items-center justify-between shadow-inner">
                    <div className="text-left">
                      <div className="text-[10px] text-amber-800 font-sans-ui font-medium">우리 둘만의 초대코드</div>
                      <div className="text-lg font-mono font-bold tracking-widest text-[#6B1724]">
                        #{activeRoomCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(activeRoomCode);
                          setHasCopiedLeaveCode(true);
                          showToast('초대코드가 클립보드에 복사되었습니다.');
                          setTimeout(() => setHasCopiedLeaveCode(false), 3000);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100/60 border border-amber-300 text-amber-900 text-xs font-sans-ui font-semibold shadow-2xs transition-colors cursor-pointer active:scale-95"
                    >
                      {hasCopiedLeaveCode ? '복사됨 ✓' : '코드 복사'}
                    </button>
                  </div>
                )}
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleAcknowledgePartnerDisconnect}
                  className="w-full py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-xs font-bold font-sans-ui shadow-xs cursor-pointer active:scale-95 transition-all"
                >
                  확인 (시작 화면으로 이동)
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 둘 중 마지막에 나가는 사람을 위한 방 코드 기억 경고 모달 */}
      <AnimatePresence>
        {isLastLeaverWarningOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/65 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 25 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-sm bg-[#FFFDF9] rounded-2xl p-5 sm:p-6 paper-texture border border-[#E8DFC8] shadow-2xl space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-amber-100 border border-amber-300 flex items-center justify-center text-xl mx-auto shadow-2xs">
                ⚠️
              </div>
              <div className="text-center space-y-2">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-sans-ui font-semibold">
                  마지막 퇴장 전 필수 확인
                </span>
                <h3 className="font-serif-warm font-bold text-stone-900 text-lg">
                  방 코드를 꼭 기억해두세요!
                </h3>
                <p className="text-xs text-stone-600 font-serif-warm leading-relaxed">
                  상대방이 이미 일기장을 떠나 <strong className="text-stone-900">{userName}</strong> 님이 마지막으로 방을 나가게 됩니다.
                  <br />
                  둘 다 방을 나가면, 아래 <strong>6자리 초대코드</strong>를 알고 있어야만 나중에 다시 접속하여 소중한 추억들을 열람할 수 있습니다.
                </p>

                {/* 코드 복사 카드 */}
                <div className="mt-2 p-3 rounded-xl bg-amber-50/90 border border-amber-300/80 flex items-center justify-between shadow-inner">
                  <div className="text-left">
                    <div className="text-[10px] text-amber-800 font-sans-ui font-medium">우리 둘만의 초대코드</div>
                    <div className="text-xl font-mono font-bold tracking-widest text-[#6B1724]">
                      #{activeRoomCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(activeRoomCode);
                        setHasCopiedLeaveCode(true);
                        showToast('초대코드가 클립보드에 복사되었습니다.');
                        setTimeout(() => setHasCopiedLeaveCode(false), 3000);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-100/60 border border-amber-300 text-amber-900 text-xs font-sans-ui font-semibold shadow-2xs transition-colors cursor-pointer active:scale-95"
                  >
                    {hasCopiedLeaveCode ? '복사됨 ✓' : '코드 복사'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      navigator.clipboard.writeText(activeRoomCode);
                    }
                    executeLeaveRoom(true);
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-xs font-bold font-sans-ui shadow-xs cursor-pointer active:scale-95 transition-all"
                >
                  초대코드 복사하고 나가기
                </button>
                <button
                  type="button"
                  onClick={() => executeLeaveRoom(false)}
                  className="w-full py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-semibold font-sans-ui cursor-pointer active:scale-95 transition-all"
                >
                  코드 기억했으니 바로 나가기
                </button>
                <button
                  type="button"
                  onClick={() => setIsLastLeaverWarningOpen(false)}
                  className="w-full py-1.5 text-center text-[11px] text-stone-400 hover:text-stone-600 font-sans-ui transition-colors cursor-pointer"
                >
                  취소 (서재에 머무르기)
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 내 프로필 편집 (이름, 생년월일) 모달 */}
      <ProfileEditModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        currentName={userName}
        currentBirthDate={userBirthDate}
        onSave={handleSaveProfile}
      />
    </div>
  );
}
