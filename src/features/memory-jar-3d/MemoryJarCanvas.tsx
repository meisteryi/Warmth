'use client';

import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react';
import * as THREE from 'three';
import { WaxPieceData, JarRenderOptions, SAMPLE_WAX_PIECES } from './types';
import { createGlassJarGroup } from './jarGeometry';
import { createWaxPiecesGroup } from './waxGeometry';
import { createGlassMarblesGroup } from './marbleGeometry';
import { SunlightSceneManager } from './SunlightScene';
import { JarPhysicsEngine } from './waxPhysics';
import { MarblePhysicsEngine } from './marblePhysics';
import { soundEngine } from '@/lib/audio';
import { hapticFeedback } from '@/lib/haptics';
import { OrbJarController, type OrbPhase, type PhotoStatus } from '@/features/memory-orbs/OrbJarController';
import { orbRecordFromPiece, type OrbRecord } from '@/features/memory-orbs/records';
import { AdaptiveQuality } from '@/features/memory-orbs/quality';
import { findNewborns, markSeen } from '@/features/memory-orbs/birthLedger';
import { pickMemory, loadRecent, pushRecent } from '@/features/memory-orbs/memoryPicker';
import { tuningOf, DEFAULT_ORB_DESIGN, type OrbTuning } from '@/features/memory-orbs/designs';
import type { OrbBackdrop } from '@/features/memory-orbs/render/orbMaterial';
import type { PhotoMode } from '@/features/memory-orbs/render/HeroOrb';
import type { PhotoResolver } from '@/features/memory-orbs/render/photoCache';
import OrbMemoryCard from '@/features/memory-orbs/components/OrbMemoryCard';

export interface MemoryJarCanvasHandle {
  shake: () => boolean;
  slideTransition: (direction: 'prev' | 'next', onMidpoint: () => void) => boolean;
}

/** 기억구슬(구슬 모드) 옵션. 앱에서는 scope(방 코드)만 넘기고, 나머지는 프리뷰 실험용 */
export interface OrbCanvasOptions {
  tuning?: OrbTuning;
  backdrop?: OrbBackdrop;
  photoMode?: PhotoMode;
  /** 애니메이션 배속 (프리뷰: 0.25 · 0.5 · 1) */
  speed?: number;
  /** 미지정 시 OS 의 '동작 줄이기' 설정을 따른다 */
  reducedMotion?: boolean;
  /** 탄생 장부 · 최근 꺼낸 기억 범위 (방 코드) */
  scope?: string;
  photoResolver?: PhotoResolver;
  /** 병 속 구슬용 썸네일 주소 (운영: Storage `_t.jpg`, 없으면 null → 원본) */
  thumbResolver?: (url: string) => Promise<string | null>;
  /** 프리뷰 비교용: 기존 구슬(리뉴얼 전) */
  legacyMarble?: boolean;
  forceTier?: number | null;
  /** 새 일기 구슬의 탄생 연출 자동 재생 (기본 true) */
  autoBirth?: boolean;
  onController?: (c: OrbJarController | null, debug: OrbCanvasDebug | null) => void;
}

export interface OrbCanvasDebug {
  renderer: THREE.WebGLRenderer;
  quality: AdaptiveQuality;
  perf: {
    fps: number;
    frameMs: number;
    firstFrameMs: number | null;
    mountedAt: number;
    longTasks: number;
    longTaskMs: number;
  };
  pickRandom: () => boolean;
  startBirth: (id: string) => boolean;
}

export interface MemoryJarCanvasProps {
  pieces?: WaxPieceData[];
  options?: JarRenderOptions;
  onSelectPiece?: (piece: WaxPieceData) => void;
  onOpenDiaryPiece?: (piece: WaxPieceData) => void;
  showInternalShakeButton?: boolean;
  showSunlightBadge?: boolean;
  showHint?: boolean;
  className?: string;
  orb?: OrbCanvasOptions;
}

/**
 * WebGL 지원 여부 사전 감지 헬퍼
 */
function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      testCanvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      testCanvas.getContext('experimental-webgl', { failIfMajorPerformanceCaveat: false });
    return !!gl;
  } catch {
    return false;
  }
}

/**
 * 안전한 WebGL Renderer 인스턴스 생성 헬퍼
 */
function tryCreateWebGLRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer | null {
  const configs: THREE.WebGLRendererParameters[] = [
    {
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    },
    {
      canvas,
      antialias: false,
      alpha: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    },
    {
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: false,
    },
  ];

  for (const config of configs) {
    try {
      const renderer = new THREE.WebGLRenderer(config);
      return renderer;
    } catch {
      // 다음 설정으로 재시도
    }
  }
  return null;
}

export const MemoryJarCanvas = forwardRef<MemoryJarCanvasHandle, MemoryJarCanvasProps>(
  (
    {
      pieces = SAMPLE_WAX_PIECES,
      options = {},
      onSelectPiece,
      onOpenDiaryPiece,
      showInternalShakeButton = false,
      showSunlightBadge = true,
      showHint = true,
      className = '',
      orb,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const [selectedPiece, setSelectedPiece] = useState<WaxPieceData | null>(null);
    const modalOpenedAtRef = useRef<number>(0);
    const [isInteracting, setIsInteracting] = useState(false);
    const [isHoveringWax, setIsHoveringWax] = useState(false);
    const [webglUnavailable, setWebglUnavailable] = useState(false);
    const [retryKey, setRetryKey] = useState(0);

    // 물리 엔진 참조
    const physicsEngineRef = useRef<JarPhysicsEngine | MarblePhysicsEngine | null>(null);
    const hoveredMeshRef = useRef<THREE.Mesh | null>(null);
    const itemStyle = options.itemStyle ?? 'wax';

    // ── 기억구슬 (구슬 모드) ──
    const useOrbs = itemStyle === 'marble' && !orb?.legacyMarble;
    const orbRef = useRef(orb);
    useEffect(() => {
      orbRef.current = orb;
    }, [orb]);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const orbCtrlRef = useRef<OrbJarController | null>(null);
    const qualityRef = useRef<AdaptiveQuality | null>(null);
    const perfRef = useRef<OrbCanvasDebug['perf']>({
      fps: 0,
      frameMs: 0,
      firstFrameMs: null,
      mountedAt: 0,
      longTasks: 0,
      longTaskMs: 0,
    });
    const [orbCard, setOrbCard] = useState<{
      record: OrbRecord;
      visible: boolean;
    } | null>(null);
    const [orbPhase, setOrbPhase] = useState<OrbPhase>('idle');
    const [orbPhoto, setOrbPhoto] = useState<PhotoStatus>('none');
    const [orbPhotoIdx, setOrbPhotoIdx] = useState<{ index: number; count: number }>({ index: 0, count: 0 });
    const [orbCardTop, setOrbCardTop] = useState(0);
    const [orbCount, setOrbCount] = useState(0);
    const [isFirstFrameRendered, setIsFirstFrameRendered] = useState(false);
    const pendingBirthRef = useRef<string | null>(null);
    const pendingBirthAtRef = useRef(0);
    const skipNextRef = useRef(false);
    const pickRandomRef = useRef<() => boolean>(() => false);
    const prefersReduced = useRef(false);
    useEffect(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      prefersReduced.current = mq.matches;
      const on = () => (prefersReduced.current = mq.matches);
      mq.addEventListener?.('change', on);
      return () => mq.removeEventListener?.('change', on);
    }, []);

    // 옵션 최신 참조 유지 (불필요한 전체 씬 리렌더링/파괴 방지)
    const optionsRef = useRef(options);
    useEffect(() => {
      optionsRef.current = options;
    }, [options]);

    // 세부 오브젝트 & 씬 참조
    const waxMeshesRef = useRef<THREE.Mesh[]>([]);
    const waxGroupRef = useRef<THREE.Group | null>(null);
    const sceneManagerRef = useRef<SunlightSceneManager | null>(null);
    const jarGroupRef = useRef<THREE.Group | null>(null);
    const setCorkOpenRef = useRef<((isOpen: boolean) => void) | null>(null);

    // 코르크 마개 열림/닫힘 동기화
    useEffect(() => {
      setCorkOpenRef.current?.(options.isCorkOpen ?? false);
    }, [options.isCorkOpen]);

    // 병 회전 인터랙션 상태 (관성 & 매끄러운 수평 손끝 반응: 횡방향만 허용)
    const rotationYRef = useRef<number>(0);
    const targetRotationYRef = useRef<number>(0);

    const isDraggingRef = useRef<boolean>(false);
    const lastPointerXRef = useRef<number>(0);
    const lastPointerYRef = useRef<number>(0);
    const pointerDownPosRef = useRef<{ x: number; y: number; time: number }>({ x: 0, y: 0, time: 0 });
    const dragInertiaRef = useRef<number>(0);

    // 흔들기 속도 제한 (1초에 1번으로 제한하여 과도한 연타 방지 및 안정적 물리 연산 유지)
    const lastShakeTimeRef = useRef<number>(0);

    // 책상은 고정되고 유리병만 좌우로 스르륵 미끄러지는 3D 슬라이드 트랜지션 상태
    const slideAnimRef = useRef<{
      active: boolean;
      phase: 'EXIT' | 'ENTER';
      direction: 'prev' | 'next';
      progress: number;
      onMidpoint?: () => void;
    } | null>(null);
    const slideOffsetXRef = useRef<number>(0);
    const slideTiltZRef = useRef<number>(0);

    // 외부 명령(흔들기) 노출 (1초 1회 쿨다운 반환 & 슬라이드 중 방지)
    const handleTriggerShake = useCallback((): boolean => {
      if (slideAnimRef.current?.active) {
        return false;
      }
      const now = performance.now();
      if (now - lastShakeTimeRef.current < 1000) {
        return false; // 1초 내 중복 실행 차단
      }
      // 기억구슬: 꺼낸 구슬 · 탄생 연출 중에는 흔들지 않는다
      const oc = orbCtrlRef.current;
      if (oc) {
        if (!oc.shake()) return false;
        lastShakeTimeRef.current = now;
        try {
          soundEngine.playTileSlideSound();
        } catch {}
        return true;
      }
      lastShakeTimeRef.current = now;

      if (physicsEngineRef.current) {
        physicsEngineRef.current.triggerShake(1.0);
        try {
          soundEngine.playTileSlideSound();
        } catch {}
      }
      return true;
    }, []);

    // 슬라이드 트랜지션 트리거 (연타 방지)
    const handleSlideTransition = useCallback((direction: 'prev' | 'next', onMidpoint: () => void): boolean => {
      if (slideAnimRef.current?.active) {
        return false;
      }
      slideAnimRef.current = {
        active: true,
        phase: 'EXIT',
        direction,
        progress: 0,
        onMidpoint,
      };
      try {
        soundEngine.playTileSlideSound();
      } catch {}
      return true;
    }, []);

    useImperativeHandle(ref, () => ({
      shake: handleTriggerShake,
      slideTransition: handleSlideTransition,
    }));

    // ── 기억구슬 컨트롤러 생성 · 해제 ──
    const applyOrbQuality = (ctrl: OrbJarController) => {
      const q = qualityRef.current;
      const r = rendererRef.current;
      const sm = sceneManagerRef.current;
      const container = containerRef.current;
      if (!q || !r || !sm || !container) return;
      const tier = q.current;
      const dpr = Math.min(window.devicePixelRatio || 1, tier.dprCap);
      r.setPixelRatio(dpr);
      r.setSize(container.clientWidth || 360, container.clientHeight || 480);
      ctrl.setQuality(tier);
      ctrl.setViewport(container.clientWidth || 360, container.clientHeight || 480, dpr);
      const sh = sm.sunLight.shadow;
      if (sh.mapSize.width !== tier.shadowSize) {
        sh.mapSize.set(tier.shadowSize, tier.shadowSize);
        sh.map?.dispose();
        sh.map = null;
      }
    };

    const createOrbController = (jarGroup: THREE.Group): OrbJarController | null => {
      const sm = sceneManagerRef.current;
      const r = rendererRef.current;
      if (!sm || !r) return null;
      const o = orbRef.current;
      const isMobile = window.innerWidth < 768 || /iPhone|iPad|Android/i.test(navigator.userAgent);
      const ctrl = new OrbJarController({
        scene: sm.scene,
        camera: sm.camera,
        renderer: r,
        jarGroup,
        tuning: o?.tuning ?? tuningOf(DEFAULT_ORB_DESIGN),
        backdrop: o?.backdrop ?? 'warm',
        isMobile,
      });
      ctrl.speed = o?.speed ?? 1;
      ctrl.reducedMotion = o?.reducedMotion ?? prefersReduced.current;
      if (o?.photoMode) ctrl.setPhotoMode(o.photoMode);
      ctrl.setPhotoResolver(o?.photoResolver);
      ctrl.setThumbResolver(o?.thumbResolver);
      ctrl.onPhase = (p) => setOrbPhase(p);
      ctrl.onCard = (rec, visible) => {
        if (rec && visible) {
          const hs = ctrl.heroScreen();
          setOrbCardTop(Math.round(hs.y + hs.r + 14));
          setOrbCard({ record: rec, visible: true });
        } else setOrbCard((prev) => (prev ? { ...prev, visible: false } : null));
      };
      ctrl.onPhoto = (s) => setOrbPhoto(s);
      ctrl.onPhotoIndex = (index, count) => setOrbPhotoIdx({ index, count });
      ctrl.onImpact = (s) => {
        if (s > 0.12 && (optionsRef.current.soundEnabled ?? true)) soundEngine.playGlassTink(s * 0.55);
      };
      ctrl.onBirthChime = () => {
        soundEngine.playGlassTink(0.8, true);
        hapticFeedback.light();
      };
      const q = new AdaptiveQuality(AdaptiveQuality.initialFor(isMobile, navigator.hardwareConcurrency || 4));
      if (o?.forceTier !== undefined && o.forceTier !== null) q.forced = o.forceTier;
      q.onChange = () => applyOrbQuality(ctrl);
      qualityRef.current = q;
      orbCtrlRef.current = ctrl;
      applyOrbQuality(ctrl);
      o?.onController?.(ctrl, {
        renderer: r,
        quality: q,
        perf: perfRef.current,
        pickRandom: () => pickRandomRef.current(),
        startBirth: (id: string) => ctrl.startBirth(id),
      });
      return ctrl;
    };

    const disposeOrbController = () => {
      const ctrl = orbCtrlRef.current;
      if (!ctrl) return;
      ctrl.dispose();
      orbCtrlRef.current = null;
      qualityRef.current = null;
      pendingBirthRef.current = null;
      orbRef.current?.onController?.(null, null);
      setOrbCard(null);
      setOrbPhase('idle');
      // 왁스 모드 원래 해상도 정책으로 복귀
      const r = rendererRef.current;
      const container = containerRef.current;
      if (r && container) {
        const isMobile = window.innerWidth < 768;
        r.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
        r.setSize(container.clientWidth || 360, container.clientHeight || 480);
      }
    };

    /** 구슬 모드 내용 반영 (+ 처음 보는 새 일기 구슬은 탄생 연출 대기) */
    const applyOrbRecords = (ctrl: OrbJarController) => {
      const records = pieces.map(orbRecordFromPiece);
      const o = orbRef.current;
      let frozen: string[] = [];
      if (o?.scope && (o.autoBirth ?? true) && ctrl.phase === 'idle') {
        const fresh = findNewborns(
          o.scope,
          records.map((r) => r.id)
        );
        if (fresh.length) {
          // 탄생 연출은 최근 7일 안에 쓰인 가장 새 기록 하나만.
          // 연출하지 않을 것은 지금 '본 것'으로, 연출할 1개는 실제로 시작하는 순간 기록
          // (화면 재생성 · 컨텍스트 복구로 두 번 마운트돼도 연출이 사라지거나 반복되지 않게)
          const now = Date.now();
          const recent = fresh.filter((id) => {
            const t = Date.parse(records.find((r) => r.id === id)?.createdAt || '');
            return Number.isFinite(t) && now - t < 7 * 86400000;
          });
          const chosen = recent.length ? recent[recent.length - 1] : null;
          markSeen(
            o.scope,
            fresh.filter((id) => id !== chosen)
          );
          if (chosen) {
            frozen = [chosen];
            pendingBirthRef.current = chosen;
            pendingBirthAtRef.current = performance.now() + 700;
          }
        }
      }
      ctrl.setRecords(records, frozen);
      queueMicrotask(() => setOrbCount(records.length));
    };

    // 프리뷰 · 설정에서 바뀌는 구슬 옵션 반영 (장면 재생성 없음)
    useEffect(() => {
      const ctrl = orbCtrlRef.current;
      if (!ctrl || !orb) return;
      if (orb.tuning) ctrl.setTuning(orb.tuning);
      if (orb.backdrop) ctrl.applyBackdrop(orb.backdrop);
      if (orb.photoMode) ctrl.setPhotoMode(orb.photoMode);
      ctrl.speed = orb.speed ?? 1;
      ctrl.reducedMotion = orb.reducedMotion ?? prefersReduced.current;
      ctrl.setPhotoResolver(orb.photoResolver);
      ctrl.setThumbResolver(orb.thumbResolver);
      const q = qualityRef.current;
      if (q && (orb.forceTier ?? null) !== q.forced) q.force(orb.forceTier ?? null);
    }, [orb]);

    // pieces 또는 itemStyle(왁스/구슬) 변경 시 씬 전체를 파괴하지 않고 내부 그룹만 안전하게 갱신
    useEffect(() => {
      if (!jarGroupRef.current) return;
      const jarGroup = jarGroupRef.current;

      // 이전 내용물 그룹 제거
      if (waxGroupRef.current) {
        jarGroup.remove(waxGroupRef.current);
        waxGroupRef.current = null;
      }

      if (useOrbs) {
        physicsEngineRef.current = null;
        waxMeshesRef.current = [];
        const ctrl = orbCtrlRef.current ?? createOrbController(jarGroup);
        if (ctrl) applyOrbRecords(ctrl);
        return;
      }
      disposeOrbController();

      if (itemStyle === 'marble') {
        const { marbleGroup, marbleMeshes, marbleObjects } = createGlassMarblesGroup(pieces);
        waxGroupRef.current = marbleGroup;
        waxMeshesRef.current = marbleMeshes;
        jarGroup.add(marbleGroup);

        if (physicsEngineRef.current instanceof MarblePhysicsEngine) {
          physicsEngineRef.current.initBodies(marbleObjects);
        } else {
          physicsEngineRef.current = new MarblePhysicsEngine(marbleObjects);
        }
      } else {
        const { waxGroup, waxMeshes } = createWaxPiecesGroup(pieces);
        waxGroupRef.current = waxGroup;
        waxMeshesRef.current = waxMeshes;
        jarGroup.add(waxGroup);

        if (physicsEngineRef.current instanceof JarPhysicsEngine) {
          physicsEngineRef.current.initBodies(waxMeshes);
        } else {
          physicsEngineRef.current = new JarPhysicsEngine(waxMeshes);
        }
      }

      // 현재 프리뷰 팝업이 열려있다면 새로 갱신된 pieces에서 1:1 매칭되는 최신 일기 데이터로 자동 동기화
      queueMicrotask(() =>
        setSelectedPiece((prev) => {
          if (!prev) return null;
          const matching = pieces.find(
            (p) => (p.diaryId && p.diaryId === prev.diaryId) || p.id === prev.id || p.title === prev.title
          );
          return matching || prev;
        })
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pieces, itemStyle, useOrbs]);

    // 메인 Three.js 캔버스 렌더러 & 씬 라이프사이클 (마운트 시 단 1회만 초기화)
    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      let width = container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 360);
      let height = container.clientHeight || (typeof window !== 'undefined' ? Math.max(window.innerHeight - 100, 480) : 480);
      if (width <= 0) width = 360;
      if (height <= 0) height = 480;

      let renderer: THREE.WebGLRenderer | null = null;
      let sceneManager: SunlightSceneManager | null = null;
      let animationFrameId: number | null = null;
      let resizeObserver: ResizeObserver | null = null;

      try {
        if (!isWebGLAvailable()) {
          queueMicrotask(() => setWebglUnavailable(true));
          return;
        }

        renderer = tryCreateWebGLRenderer(canvas);
        if (!renderer) {
          queueMicrotask(() => setWebglUnavailable(true));
          return;
        }

        queueMicrotask(() => setWebglUnavailable(false));
        renderer.setSize(width, height);
        // 모바일 사파리 과열 및 프레임드랍 방지: 모바일은 1.5x 캡으로 GPU 부하 44% 감소 (육안 화질 동일)
        const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;

        // 조명 & 씬 매니저 (PMREM 스튜디오 환경맵 포함)
        sceneManager = new SunlightSceneManager(width, height, renderer);
        sceneManagerRef.current = sceneManager;

        // 단일 겹 유리병 생성 (코르크 마개 열림/닫힘 지원)
        const { jarGroup, setCorkOpen } = createGlassJarGroup({ isCorkOpen: options.isCorkOpen });
        jarGroupRef.current = jarGroup;
        setCorkOpenRef.current = setCorkOpen;

        rendererRef.current = renderer;
        perfRef.current.mountedAt = performance.now();
        perfRef.current.firstFrameMs = null;

        // 초기 내용물 그룹 생성 (실링 왁스 vs 기억구슬 vs 기존 유리구슬[프리뷰 비교용])
        if (useOrbs) {
          sceneManager.scene.add(jarGroup);
          const ctrl = createOrbController(jarGroup);
          if (ctrl) applyOrbRecords(ctrl);
        } else if ((optionsRef.current.itemStyle ?? 'wax') === 'marble') {
          const { marbleGroup, marbleMeshes, marbleObjects } = createGlassMarblesGroup(pieces);
          waxGroupRef.current = marbleGroup;
          waxMeshesRef.current = marbleMeshes;
          jarGroup.add(marbleGroup);
          sceneManager.scene.add(jarGroup);
          physicsEngineRef.current = new MarblePhysicsEngine(marbleObjects);
        } else {
          const { waxGroup, waxMeshes } = createWaxPiecesGroup(pieces);
          waxGroupRef.current = waxGroup;
          waxMeshesRef.current = waxMeshes;
          jarGroup.add(waxGroup);
          sceneManager.scene.add(jarGroup);
          physicsEngineRef.current = new JarPhysicsEngine(waxMeshes);
        }

        let lastTime = performance.now();

        // 애니메이션 렌더 루프 (백그라운드 탭 또는 비가시 상태일 때 연산 스킵하여 GPU/배터리 절약)
        const animate = (currentTime: number) => {
          animationFrameId = requestAnimationFrame(animate);

          if (typeof document !== 'undefined' && document.hidden) {
            lastTime = currentTime;
            return;
          }

          const deltaTime = (currentTime - lastTime) * 0.001;
          lastTime = currentTime;

          // 3D 슬라이드 트랜지션 연산 (책상은 고정되어 있고 병만 책상 위를 스르륵 미끄러짐)
          if (slideAnimRef.current && slideAnimRef.current.active) {
            const anim = slideAnimRef.current;
            const speed = anim.phase === 'EXIT' ? 3.6 : 3.2;
            anim.progress += deltaTime * speed;

            const maxSlideDist = 13.5;

            if (anim.phase === 'EXIT') {
              const t = Math.min(anim.progress, 1);
              const eased = t * t * t; // 출발 시 부드러운 가속 (easeInCubic)
              const sign = anim.direction === 'next' ? -1 : 1;
              slideOffsetXRef.current = sign * maxSlideDist * eased;
              slideTiltZRef.current = -sign * 0.07 * eased;

              if (anim.progress >= 1) {
                try {
                  anim.onMidpoint?.();
                } catch (err) {
                  console.warn('Slide midpoint error:', err);
                }
                anim.phase = 'ENTER';
                anim.progress = 0;
                targetRotationYRef.current = 0;
                rotationYRef.current = 0;
              }
            } else if (anim.phase === 'ENTER') {
              const t = Math.min(anim.progress, 1);
              const eased = 1 - Math.pow(1 - t, 3); // 도착 시 부드러운 감속 안착 (easeOutCubic)
              const sign = anim.direction === 'next' ? 1 : -1;
              slideOffsetXRef.current = sign * maxSlideDist * (1 - eased);
              slideTiltZRef.current = sign * 0.07 * (1 - eased);

              if (anim.progress >= 1) {
                slideOffsetXRef.current = 0;
                slideTiltZRef.current = 0;
                anim.active = false;
              }
            }
          } else {
            slideOffsetXRef.current = 0;
            slideTiltZRef.current = 0;
          }

          // 물리 시뮬레이션 갱신 (흔들림 및 연속 텀블링 낙하 — 왁스/구슬 전환 시에도 최신 엔진 참조)
          const activePhysics = physicsEngineRef.current;
          const orbCtrl = orbCtrlRef.current;
          if (orbCtrl) {
            // 기억구슬: 물리는 컨트롤러가 렌더 직전에 갱신, 병 흔들림 오프셋만 여기서 반영
            const so = orbCtrl.shakeOffset;
            jarGroup.position.x = so.x + slideOffsetXRef.current;
            jarGroup.position.y = -2.342 + so.y;
            jarGroup.position.z = so.z;
          } else if (activePhysics) {
            activePhysics.update(deltaTime);

            // 병 자체의 탄성 흔들림 오프셋 + 슬라이드 미끄러짐 반영 (책상 상판 -2.35와 Z-fighting 방지를 위해 -2.342 기준)
            jarGroup.position.x = activePhysics.shakeOffset.x + slideOffsetXRef.current;
            jarGroup.position.y = -2.342 + activePhysics.shakeOffset.y;
            jarGroup.position.z = activePhysics.shakeOffset.z;
          } else {
            jarGroup.position.x = slideOffsetXRef.current;
            jarGroup.position.y = -2.342;
            jarGroup.position.z = 0;
          }

          // 자동 회전 (옵션 명시적으로 활성화된 경우만)
          const currentOpts = optionsRef.current;
          if (!isDraggingRef.current && (currentOpts.autoRotate ?? false)) {
            targetRotationYRef.current += 0.003;
          }

          // 손을 뗐을 때 자연스러운 관성 감속 (Inertial deceleration)
          if (!isDraggingRef.current && Math.abs(dragInertiaRef.current) > 0.0001) {
            targetRotationYRef.current += dragInertiaRef.current;
            dragInertiaRef.current *= 0.93; // 93%로 부드럽게 지수 감속
          }

          // 손끝과 즉각적으로 일체화되는 부드러운 회전 보간 (횡방향 Y축만 회전)
          rotationYRef.current += (targetRotationYRef.current - rotationYRef.current) * 0.22;

          jarGroup.rotation.y = rotationYRef.current;
          jarGroup.rotation.x = 0; // 하이앵글 시점에서 위아래 회전 완전 고정 (왁스 돌출 방지)
          jarGroup.rotation.z = slideTiltZRef.current;

          if (orbCtrl) {
            orbCtrl.update(deltaTime);
            // 탄생 연출 대기 중인 새 구슬: 병이 먼저 보인 뒤 (슬라이드 · 선택 중이 아닐 때) 시작
            const pend = pendingBirthRef.current;
            if (pend && orbCtrl.phase === 'idle' && !slideAnimRef.current?.active && currentTime >= pendingBirthAtRef.current) {
              pendingBirthRef.current = null;
              const scope = orbRef.current?.scope;
              if (orbCtrl.startBirth(pend) && scope) markSeen(scope, [pend]);
            }
          }

          // 프레임 측정 (HUD · 적응형 품질)
          const perf = perfRef.current;
          const frameMs = deltaTime * 1000;
          perf.frameMs = perf.frameMs * 0.9 + frameMs * 0.1;
          perf.fps = perf.frameMs > 0 ? 1000 / perf.frameMs : 0;
          if (orbCtrl && qualityRef.current) qualityRef.current.sample(currentTime, frameMs);

          // 구슬 모드 · 정지 상태(물리 · 드래그 · 슬라이드 · 선택 없음)에서는 30fps 로 그려 배터리 · 발열 절약
          // (내부 빛 흐름이 아주 느려서 육안 차이가 없음)
          const idle =
            !!orbCtrl &&
            orbCtrl.phase === 'idle' &&
            !orbCtrl.physics.isActive &&
            !isDraggingRef.current &&
            Math.abs(dragInertiaRef.current) < 0.0001 &&
            Math.abs(targetRotationYRef.current - rotationYRef.current) < 0.0005 &&
            !slideAnimRef.current?.active;
          skipNextRef.current = idle ? !skipNextRef.current : false;
          if (idle && skipNextRef.current) return;

          if (sceneManager) {
            sceneManager.update(currentTime);
            renderer?.render(sceneManager.scene, sceneManager.camera);
            if (perf.firstFrameMs === null) {
              perf.firstFrameMs = performance.now() - perf.mountedAt;
              setIsFirstFrameRendered(true);
            }
          }
        };

        animationFrameId = requestAnimationFrame(animate);

        // 창 크기 반응형 리사이즈 핸들러
        const handleResize = () => {
          if (!container || !renderer || !sceneManager) return;
          const newWidth = container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 360);
          const newHeight = container.clientHeight || (typeof window !== 'undefined' ? Math.max(window.innerHeight - 100, 480) : 480);
          if (newWidth <= 0 || newHeight <= 0) return;

          renderer.setSize(newWidth, newHeight);
          sceneManager.resize(newWidth, newHeight);
          orbCtrlRef.current?.setViewport(newWidth, newHeight, renderer.getPixelRatio());
        };

        // WebGL 컨텍스트 손실(메모리 압박 · 백그라운드 전환 등) → 루프 정지, 복구되면 장면을 다시 만든다
        const handleContextLost = (ev: Event) => {
          ev.preventDefault();
          if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        };
        const handleContextRestored = () => {
          setRetryKey((k) => k + 1);
        };
        canvas.addEventListener('webglcontextlost', handleContextLost, false);
        canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

        // 긴 작업(50ms+) 계측 — 프리뷰 HUD 용 (지원 브라우저만)
        let longTaskObserver: PerformanceObserver | null = null;
        try {
          if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
            longTaskObserver = new PerformanceObserver((list) => {
              for (const e of list.getEntries()) {
                perfRef.current.longTasks += 1;
                perfRef.current.longTaskMs = Math.max(perfRef.current.longTaskMs, e.duration);
              }
            });
            longTaskObserver.observe({ entryTypes: ['longtask'] });
          }
        } catch {
          longTaskObserver = null;
        }

        resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(container);

        // 자이로스코프 기울기 연동 (명시적으로 켜져 있을 때만 수평 회전)
        const handleDeviceOrientation = (event: DeviceOrientationEvent) => {
          if (!optionsRef.current.enableGyroscope || isDraggingRef.current) return;
          const gamma = event.gamma ?? 0;
          targetRotationYRef.current += gamma * 0.0004;
        };

        if (window.DeviceOrientationEvent && optionsRef.current.enableGyroscope) {
          window.addEventListener('deviceorientation', handleDeviceOrientation);
        }

        return () => {
          if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
          resizeObserver?.disconnect();
          longTaskObserver?.disconnect();
          canvas.removeEventListener('webglcontextlost', handleContextLost);
          canvas.removeEventListener('webglcontextrestored', handleContextRestored);
          if (window.DeviceOrientationEvent) {
            window.removeEventListener('deviceorientation', handleDeviceOrientation);
          }
          disposeOrbController();
          sceneManager?.dispose();
          renderer?.dispose();
          rendererRef.current = null;
          sceneManagerRef.current = null;
          jarGroupRef.current = null;
        };
      } catch (err) {
        console.warn('WebGL init error:', err);
        queueMicrotask(() => setWebglUnavailable(true));
        return () => {
          if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
          resizeObserver?.disconnect();
          sceneManager?.dispose();
          renderer?.dispose();
        };
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [retryKey]);

    // 마우스/터치 다운
    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (selectedPiece || slideAnimRef.current?.active) return; // 모달이 떠있거나 슬라이드 중일 때는 조작 차단
      const oc = orbCtrlRef.current;
      if (oc && (oc.phase === 'closing' || oc.phase === 'birth')) return;
      // 꺼낸 구슬이 있으면 드래그는 병이 아니라 그 구슬을 돌린다
      dragHeroRef.current = !!oc && (oc.phase === 'opening' || oc.phase === 'open');
      isDraggingRef.current = true;
      setIsInteracting(true);
      dragInertiaRef.current = 0; // 터치 시 즉시 이전 회전 관성 멈춤
      lastPointerXRef.current = e.clientX;
      lastPointerYRef.current = e.clientY;
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };

    // 마우스/터치 이동 (횡방향 수평 회전만 100% 매끄럽게 추종)
    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (selectedPiece) return;
      if (isDraggingRef.current) {
        const dx = e.clientX - lastPointerXRef.current;
        const dy = e.clientY - lastPointerYRef.current;
        lastPointerXRef.current = e.clientX;
        lastPointerYRef.current = e.clientY;
        if (dragHeroRef.current) {
          orbCtrlRef.current?.rotateHero(dx, dy);
          return;
        }

        const sensitivity = 0.0075;
        targetRotationYRef.current += dx * sensitivity;
        // 위아래 회전(dy)은 완전히 배제하여 왁스가 바닥 밑으로 삐져나오지 않도록 차단

        // 손을 뗐을 때 자연스럽게 이어질 회전 관성 속도 보존
        dragInertiaRef.current = dx * sensitivity * 0.75;
        return;
      }

      // 드래그 중이 아닐 때는 호버 레이캐스트 감지 (1:1 마우스오버 피드백)
      const canvas = canvasRef.current;
      const sceneManager = sceneManagerRef.current;
      const oc = orbCtrlRef.current;
      if (oc && canvas && e.pointerType === 'mouse') {
        const rect = canvas.getBoundingClientRect();
        const hit = oc.pick(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
        if (hit >= 0 !== isHoveringWax) setIsHoveringWax(hit >= 0);
        return;
      }
      if (!canvas || !sceneManager || waxMeshesRef.current.length === 0) return;

      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(x, y), sceneManager.camera);
      const intersects = raycaster.intersectObjects(waxMeshesRef.current, false);

      if (intersects.length > 0) {
        const hit = intersects[0].object as THREE.Mesh;
        if (hit && hoveredMeshRef.current !== hit) {
          if (hoveredMeshRef.current && (hoveredMeshRef.current.material as THREE.MeshStandardMaterial)?.emissive) {
            (hoveredMeshRef.current.material as THREE.MeshStandardMaterial).emissive.setHex(0x000000);
          }
          if (hit.material && (hit.material as THREE.MeshStandardMaterial)?.emissive) {
            (hit.material as THREE.MeshStandardMaterial).emissive.setHex(0x442211);
          }
          hoveredMeshRef.current = hit;
          setIsHoveringWax(true);
        }
      } else {
        if (hoveredMeshRef.current) {
          if (hoveredMeshRef.current.material && (hoveredMeshRef.current.material as THREE.MeshStandardMaterial)?.emissive) {
            (hoveredMeshRef.current.material as THREE.MeshStandardMaterial).emissive.setHex(0x000000);
          }
          hoveredMeshRef.current = null;
          setIsHoveringWax(false);
        }
      }
    };

    // 마우스/터치 업 (정확한 1:1 레이캐스팅 선택)
    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (selectedPiece) return;
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setIsInteracting(false);

      const deltaDist = Math.hypot(
        e.clientX - pointerDownPosRef.current.x,
        e.clientY - pointerDownPosRef.current.y
      );
      const deltaTime = e.timeStamp - pointerDownPosRef.current.time;

      // 8px 미만 이동 & 450ms 이하 클릭/탭인 경우에만 1:1 피킹 수행
      const wasHeroDrag = dragHeroRef.current;
      dragHeroRef.current = false;
      if (deltaDist < 8 && deltaTime < 450) {
        if (!wasHeroDrag) dragInertiaRef.current = 0; // 탭 클릭 시에는 관성 회전 방지
        if (orbCtrlRef.current) handleOrbTap(e.clientX, e.clientY, e.timeStamp);
        else handleRaycastPick(e.clientX, e.clientY);
      } else if (wasHeroDrag) {
        dragInertiaRef.current = 0;
      }

      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
    };

    const lastPickTimeRef = useRef<number>(0);
    const dragHeroRef = useRef(false);

    /** 기억구슬 탭: 병 속 구슬 꺼내기 / 꺼낸 구슬 바깥을 탭하면 돌려놓기 */
    const handleOrbTap = (clientX: number, clientY: number, now: number) => {
      const oc = orbCtrlRef.current;
      const canvas = canvasRef.current;
      if (!oc || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (oc.phase === 'open' || oc.phase === 'opening') {
        const hs = oc.heroScreen();
        const d = Math.hypot(clientX - rect.left - hs.x, clientY - rect.top - hs.y);
        if (d > hs.r * 1.05) closeOrb();
        // 구슬 안을 톡 → 담긴 다음 사진으로 (여러 장일 때)
        else if (oc.hitHero(clientX - rect.left, clientY - rect.top) && oc.nextPhoto(1)) hapticFeedback.light();
        return;
      }
      if (oc.phase !== 'idle') return;

      if (now - lastPickTimeRef.current < 250) return;
      lastPickTimeRef.current = now;
      const i = oc.pick(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      if (i < 0) return;
      if (oc.select(i)) {
        hapticFeedback.light();
        if (optionsRef.current.soundEnabled ?? true) soundEngine.playGlassTink(0.7);
        const rec = oc.records[i];
        if (rec && orbRef.current?.scope) pushRecent(orbRef.current.scope, rec.id);
      }
    };

    const closeOrb = useCallback(() => {
      const oc = orbCtrlRef.current;
      if (!oc) return;
      oc.close();
      if (optionsRef.current.soundEnabled ?? true) soundEngine.playGlassTink(0.35);
    }, []);

    /** 기억 하나 꺼내보기: 열람 가능한 구슬 중 최근에 꺼낸 것은 쉬게 하고 무작위 1개 */
    useEffect(() => {
      pickRandomRef.current = () => {
        const oc = orbCtrlRef.current;
        if (!oc || oc.phase !== 'idle' || slideAnimRef.current?.active) return false;
        const scope = orbRef.current?.scope ?? 'preview';
        const rec = pickMemory(oc.records, loadRecent(scope));
        if (!rec) return false;
        const i = oc.indexOf(rec.id);
        if (!oc.select(i, 450)) return false;
        pushRecent(scope, rec.id);
        hapticFeedback.light();
        if (optionsRef.current.soundEnabled ?? true) soundEngine.playGlassTink(0.5, true);
        return true;
      };
    });

    // 정확한 1:1 왁스 조각 레이캐스팅 선택 함수
    const handleRaycastPick = (clientX: number, clientY: number) => {
      if (selectedPiece) return; // 모달이 열려있으면 중복 피킹 절대 차단
      const now = Date.now();
      if (now - lastPickTimeRef.current < 250) return;
      lastPickTimeRef.current = now;

      const canvas = canvasRef.current;
      const sceneManager = sceneManagerRef.current;
      if (!canvas || !sceneManager || waxMeshesRef.current.length === 0) return;

      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(x, y), sceneManager.camera);

      // 시각적으로 보이는 왁스 코인 메쉬 자체를 정확히 직접 검출
      const intersects = raycaster.intersectObjects(waxMeshesRef.current, false);

      if (intersects.length > 0) {
        // 가장 앞쪽에서 클릭된 1:1 대응 왁스 조각
        const hitMesh = intersects[0].object as THREE.Mesh;
        if (hitMesh && hitMesh.userData && hitMesh.userData.title) {
          const pieceData = hitMesh.userData as WaxPieceData;
          modalOpenedAtRef.current = Date.now();
          setSelectedPiece(pieceData);
          if (onSelectPiece) onSelectPiece(pieceData);
          try {
            soundEngine.playStampThudSound();
          } catch {}
        }
      }
      // 아무 왁스도 맞지 않은 빈 유리나 바깥 영역 클릭 시에는 일기 창을 절대 띄우지 않음!
    };

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-full min-h-[460px] flex flex-col items-center justify-center select-none touch-none ${className}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          cursor: isInteracting ? 'grabbing' : isHoveringWax ? 'pointer' : 'grab',
        }}
      >
        {/* WebGL 가속 비활성화 시 2.5D 인터랙티브 호환 뷰 표시 */}
        {webglUnavailable ? (
          <Jar2DFallbackView
            pieces={pieces}
            autoRotate={options.autoRotate ?? true}
            isInteracting={isInteracting}
            onSelectPiece={(piece) => {
              modalOpenedAtRef.current = Date.now();
              setSelectedPiece(piece);
              if (onSelectPiece) onSelectPiece(piece);
            }}
            onRetry={() => {
              queueMicrotask(() => setWebglUnavailable(false));
              setRetryKey((k) => k + 1);
            }}
          />
        ) : (
          <>
            <canvas ref={canvasRef} className="w-full h-full block" />
            <div
              aria-hidden={isFirstFrameRendered}
              data-testid="jar-3d-loading"
              className={`absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-[#F8F5EE] via-[#F3EDE2] to-[#EBE2D4] text-stone-600 transition-opacity duration-300 ${
                isFirstFrameRendered ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <div className="w-8 h-8 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
              <span className="text-xs font-serif-warm font-medium">
                {options.itemStyle === 'marble'
                  ? '3D 기억구슬을 준비하는 중...'
                  : '3D 유리병을 준비하는 중...'}
              </span>
            </div>
          </>
        )}

        {/* 상단 우측 햇살 조명 인디케이터 배지 */}
        {showSunlightBadge && (
          <div className="absolute top-4 right-4 pointer-events-none flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50/80 backdrop-blur-md border border-amber-200/60 shadow-sm text-xs text-amber-900 font-medium">
            <span className="w-2 h-2 rounded-full bg-amber-600" />
            <span>
              {webglUnavailable
                ? '앤틱 책상 (2.5D 호환 모드)'
                : '앤틱 책상 위의 온기 병'}
            </span>
          </div>
        )}

        {/* 캔버스 내 '병 흔들기 (위치 섞기)' 퀵 버튼 (외부 버튼이 없을 때만 표시) */}
        {showInternalShakeButton && (
          <div className="absolute top-4 left-4 z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleTriggerShake();
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-stone-900/60 hover:bg-stone-900/80 active:scale-95 backdrop-blur-md border border-white/20 text-white text-xs font-medium shadow-md transition-all cursor-pointer"
              title="병을 흔들어 묻혀 있는 왁스 조각들을 무작위로 섞습니다"
            >
              <span>🎲</span>
              <span>병 흔들기</span>
            </button>
          </div>
        )}

        {/* 조작 힌트 */}
        {showHint && (
          <div className="absolute bottom-4 inset-x-0 mx-auto w-fit pointer-events-none px-4 py-1.5 rounded-full bg-stone-900/50 backdrop-blur-md border border-white/20 text-white/90 text-xs tracking-tight shadow-md transition-opacity duration-300">
            👆 병을 좌우로 돌리고, 원하는 왁스 조각을 눌러보세요
          </div>
        )}

        {/* ── 기억구슬: 개수 · 기억 하나 꺼내보기 (좌측 상단, 선택 · 탄생 중에는 숨김) ── */}
        {useOrbs && !webglUnavailable && orbCount > 0 && (
          <div
            className="absolute top-4 left-4 z-20 flex items-center gap-1.5 transition-opacity duration-300"
            style={{
              opacity: orbPhase === 'idle' ? 1 : 0,
              pointerEvents: orbPhase === 'idle' ? 'auto' : 'none',
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              data-testid="orb-random"
              onClick={() => pickRandomRef.current()}
              className="h-8 pl-2.5 pr-3 rounded-full bg-white/90 border border-stone-200/90 shadow-sm backdrop-blur-md text-[11px] font-serif-warm font-bold text-[#6B1724] flex items-center gap-1 active:scale-95 transition-transform"
            >
              <span aria-hidden="true">✧</span>
              <span>기억 하나 꺼내보기</span>
            </button>
            <span
              className="h-8 px-2.5 rounded-full bg-white/70 border border-stone-200/70 text-[10.5px] text-stone-600 flex items-center"
              aria-label={`이 병의 기억구슬 ${orbCount}개`}
            >
              {orbCount}개
            </span>
          </div>
        )}

        {useOrbs && orbCard && (
          <OrbMemoryCard
            record={orbCard.record}
            visible={orbCard.visible}
            top={orbCardTop}
            photoStatus={orbPhoto}
            photoIndex={orbPhotoIdx}
            onPhotoStep={(step) => orbCtrlRef.current?.nextPhoto(step)}
            onClose={closeOrb}
            onOpenDiary={
              onOpenDiaryPiece
                ? () => {
                    const piece = pieces.find((p) => (p.diaryId || p.id) === orbCard.record.id);
                    if (!piece) return;
                    // 일기 화면으로 넘어가기 전에 구슬은 즉시 병으로 (돌아왔을 때 상태가 꼬이지 않게)
                    orbCtrlRef.current?.resetInteraction();
                    setOrbCard(null);
                    onOpenDiaryPiece(piece);
                  }
                : undefined
            }
          />
        )}

        {useOrbs && orbPhase === 'birth' && (
          <button
            type="button"
            data-testid="orb-birth-skip"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={() => orbCtrlRef.current?.skipBirth()}
            className="absolute z-30 right-4 px-3 py-1.5 rounded-full bg-white/15 border border-white/30 text-[11px] text-[#FFF4E6] backdrop-blur-md"
            style={{ bottom: 'max(20px, env(safe-area-inset-bottom))' }}
          >
            건너뛰기
          </button>
        )}

        {/* 선택된 왁스 조각 프리뷰 팝업 창 (애니메이션, 날짜 단독 중앙 정렬, 일기 연결) */}
        {selectedPiece && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-stone-950/50 backdrop-blur-sm transition-all"
            style={{ animation: 'previewBackdropFade 0.22s ease-out forwards' }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (Date.now() - modalOpenedAtRef.current < 350) return;
              setSelectedPiece(null);
            }}
          >
            <style>{`
              @keyframes previewBackdropFade {
                from { opacity: 0; }
                to { opacity: 1; }
              }
              @keyframes previewModalPop {
                from { opacity: 0; transform: scale(0.9) translateY(14px); }
                to { opacity: 1; transform: scale(1) translateY(0); }
              }
            `}</style>
            <div
              className="w-full max-w-xs p-5 bg-[#FFFDF9] rounded-2xl shadow-2xl border border-[#E8DFC8] text-stone-800 space-y-3.5 transform transition-all paper-texture"
              style={{
                animation: 'previewModalPop 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards',
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerMove={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              {/* 상단: 날짜만 단독 중앙 정렬 (왁스 색상 텍스트 표시 제거) */}
              <div className="flex items-center justify-center pb-0.5 border-b border-[#F0E8D8]">
                <span className="text-xs font-serif-warm tracking-widest text-stone-500 font-medium">
                  {selectedPiece.date}
                </span>
              </div>

              {/* 사진 썸네일 (일기에 사진이 등록되어 있을 때 표시) */}
              {selectedPiece.photoUrl && (
                <div className="w-full h-36 rounded-xl overflow-hidden bg-stone-100 border border-stone-200/80 shadow-inner relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={selectedPiece.photoUrl}
                    alt={selectedPiece.title}
                    className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
                  />
                </div>
              )}

              {/* 제목 & 작성자 */}
              <div className="pt-0.5">
                <h4 className="font-serif-warm font-bold text-base text-stone-900 leading-snug break-keep">
                  {selectedPiece.title}
                </h4>
                <p className="text-xs text-stone-600 mt-1 font-sans-ui flex items-center justify-between">
                  <span>
                    기록자: <span className="font-semibold text-amber-800">{selectedPiece.authorName}</span>
                  </span>
                </p>
              </div>

              {/* 하단 액션 버튼 영역 */}
              <div className="pt-2 border-t border-[#E8DFC8] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPiece(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-600 transition-colors cursor-pointer"
                >
                  닫기
                </button>

                {onOpenDiaryPiece ? (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (Date.now() - modalOpenedAtRef.current < 350) return;
                      if (selectedPiece) {
                        const pieceToOpen = selectedPiece;
                        setSelectedPiece(null);
                        onOpenDiaryPiece(pieceToOpen);
                      }
                    }}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-xs font-serif-warm font-bold flex items-center justify-center gap-1 shadow-sm active:scale-95 transition-all cursor-pointer"
                  >
                    <span>일기 펼쳐보기</span>
                    <span>→</span>
                  </button>
                ) : (
                  <span className="text-[10px] text-stone-400">1:1 연결된 온기 조각</span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
);

MemoryJarCanvas.displayName = 'MemoryJarCanvas';

/**
 * 2.5D 호환 뷰 (WebGL 미지원 시 작동)
 */
interface Jar2DFallbackViewProps {
  pieces: WaxPieceData[];
  autoRotate: boolean;
  isInteracting: boolean;
  onSelectPiece: (piece: WaxPieceData) => void;
  onRetry: () => void;
}

const Jar2DFallbackView: React.FC<Jar2DFallbackViewProps> = ({
  pieces,
  autoRotate,
  onSelectPiece,
  onRetry,
}) => {
  const [shuffledPieces, setShuffledPieces] = useState<WaxPieceData[]>(pieces);
  const [rotationAngle, setRotationAngle] = useState(0);

  useEffect(() => {
    queueMicrotask(() => setShuffledPieces(pieces));
  }, [pieces]);

  useEffect(() => {
    if (!autoRotate) return;
    const interval = setInterval(() => {
      setRotationAngle((prev) => (prev + 0.8) % 360);
    }, 30);
    return () => clearInterval(interval);
  }, [autoRotate]);

  // 호환 모드 흔들기
  const handleShuffle = () => {
    try {
      soundEngine.playTileSlideSound();
    } catch {}
    setShuffledPieces((prev) => [...prev].sort(() => Math.random() - 0.5));
  };

  return (
    <div data-testid="jar-2d-fallback" className="relative w-full h-full flex flex-col items-center justify-center overflow-hidden p-6">
      {/* 우측 상단 따스한 오후 햇살 은은한 앰비언트 (파티클 제거) */}
      <div className="absolute -top-12 -right-12 w-80 h-80 rounded-full bg-gradient-to-br from-amber-200/25 via-amber-400/10 to-transparent blur-3xl pointer-events-none" />

      {/* 2.5D 유리병 실루엣 컨테이너 */}
      <div className="relative w-56 sm:w-64 h-96 flex flex-col items-center justify-end z-10">
        {/* 상단 코르크 마개 */}
        <div className="w-20 h-8 bg-gradient-to-b from-[#A07855] via-[#8C6747] to-[#6E4F35] rounded-t-md border border-[#5A402A] shadow-md z-10 relative">
          <div className="absolute inset-x-2 top-1 h-1 rounded-full bg-amber-200/30 blur-[0.5px]" />
        </div>

        {/* 병목 황동 링 */}
        <div className="w-24 h-3 bg-gradient-to-r from-[#D4AF37] via-[#F3E5AB] to-[#AA771C] rounded-sm border border-[#8C6212] shadow-sm z-10" />

        {/* 병목 유리 곡면 */}
        <div className="w-24 h-8 bg-gradient-to-b from-white/20 to-white/10 border-x border-white/40 backdrop-blur-[2px]" />

        {/* 유리병 본체 */}
        <div className="relative w-full h-72 rounded-[2.5rem] bg-gradient-to-br from-white/25 via-white/10 to-amber-100/10 border-2 border-white/40 shadow-2xl backdrop-blur-[3px] overflow-hidden flex flex-col justify-end p-4">
          {/* 유리 하이라이트 빛반사 라인 */}
          <div className="absolute top-4 left-6 w-3 h-48 rounded-full bg-gradient-to-b from-white/60 via-white/20 to-transparent blur-[1px] transform -rotate-3 pointer-events-none" />
          <div className="absolute top-6 right-8 w-2 h-40 rounded-full bg-gradient-to-b from-amber-100/40 via-white/10 to-transparent blur-[1px] transform rotate-2 pointer-events-none" />

          {/* 내부 왁스 조각들이 층층이 담긴 공간 */}
          <div className="relative w-full h-44 flex flex-wrap content-end justify-center gap-1.5 p-2 z-10">
            {shuffledPieces.map((piece, index) => {
              const rad = ((rotationAngle + index * 45) * Math.PI) / 180;
              const scale = 0.85 + Math.sin(rad) * 0.15;
              const opacity = 0.75 + Math.cos(rad) * 0.25;

              return (
                <button
                  key={piece.id || index}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPiece(piece);
                  }}
                  title={`${piece.authorName} - ${piece.title}`}
                  className="group relative cursor-pointer transform transition-transform active:scale-90"
                  style={{
                    transform: `scale(${scale})`,
                    opacity,
                  }}
                >
                  <div
                    className="w-10 h-10 rounded-full shadow-lg border border-white/30 flex items-center justify-center transform transition-transform group-hover:scale-110"
                    style={{
                      backgroundColor: piece.color,
                      boxShadow: `0 4px 12px ${piece.color}66`,
                    }}
                  >
                    <span className="text-[10px] text-white/90 font-serif font-bold">溫</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 두툼한 유리병 바닥 베이스 */}
          <div className="absolute inset-x-0 bottom-0 h-4 bg-white/25 border-t border-white/30" />
        </div>

        {/* 바닥 그림자 */}
        <div className="w-52 h-4 rounded-full bg-black/50 blur-md mt-1" />
      </div>

      {/* 앤틱 원목 책상 상판 (2.5D 다크 데스크 베이스) */}
      <div className="relative w-full max-w-sm h-7 -mt-2 rounded-t-xl bg-gradient-to-r from-[#1C0D05] via-[#261308] to-[#170B04] border-t-2 border-[#4A2612] shadow-2xl flex items-center justify-center overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-[1px] bg-[#D7A573]/20" />
        <div className="text-[10px] text-[#A67C52]/40 font-serif-warm tracking-wider select-none">
          antique wooden desk
        </div>
      </div>

      {/* WebGL 하드웨어 가속 설정 안내 카드 */}
      <div className="mt-4 max-w-xs p-3 rounded-xl bg-amber-950/60 border border-amber-700/50 backdrop-blur-md text-[11px] text-amber-200/90 space-y-1.5 text-center">
        <p className="font-semibold text-amber-300">
          ⚠️ 브라우저 WebGL 가속 비활성화 감지
        </p>
        <p className="text-stone-300 text-[10.5px] leading-relaxed">
          현재 브라우저의 하드웨어 가속이 꺼져 있어 <strong>2.5D 호환 모드</strong>로 구동 중입니다.
        </p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleShuffle}
            className="px-2.5 py-1 rounded-md bg-stone-800 hover:bg-stone-700 text-stone-200 text-[10.5px] transition-colors"
          >
            🎲 위치 섞기
          </button>
          <button
            type="button"
            onClick={onRetry}
            className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-500 text-stone-950 font-bold text-[10.5px] transition-colors"
          >
            🔄 3D 재시도
          </button>
        </div>
      </div>
    </div>
  );
};
