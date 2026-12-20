'use client';

import { useEmotionalRoom } from '@/features/emotional-memories/useEmotionalRoom';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shuffle, ChevronLeft, ChevronRight, ChevronDown, Calendar } from 'lucide-react';
import { DiaryData, WAX_COLORS, WEATHER_STAMPS, isDiaryWrittenByMe } from '@/types/diary';
import { getRoomDiariesFromFirestore, getCachedRoomDiaries, getOrCreateUserId } from '@/lib/roomService';
import { WaxPieceData, JarItemStyle, getDefaultJarItemStyle } from './types';
import { MemoryJarCanvas, MemoryJarCanvasHandle } from './MemoryJarCanvas';
import { useLiveEmotionalOrbs } from '@/features/emotional-memories/useLiveEmotionalOrbs';
import { memoryOrbAppOptions } from '@/features/memory-orbs/appOptions';
import { hapticFeedback } from '@/lib/haptics';
import { soundEngine } from '@/lib/audio';

export const DEMO_FALLBACK_DIARIES: DiaryData[] = [
  {
    diaryId: 'diary_777777_05',
    authorId: 'uid_demo_minwoo_01',
    authorName: '민우',
    recipientId: 'uid_demo_seoyeon_02',
    recipientName: '서연',
    title: '서로에게 건네는 따뜻한 온기',
    content: '우리가 이 일기장을 함께 채워온 지도 벌써 닷새째네. 작은 단어 하나, 무심코 적은 감사의 말들이 우리 사이를 더욱 단단하게 묶어주는 것 같아. 내일도 너의 하루가 따뜻하기를.',
    photos: [],
    waxColor: '#6B1724',
    createdAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    mission: {
      type: 'TEXT',
      prompt: '서로에게 힘이 되는 따뜻한 세 글자 적기',
      isCustom: false,
      isPassed: true,
    },
    isWaxBroken: true,
    openedAt: new Date(Date.now() - 1 * 86400000 + 1800000).toISOString(),
    warmthScore: {
      temperature: 37.8,
      comment: '찬란한 가을날 서로를 꼭 안아주는 다정하고 포근한 온기',
      keywords: ['#온기기록', '#닷새째', '#사랑해'],
    },
    stamp: WEATHER_STAMPS[0],
    reaction: {
      emoji: '💖',
      reactorName: '서연',
      reactorId: 'uid_demo_seoyeon_02',
      reactedAt: new Date(Date.now() - 1 * 86400000 + 3600000).toISOString(),
      comment: '매일 읽을 때마다 마음이 몽글몽글해져. 고마워 민우야!',
    },
  },
  {
    diaryId: 'diary_777777_04',
    authorId: 'uid_demo_seoyeon_02',
    authorName: '서연',
    recipientId: 'uid_demo_minwoo_01',
    recipientName: '민우',
    title: '작은 베이커리에서 마주친 행복',
    content: '주말 아침 골목길 작은 빵집에서 갓 구운 바게트 향기가 가득했어. 네가 좋아하는 크루아상을 골라 담으면서 네 생각에 혼자 미소 지었어. 주말 아침마다 이렇게 소소하고 따스한 행복을 함께 나눌 수 있어서 감사해.',
    photos: [
      'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=800&q=80',
    ],
    waxColor: '#8C4B64',
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    mission: {
      type: 'TEXT',
      prompt: '오늘 상대방 덕분에 웃었던 기억',
      isCustom: false,
      isPassed: true,
    },
    isWaxBroken: true,
    openedAt: new Date(Date.now() - 2 * 86400000 + 1800000).toISOString(),
    warmthScore: {
      temperature: 37.1,
      comment: '따끈한 빵 냄새처럼 고소하고 달콤한 사랑의 온기',
      keywords: ['#크루아상', '#주말아침', '#소소한행복'],
    },
    stamp: WEATHER_STAMPS[6],
  },
  {
    diaryId: 'diary_777777_03',
    authorId: 'uid_demo_minwoo_01',
    authorName: '민우',
    recipientId: 'uid_demo_seoyeon_02',
    recipientName: '서연',
    title: '밤하늘 별을 보며 나눈 약속',
    content: '야근을 마치고 지친 몸으로 집에 돌아왔는데, 네가 남겨준 편지 한 줄에 모든 피로가 사르르 녹아내렸어. 언제나 내 편이 되어주고 곁에서 웃어줘서 든든해. 우리 다음 주말에는 교외로 별 보러 드라이브 가자. 편안한 밤 보내.',
    photos: [],
    waxColor: '#2E473B',
    createdAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    mission: {
      type: 'TEXT',
      prompt: '하루를 마무리하며 내게 하고 싶은 말',
      isCustom: false,
      isPassed: true,
    },
    isWaxBroken: true,
    openedAt: new Date(Date.now() - 3 * 86400000 + 1800000).toISOString(),
    warmthScore: {
      temperature: 37.5,
      comment: '지친 하루의 끝을 따스한 별빛처럼 비춰주는 온기',
      keywords: ['#별빛약속', '#야근위로', '#밤편지'],
    },
    stamp: WEATHER_STAMPS[2],
  },
  {
    diaryId: 'diary_777777_02',
    authorId: 'uid_demo_seoyeon_02',
    authorName: '서연',
    recipientId: 'uid_demo_minwoo_01',
    recipientName: '민우',
    title: '가을비 내리던 날의 돌담길 산책',
    content: '비가 보슬보슬 내리는 서촌 돌담길을 우산 하나 쓰고 나란히 걸었던 날. 네 어깨가 젖지 않게 우산을 기울여주던 네 다정함에 가슴이 뭉클했어. 따뜻한 차 한 잔 마시며 나눈 이야기들이 마음에 오래 남을 것 같아. 고마워 항상.',
    photos: [
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80',
    ],
    waxColor: '#B8860B',
    createdAt: new Date(Date.now() - 4 * 86400000).toISOString(),
    mission: {
      type: 'TEXT',
      prompt: '오늘 가장 기억에 남는 순간 한 줄 적기',
      isCustom: false,
      isPassed: true,
    },
    isWaxBroken: true,
    openedAt: new Date(Date.now() - 4 * 86400000 + 1800000).toISOString(),
    warmthScore: {
      temperature: 36.9,
      comment: '비 내리는 돌담길을 포근하게 감싸주는 다정한 온기',
      keywords: ['#가을비', '#돌담길산책', '#고마워'],
    },
    stamp: WEATHER_STAMPS[3],
    reaction: {
      emoji: '☕',
      reactorName: '민우',
      reactorId: 'uid_demo_minwoo_01',
      reactedAt: new Date(Date.now() - 4 * 86400000 + 3600000).toISOString(),
      comment: '그 찻집 빗소리 참 좋았지. 다음 비 오는 날에도 또 가자.',
    },
  },
  {
    diaryId: 'diary_777777_01',
    authorId: 'uid_demo_minwoo_01',
    authorName: '민우',
    recipientId: 'uid_demo_seoyeon_02',
    recipientName: '서연',
    title: '서재 책상 위에 놓인 다이어리를 보며',
    content: '처음 이 교환일기를 시작했을 때 우리가 나눴던 다정한 눈빛이 아직도 생생해. 오늘 퇴근길에 네 생각이 문득 나서 작은 꽃 한 송이를 샀어. 내일 만나면 건네줄게. 오늘도 고생 많았어 사랑해.',
    photos: [
      'https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=800&q=80',
    ],
    waxColor: '#6B1724',
    createdAt: new Date(Date.now() - 6 * 86400000).toISOString(),
    mission: {
      type: 'TEXT',
      prompt: '오늘 고생한 서로에게 다정한 한 줄 응원 남기기',
      isCustom: false,
      isPassed: true,
    },
    isWaxBroken: true,
    openedAt: new Date(Date.now() - 6 * 86400000 + 1800000).toISOString(),
    warmthScore: {
      temperature: 38.2,
      comment: '심장이 두근거리는 다정하고 뜨거운 사랑의 온기',
      keywords: ['#첫일기', '#퇴근길꽃한송이', '#사랑해'],
    },
    stamp: WEATHER_STAMPS[1],
    reaction: {
      emoji: '💐',
      reactorName: '서연',
      reactorId: 'uid_demo_seoyeon_02',
      reactedAt: new Date(Date.now() - 6 * 86400000 + 3600000).toISOString(),
      comment: '퇴근길에 꽃이라니 감동이야 고마워 민우야! 내일 만나요 :)',
    },
  },
];

interface MemoryJarViewProps {
  roomCode: string;
  currentUserName: string;
  partnerName: string;
  onGoHome?: () => void;
  onSelectDiary: (diary: DiaryData) => void;
  /** 처음 보여 줄 내용물 (책장에서 돌아올 때). 없으면 설정의 기본값 */
  initialItemStyle?: JarItemStyle;
  /** 왁스 · 구슬을 바꿀 때 알림 (마지막 감상 방식 기억용) */
  onItemStyleChange?: (style: JarItemStyle) => void;
  /** 주면 우측 상단 전환 버튼에 '책장'이 세 번째로 붙는다 */
  bookshelfOption?: { label: string; onSelect: () => void };
}

/**
 * 날짜 포맷 헬퍼 (YYYY.MM.DD)
 */
function formatDiaryDate(dateString: string): string {
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString || '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}.${mm}.${dd}`;
  } catch {
    return dateString || '';
  }
}

/**
 * 날짜에서 YYYY-MM 추출 (월별 그룹핑용)
 */
function getYearMonthKey(dateString?: string): string {
  if (!dateString) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return '2026-10';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  } catch {
    return '2026-10';
  }
}

interface MonthJarGroup {
  key: string;       // "2026-10"
  year: number;      // 2026
  month: number;     // 10
  label: string;     // "2026년 10월"
  shortLabel: string;// "10월"
  diaries: DiaryData[];
  isLatest: boolean; // 가장 최신 월인가? (최신이면 코르크 마개 열림)
}

export default function MemoryJarView({
  roomCode,
  currentUserName,
  partnerName,
  onSelectDiary,
  initialItemStyle,
  onItemStyleChange,
  bookshelfOption,
}: MemoryJarViewProps) {
  const jarCanvasRef = useRef<MemoryJarCanvasHandle>(null);

  // Firestore에서 현재 방의 모든 일기 로드
  const [roomDiaries, setRoomDiaries] = useState<DiaryData[]>(() => {
    if (typeof window !== 'undefined' && roomCode) {
      const cached = getCachedRoomDiaries(roomCode);
      if (cached && cached.length > 0) return cached;
      if (roomCode === '777777') return DEMO_FALLBACK_DIARIES;
    }
    return roomCode === '777777' ? DEMO_FALLBACK_DIARIES : [];
  });
  const [isLoading, setIsLoading] = useState<boolean>(roomDiaries.length === 0 && roomCode !== '777777');

  // 병 흔들기 속도 제한 (1초에 1번만 가능하도록 쿨다운 적용)
  const lastShakeTimeRef = useRef<number>(0);
  const [isThrottled, setIsThrottled] = useState(false);
  const [cooldownToast, setCooldownToast] = useState(false);

  // 폰 흔들기 센서 권한 및 감지 상태
  const [motionPermissionGranted, setMotionPermissionGranted] = useState<boolean>(false);
  const [needsMotionPermission, setNeedsMotionPermission] = useState<boolean>(false);

  // iOS Safari 여부 판별 (DeviceMotionEvent.requestPermission 지원 기기)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    type IosDeviceMotionEvent = typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    const deviceMotion = (window as Window & { DeviceMotionEvent?: IosDeviceMotionEvent }).DeviceMotionEvent;
    const isIos =
      typeof deviceMotion !== 'undefined' &&
      typeof deviceMotion.requestPermission === 'function';

    queueMicrotask(() => {
      if (isIos) {
        setNeedsMotionPermission(true);
      } else if (typeof window.DeviceMotionEvent !== 'undefined') {
        // 안드로이드 및 일반 브라우저는 권한 팝업 없이 즉시 수신 가능
        setMotionPermissionGranted(true);
      }
    });
  }, []);

  // iOS 센서 접근 권한 요청
  const requestSensorPermission = useCallback(async () => {
    type IosDeviceMotionEvent = typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    const deviceMotion =
      typeof window !== 'undefined'
        ? (window as Window & { DeviceMotionEvent?: IosDeviceMotionEvent }).DeviceMotionEvent
        : undefined;
    if (
      typeof deviceMotion !== 'undefined' &&
      typeof deviceMotion.requestPermission === 'function'
    ) {
      try {
        const res = await deviceMotion.requestPermission();
        if (res === 'granted') {
          setMotionPermissionGranted(true);
          setNeedsMotionPermission(false);
          return true;
        }
      } catch (err) {
        console.warn('Motion permission request error:', err);
      }
    }
    return false;
  }, []);

  // 공통 흔들기 실행 함수 (쿨다운 1초 & 3D 물리 흔들림 연산)
  const triggerShake = useCallback((): boolean => {
    const now = performance.now();
    if (now - lastShakeTimeRef.current < 1000) {
      setCooldownToast(true);
      setTimeout(() => setCooldownToast(false), 800);
      return false;
    }

    const ok = jarCanvasRef.current?.shake();
    if (ok !== false) {
      lastShakeTimeRef.current = now;
      setIsThrottled(true);
      setTimeout(() => {
        setIsThrottled(false);
      }, 1000);
      hapticFeedback.medium();
      return true;
    }
    return false;
  }, []);

  // 기존 버튼 클릭 시 흔들기 동작 (100% 동일 작동 + iOS인 경우 권한 획득 병행)
  const handleShakeClick = () => {
    if (needsMotionPermission && !motionPermissionGranted) {
      requestSensorPermission();
    }
    triggerShake();
  };

  // 모바일 기기 실제 흔들기 감지 (devicemotion 이벤트)
  useEffect(() => {
    if (!motionPermissionGranted || typeof window === 'undefined') return;

    let lastX = 0;
    let lastY = 0;
    let lastZ = 0;
    let lastUpdate = 0;

    const handleMotion = (event: DeviceMotionEvent) => {
      const now = performance.now();
      // 90ms 간격 샘플링
      if (now - lastUpdate < 90) return;

      const acc = event.acceleration;
      if (acc && acc.x !== null && acc.y !== null && acc.z !== null) {
        // 중력 제외 순수 가속도 (iOS 및 최신 안드로이드)
        const speed = Math.hypot(acc.x, acc.y, acc.z);
        if (speed > 17) {
          triggerShake();
        }
      } else {
        // 중력 포함 가속도 폴백 (일부 안드로이드 기기)
        const accG = event.accelerationIncludingGravity;
        if (accG && accG.x !== null && accG.y !== null && accG.z !== null) {
          const deltaX = accG.x - lastX;
          const deltaY = accG.y - lastY;
          const deltaZ = accG.z - lastZ;
          const delta = Math.hypot(deltaX, deltaY, deltaZ);
          if (delta > 15.5 && lastUpdate > 0) {
            triggerShake();
          }
          lastX = accG.x;
          lastY = accG.y;
          lastZ = accG.z;
        }
      }
      lastUpdate = now;
    };

    window.addEventListener('devicemotion', handleMotion);
    return () => {
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [motionPermissionGranted, triggerShake]);

  useEffect(() => {
    let isMounted = true;
    if (!roomCode) {
      queueMicrotask(() => {
        if (isMounted) setIsLoading(false);
      });
      return () => {
        isMounted = false;
      };
    }

    const safetyTimer = setTimeout(() => {
      if (isMounted) setIsLoading(false);
    }, 4000);

    async function loadDiaries() {
      try {
        const list = await getRoomDiariesFromFirestore(roomCode);
        if (isMounted) {
          clearTimeout(safetyTimer);
          if (list && list.length > 0) {
            setRoomDiaries(list);
          } else {
            const cached = getCachedRoomDiaries(roomCode);
            if (cached && cached.length > 0) {
              setRoomDiaries(cached);
            } else if (roomCode === '777777') {
              setRoomDiaries(DEMO_FALLBACK_DIARIES);
            }
          }
          setIsLoading(false);
        }
      } catch (err) {
        console.warn('Failed to load diaries for MemoryJarView:', err);
        if (isMounted) {
          clearTimeout(safetyTimer);
          const cached = getCachedRoomDiaries(roomCode);
          if (cached && cached.length > 0) {
            setRoomDiaries(cached);
          } else if (roomCode === '777777') {
            setRoomDiaries(DEMO_FALLBACK_DIARIES);
          }
          setIsLoading(false);
        }
      }
    }

    loadDiaries();
    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
    };
  }, [roomCode]);

  // 편지가 작성된 달들만 추출하여 월별 병(MonthJarGroup) 목록 생성
  const monthJars: MonthJarGroup[] = useMemo(() => {
    if (roomDiaries.length === 0) return [];

    const map = new Map<string, DiaryData[]>();

    roomDiaries.forEach((d) => {
      const key = getYearMonthKey(d.createdAt);
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key)!.push(d);
    });

    // 연월 오름차순 (과거 -> 현재) 정렬
    const sortedKeys = Array.from(map.keys()).sort();

    return sortedKeys.map((key, index) => {
      const [yearStr, monthStr] = key.split('-');
      const year = parseInt(yearStr, 10) || 2026;
      const month = parseInt(monthStr, 10) || 10;
      const diariesInMonth = map.get(key)!;
      const isLatest = index === sortedKeys.length - 1;

      return {
        key,
        year,
        month,
        label: `${year}년 ${month}월`,
        shortLabel: `${month}월`,
        diaries: diariesInMonth,
        isLatest,
      };
    });
  }, [roomDiaries]);

  // 현재 선택된 월 인덱스 (기본값: 가장 최신 월)
  // -1 = 아직 고르지 않음 → 첫 렌더부터 최신 달 (예전엔 0(가장 오래된 달)이 한 프레임 보였다가 바뀌어
  //  기억구슬이 이전 달 사진을 받거나 최신 달 구슬을 '새 구슬'로 착각해 탄생 연출을 하는 문제가 있었다)
  const [selectedMonthIndexRaw, setSelectedMonthIndex] = useState<number>(-1);
  const selectedMonthIndex = selectedMonthIndexRaw < 0 ? Math.max(0, monthJars.length - 1) : selectedMonthIndexRaw;

  // monthJars가 갱신될 때 최신 달로 자동 포커스
  useEffect(() => {
    if (monthJars.length > 0) {
      queueMicrotask(() => setSelectedMonthIndex(monthJars.length - 1));
    }
  }, [monthJars.length]);

  // 안전한 현재 월 데이터
  const currentJar: MonthJarGroup | undefined = monthJars[selectedMonthIndex] || monthJars[0];

  // 3D 병 슬라이드 전환 진행 여부 (중복 연타 방지)
  const [isSliding, setIsSliding] = useState<boolean>(false);

  // 중앙 버튼 클릭 시 연도/월 선택 팝오버 상태
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerButtonRef = useRef<HTMLButtonElement>(null);

  // 팝오버 바깥 클릭 시 닫기 (트리거 버튼 자체를 클릭한 경우는 토글이 작동하도록 제외)
  useEffect(() => {
    if (!isPickerOpen) return;
    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;

      const isInsidePicker = pickerRef.current?.contains(target);
      const isInsideTrigger = triggerButtonRef.current?.contains(target);

      if (!isInsidePicker && !isInsideTrigger) {
        setIsPickerOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [isPickerOpen]);

  // 화살표 네비게이션: 책상은 멈춰있고 병만 책상 위를 스르륵 미끄러져 사라졌다가 새로운 병이 반대편에서 나타남
  const handleNavigateMonth = (direction: 'prev' | 'next') => {
    if (isSliding || monthJars.length <= 1) return;

    const nextIndex = direction === 'prev' ? selectedMonthIndex - 1 : selectedMonthIndex + 1;
    if (nextIndex < 0 || nextIndex >= monthJars.length) return;

    setIsSliding(true);
    setIsPickerOpen(false);

    const started = jarCanvasRef.current?.slideTransition(direction, () => {
      // 3D 병이 화면 밖으로 완전히 나간 순간에 새로운 달 데이터 및 왁스 교체
      setSelectedMonthIndex(nextIndex);
    });

    if (!started) {
      setSelectedMonthIndex(nextIndex);
      setIsSliding(false);
    } else {
      setTimeout(() => {
        setIsSliding(false);
      }, 700);
    }
  };

  // 팝오버에서 특정 달 직접 선택 시 3D 슬라이드 연동
  const handleSelectMonthDirectly = (targetIndex: number) => {
    if (targetIndex === selectedMonthIndex || isSliding) {
      setIsPickerOpen(false);
      return;
    }

    setIsPickerOpen(false);
    const direction = targetIndex > selectedMonthIndex ? 'next' : 'prev';
    setIsSliding(true);

    const started = jarCanvasRef.current?.slideTransition(direction, () => {
      setSelectedMonthIndex(targetIndex);
    });

    if (!started) {
      setSelectedMonthIndex(targetIndex);
      setIsSliding(false);
    } else {
      setTimeout(() => {
        setIsSliding(false);
      }, 700);
    }
  };

  // 현재 선택된 월의 일기들을 1:1 WaxPieceData로 변환 (미개봉 상대방 편지는 스포일러 방지를 위해 제목·사진 마스킹)
  const waxPieces: WaxPieceData[] = useMemo(() => {
    if (!currentJar) return [];
    const myUid = typeof window !== 'undefined' ? getOrCreateUserId() : '';

    return currentJar.diaries.map((diary, index) => {
      const ensuredDiaryId = diary.diaryId || `diary-${index}-${diary.createdAt || index}`;
      const safeDiary: DiaryData = {
        ...diary,
        diaryId: ensuredDiaryId,
      };
      const isMine = isDiaryWrittenByMe(safeDiary, currentUserName || '', myUid, partnerName);
      const isUnopenedByMe = !isMine && !safeDiary.isWaxBroken;

      const hexColor = safeDiary.waxColor || '#6B1724';
      const colorOption = WAX_COLORS.find(
        (c) => c.hex.toLowerCase() === hexColor.toLowerCase()
      );

      if (isUnopenedByMe) {
        const senderLabel = safeDiary.authorName || partnerName || '상대방';
        const maskedTitle = `🔒 ${senderLabel} 님이 보낸 비밀 편지`;
        const maskedDiary: DiaryData = {
          ...safeDiary,
          title: maskedTitle,
          content: '실링 왁스로 봉인되어 있습니다. 메인 화면에서 관문을 풀고 왁스를 녹여 소중한 온기를 확인해 보세요.',
          photos: [],
          warmthScore: undefined,
          stamp: undefined,
          reaction: null,
        };
        return {
          id: ensuredDiaryId,
          diaryId: ensuredDiaryId,
          color: hexColor,
          label: colorOption ? colorOption.name : '실링 왁스',
          title: maskedTitle,
          date: formatDiaryDate(safeDiary.createdAt),
          authorName: senderLabel,
          shapeType: 'SEAL_COIN' as const,
          size: [0.75, 1.03, 1.3][index % 3],
          photoUrl: undefined,
          diary: maskedDiary,
          sealed: true,
        };
      }

      return {
        id: ensuredDiaryId,
        diaryId: ensuredDiaryId,
        color: hexColor,
        label: colorOption ? colorOption.name : '실링 왁스',
        title: safeDiary.title || '소중한 온기 편지',
        date: formatDiaryDate(safeDiary.createdAt),
        authorName: safeDiary.authorName || '익명',
        shapeType: 'SEAL_COIN' as const,
        size: [0.75, 1.03, 1.3][index % 3],
        photoUrl: safeDiary.photos && safeDiary.photos.length > 0 ? safeDiary.photos[0] : undefined,
        diary: safeDiary,
      };
    });
  }, [currentJar, currentUserName, partnerName]);

  // 병 내용물 스타일 (설정 탭 기본값으로 초기화, 우측 상단 슬라이딩 버튼으로 언제든 전환)
  const [itemStyle, setItemStyle] = useState<JarItemStyle>(() => initialItemStyle ?? getDefaultJarItemStyle());
  const [pillStyle, setPillStyle] = useState<JarItemStyle>(() => initialItemStyle ?? getDefaultJarItemStyle());

  const handleToggleItemStyle = useCallback(
    (nextStyle: JarItemStyle) => {
      if (nextStyle === pillStyle) return;
      setPillStyle(nextStyle);
      onItemStyleChange?.(nextStyle);
      hapticFeedback.light();

      const direction = nextStyle === 'marble' ? 'next' : 'prev';
      if (jarCanvasRef.current) {
        const started = jarCanvasRef.current.slideTransition(direction, () => {
          setItemStyle(nextStyle);
        });
        if (!started) {
          setItemStyle(nextStyle);
        }
      } else {
        setItemStyle(nextStyle);
        soundEngine.playTileSlideSound();
      }
    },
    [pillStyle, onItemStyleChange]
  );

  // 메모이제이션된 3D 렌더 옵션 (최신 달: 마개 열림 / 과거 달: 마개 닫힘)
  const isCorkOpen = currentJar?.isLatest ?? true;
  const jarRenderOptions = useMemo(
    () => ({
      autoRotate: false,
      enableSunlightParticles: false,
      enableGyroscope: false,
      isCorkOpen,
      itemStyle,
    }),
    [isCorkOpen, itemStyle]
  );
  // 기억구슬: 운영 설정(C3 확정값 · 기능 스위치 · 썸네일) + 탄생 장부 범위 = 방 코드
  const orbOptions = useMemo(() => memoryOrbAppOptions(roomCode), [roomCode]);
  const emotionalRoom = useEmotionalRoom(roomCode);
  const orbPieces = useLiveEmotionalOrbs(roomCode, waxPieces,
    emotionalRoom && itemStyle === 'marble' && process.env.NEXT_PUBLIC_COMPLEX_EMOTION_ORBS === 'true');

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.985, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.985, y: 8 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={() => {
        if (needsMotionPermission && !motionPermissionGranted) {
          requestSensorPermission();
        }
      }}
      className="relative w-full flex-1 h-[calc(100dvh-4.25rem)] sm:h-[calc(100vh-4.5rem)] min-h-[480px] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#F8F5EE] via-[#F3EDE2] to-[#EBE2D4] select-none"
    >
      {/* 종이 결 감성 오버레이 */}
      <div className="absolute inset-0 pointer-events-none paper-texture opacity-60 z-0" />

      {/* 우측 상단: [왁스 | 구슬] 슬라이딩 전환 버튼 */}
      <div className="absolute top-4 right-4 z-20">
        <div
          role="group"
          aria-label="유리병 내용물 전환"
          className={`relative grid ${bookshelfOption ? 'grid-cols-3 w-[168px]' : 'grid-cols-2 w-[124px]'} p-1 rounded-full bg-white/90 border border-stone-200/90 shadow-sm backdrop-blur-md`}
        >
          <span
            aria-hidden="true"
            className={`absolute top-1 bottom-1 left-1 ${bookshelfOption ? 'w-[calc(33.333%-2.7px)]' : 'w-[calc(50%-4px)]'} rounded-full bg-[#6B1724] shadow-sm transition-transform duration-200 ease-out ${
              pillStyle === 'marble' ? 'translate-x-full' : 'translate-x-0'
            }`}
          />
          <button
            type="button"
            onClick={() => handleToggleItemStyle('wax')}
            className={`relative z-10 py-1.5 text-[11px] font-serif-warm font-bold text-center rounded-full transition-colors cursor-pointer ${
              pillStyle === 'wax' ? 'text-amber-50' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            왁스
          </button>
          <button
            type="button"
            onClick={() => handleToggleItemStyle('marble')}
            className={`relative z-10 py-1.5 text-[11px] font-serif-warm font-bold text-center rounded-full transition-colors cursor-pointer ${
              pillStyle === 'marble' ? 'text-amber-50' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            구슬
          </button>
          {bookshelfOption && (
            <button
              type="button"
              data-testid="collection-mode-bookshelf"
              onClick={() => {
                hapticFeedback.light();
                soundEngine.playTileSlideSound();
                bookshelfOption.onSelect();
              }}
              className="relative z-10 py-1.5 text-[11px] font-serif-warm font-bold text-center rounded-full transition-colors cursor-pointer text-stone-600 hover:text-stone-900"
            >
              {bookshelfOption.label}
            </button>
          )}
        </div>
      </div>





      {/* 중앙 메인: 3D 온기 유리병 캔버스 (책상은 고정, 병만 좌우로 스르륵 미끄러짐) */}
      <div className="relative w-full max-w-xl flex-1 h-full min-h-[460px] flex items-center justify-center z-10">
        {isLoading && waxPieces.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 text-stone-500">
            <div className="w-8 h-8 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-serif-warm font-medium">유리병 안의 온기 조각을 모으는 중...</span>
          </div>
        ) : monthJars.length === 0 || waxPieces.length === 0 ? (
          <div className="w-full h-full min-h-[460px] flex flex-col items-center justify-center p-6 text-center">
            {/* 빈 병 렌더링 */}
            <div className="w-full h-[70%] max-h-[460px] min-h-[320px]">
              <MemoryJarCanvas
                ref={jarCanvasRef}
                pieces={[]}
                options={jarRenderOptions}
                showInternalShakeButton={false}
                showSunlightBadge={false}
                showHint={false}
              />
            </div>
            <div className="mt-2 p-4 rounded-2xl bg-white/80 border border-stone-200/80 shadow-sm max-w-xs space-y-1.5 backdrop-blur-xs">
              <p className="font-serif-warm font-bold text-sm text-stone-800">
                아직 병에 담긴 온기가 없습니다
              </p>
              <p className="text-xs text-stone-500 leading-relaxed font-sans-ui">
                둘만의 첫 교환일기를 작성하면 소중한 실링 왁스가 이 유리병 안에 차곡차곡 모입니다.
              </p>
            </div>
          </div>
        ) : (
          <div className="w-full h-full min-h-[460px] relative flex items-center justify-center">
            <MemoryJarCanvas
              ref={jarCanvasRef}
              pieces={orbPieces}
              options={jarRenderOptions}
              orb={orbOptions}
              showInternalShakeButton={false}
              showSunlightBadge={false}
              showHint={false}
              onOpenDiaryPiece={(piece) => {
                const targetDiary =
                  (piece.diary as DiaryData | undefined) ||
                  currentJar?.diaries.find((d) => d.diaryId && d.diaryId === piece.diaryId) ||
                  currentJar?.diaries.find((d) => d.title === piece.title);
                if (targetDiary) {
                  onSelectDiary(targetDiary);
                }
              }}
            />
          </div>
        )}
      </div>

      {/* 하단: 월별 온기 병 네비게이션 & 병 흔들기 액션 컨트롤 */}
      {monthJars.length > 0 && currentJar && (
        <div className="absolute bottom-6 inset-x-0 mx-auto w-fit z-20 flex flex-col items-center gap-2.5">
          {cooldownToast && (
            <div className="animate-fade-in px-3 py-1 rounded-full bg-stone-900/80 backdrop-blur-md text-[11px] text-amber-200 font-sans-ui shadow-lg">
              잠시 후 다시 흔들어주세요 (1초에 1번)
            </div>
          )}

          {/* 1. 상단 행: [이전 동그란 버튼] [중앙 날짜 타원] [다음 동그란 버튼] */}
          <div className="relative flex items-center gap-2.5">
            {/* 연도와 월 선택 팝오버 (중앙 타원 클릭 시 표시 — 열림/닫힘 애니메이션) */}
            <AnimatePresence>
              {isPickerOpen && (
                <motion.div
                  key="jar-month-picker"
                  ref={pickerRef}
                  initial={{ opacity: 0, y: 12, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.94 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  style={{ transformOrigin: 'bottom center' }}
                  className="absolute bottom-full mb-3 inset-x-0 mx-auto w-64 p-3 rounded-2xl bg-[#52131D]/95 border border-[#831D2D] shadow-2xl backdrop-blur-md text-amber-50 z-30"
                >
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-amber-900/40 px-1">
                    <div className="flex items-center gap-1.5 text-xs font-serif-warm font-bold text-amber-200">
                      <Calendar className="w-3.5 h-3.5 text-amber-300" />
                      <span>온기 병 선택</span>
                    </div>
                    <span className="text-[10px] text-amber-300/70 font-sans-ui">
                      {monthJars.length}개의 온기 달
                    </span>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5 custom-scrollbar">
                    {monthJars.map((jar, idx) => {
                      const isSelected = idx === selectedMonthIndex;
                      return (
                        <button
                          key={jar.key}
                          type="button"
                          onClick={() => handleSelectMonthDirectly(idx)}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-serif-warm transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#831D2D] text-amber-200 font-bold border border-amber-300/40 shadow-sm'
                              : 'hover:bg-white/10 text-amber-100/90 hover:text-amber-50'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className={isSelected ? 'text-amber-300 font-bold' : 'text-amber-400/40'}>•</span>
                            <span>{jar.label}</span>
                            {jar.isLatest && (
                              <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-500/30">
                                기록 중
                              </span>
                            )}
                          </div>
                          <span className="text-[10.5px] text-amber-200/60 font-sans-ui">
                            {jar.diaries.length}편
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 이전 달 화살표 동그란 버튼 */}
            <button
              type="button"
              onClick={() => handleNavigateMonth('prev')}
              disabled={selectedMonthIndex <= 0 || isSliding}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all bg-[#6B1724] border border-[#831D2D] shadow-lg shadow-[#6B1724]/20 text-amber-300 hover:text-amber-100 hover:bg-[#831D2D] active:scale-90 ${
                selectedMonthIndex <= 0 || isSliding
                  ? 'opacity-25 cursor-not-allowed hover:bg-[#6B1724]'
                  : 'cursor-pointer'
              }`}
              title="이전 달의 온기 병으로 이동"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* 중앙: 날짜만 표시하는 타원형 버튼 (고정 너비 w-40, 높이 h-10) */}
            <button
              ref={triggerButtonRef}
              type="button"
              onClick={() => setIsPickerOpen((prev) => !prev)}
              className="h-10 w-40 rounded-full flex items-center justify-center gap-1.5 bg-[#6B1724] border border-[#831D2D] shadow-lg shadow-[#6B1724]/20 text-amber-50 text-xs font-serif-warm font-bold hover:bg-[#831D2D] active:scale-95 transition-all cursor-pointer group"
              title="클릭하여 다른 연도와 월을 선택합니다"
            >
              <span className="tracking-wide text-amber-50 text-xs font-bold group-hover:text-amber-200">
                {currentJar.label}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-amber-300/80 transition-transform duration-200 ${
                  isPickerOpen ? 'rotate-180 text-amber-200' : ''
                }`}
              />
            </button>

            {/* 다음 달 화살표 동그란 버튼 */}
            <button
              type="button"
              onClick={() => handleNavigateMonth('next')}
              disabled={selectedMonthIndex >= monthJars.length - 1 || isSliding}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all bg-[#6B1724] border border-[#831D2D] shadow-lg shadow-[#6B1724]/20 text-amber-300 hover:text-amber-100 hover:bg-[#831D2D] active:scale-90 ${
                selectedMonthIndex >= monthJars.length - 1 || isSliding
                  ? 'opacity-25 cursor-not-allowed hover:bg-[#6B1724]'
                  : 'cursor-pointer'
              }`}
              title="다음 달의 온기 병으로 이동"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* 2. 하단: 병 흔들기 버튼 (중앙 타원과 완벽히 동일한 h-10 높이, w-[260px]로 상하 일체 정렬) */}
          {waxPieces.length > 0 && (
            <button
              type="button"
              onClick={handleShakeClick}
              disabled={isThrottled || isSliding}
              className={`h-10 w-[260px] rounded-full text-xs font-serif-warm font-bold shadow-lg shadow-[#6B1724]/20 flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                isThrottled || isSliding
                  ? 'bg-[#5C1A24]/70 text-amber-200/60 border-[#5C1A24] cursor-not-allowed scale-95'
                  : 'bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 border-[#831D2D] active:scale-95'
              }`}
              title="병을 흔들어 묻혀 있는 왁스들을 물리 엔진으로 섞습니다 (1초에 1번)"
            >
              <Shuffle className="w-3.5 h-3.5 text-amber-300" />
              <span>{itemStyle === 'marble' ? '병 흔들기 (구슬 섞기)' : '병 흔들기 (왁스 섞기)'}</span>
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}
