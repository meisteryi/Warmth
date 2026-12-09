import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const isGithubActions = process.env.GITHUB_ACTIONS === "true";
const isStaticExport = process.env.STATIC_EXPORT === "true" || isGithubActions;
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || (isGithubActions ? "/Warmth" : "");

const DEFAULT_PAGE_EXTENSIONS = ["tsx", "ts", "jsx", "js"];

export default function config(phase: string): NextConfig {
  // 로컬 프리뷰 전용 라우트(*.preview.tsx, 예: /preview/daily-discovery)는 개발 서버에서만 포함한다.
  // 운영 빌드·배포(GitHub Actions 포함)에서는 라우트 자체가 생성되지 않는다.
  // 로컬에서 프로덕션 빌드로 프리뷰를 확인하려면 WARMTH_ENABLE_PREVIEW=true 를 명시한다.
  const includePreviewRoutes =
    !isGithubActions &&
    (phase === PHASE_DEVELOPMENT_SERVER || process.env.WARMTH_ENABLE_PREVIEW === "true");

  const nextConfig: NextConfig = {
    // GitHub Actions 배포 시에는 static export, Vercel/서버리스 환경에서는 API Route 활성화
    output: isStaticExport ? "export" : undefined,
    basePath: basePath || undefined,
    assetPrefix: basePath ? `${basePath}/` : undefined,
    trailingSlash: true,
    images: {
      unoptimized: true,
    },
    devIndicators: false,
    // 개발 서버 전용: Cloudflare Quick Tunnel(*.trycloudflare.com)로 아이폰에서 프리뷰 확인 시 dev 리소스 허용.
    // 운영 빌드에는 영향 없음 (감사일기 프리뷰 브랜치 전용, 운영 연동 시 제거)
    allowedDevOrigins: ["*.trycloudflare.com"],
    // 로컬 에뮬레이터 통합 테스트 빌드를 개발 서버(.next)와 분리하기 위한 선택 옵션 (운영 빌드는 기본값 사용)
    ...(process.env.WARMTH_DIST_DIR ? { distDir: process.env.WARMTH_DIST_DIR } : {}),
    // 서버 전용 라우트(*.server.ts, 예: /api/daily-question/cron)는 서버 배포(Vercel)에서만 포함한다.
    // GitHub Pages 정적 내보내기에서는 제외된다 (동적 GET 라우트는 static export 불가).
    pageExtensions: [
      ...(includePreviewRoutes ? ["preview.tsx"] : []),
      ...(isStaticExport ? [] : ["server.ts"]),
      ...DEFAULT_PAGE_EXTENSIONS,
    ],
  };

  return nextConfig;
}
