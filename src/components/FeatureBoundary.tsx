'use client';

/**
 * 기능별 오류 격리: 새 기능(오늘의 질문 · 감사일기 · 책장)의 화면 오류가 교환일기 등 기존 화면을 막지 않도록
 * 해당 영역만 조용히 숨긴다(또는 fallback 표시).
 */
import React from 'react';

export default class FeatureBoundary extends React.Component<
  { name: string; fallback?: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`[${this.props.name}] UI error isolated:`, error);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
