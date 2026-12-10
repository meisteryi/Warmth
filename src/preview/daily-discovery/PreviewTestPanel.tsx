'use client';

/**
 * [프리뷰 전용] 개발용 테스트 패널
 * 실제 서비스 UI와 확실히 구분되도록 모노스페이스·점선·다크 톤으로 표시한다.
 * 운영 빌드에는 이 라우트 자체가 포함되지 않는다. (next.config.ts pageExtensions 참고)
 */
import React, { useMemo, useState } from 'react';
import {
  DISCOVERY_CATEGORIES,
  DISCOVERY_CATEGORY_ORDER,
  formatDiscoveryDateLabel,
  formatKstClock,
  searchDiscoveryQuestions,
  validateQuestionBank,
  type DiscoveryCategory,
  type DiscoveryQuestion,
} from '@/features/daily-discovery';
import { PREVIEW_MEMBERS, isAdultAllowed, type MemberKey, type PreviewState } from './previewStore';

export interface PanelInfo {
  nowMs: number;
  currentDateKey: string | null;
  currentQuestion: DiscoveryQuestion | null;
  next: { dateKey: string; question: DiscoveryQuestion };
  latestDiarySummary: string;
  canOpenLatest: boolean;
  blockedCalls: number;
  /** 사용자별 질문 봉투 개봉 상태 (예: '지우 개봉함 · 하린 미개봉') */
  openedStatus: string;
  /** 개봉 연출 슬로 모션(×6) */
  slowMotion: boolean;
}

export interface PanelHandlers {
  setViewer: (k: MemberKey) => void;
  jumpTo0759: () => void;
  jumpTo0800: () => void;
  jumpNextDay: () => void;
  resetClock: () => void;
  setForcedCategory: (c: DiscoveryCategory | null) => void;
  reassignToday: () => void;
  /** 개봉 애니메이션 다시 보기 (개봉 기록은 그대로) */
  replayOpen: () => void;
  setSlowMotion: (v: boolean) => void;
  selectQuestion: (questionId: string) => void;
  setConsent: (k: MemberKey, v: boolean) => void;
  partnerAnswer: (text: string, withPhoto: boolean) => void;
  partnerSkip: () => void;
  setDiaryAuthor: (k: MemberKey) => void;
  sendSampleDiary: () => void;
  writeDiaryAsAuthor: () => void;
  openLatestAsRecipient: () => void;
  /** 서재 문답집 체험용 지난 기록 채우기 */
  seedArchive: () => void;
  openQuestionArchive: () => void;
  resetAll: () => void;
}

/** 감사일기 프리뷰 전용 패널 항목 */
export interface GratitudePanel {
  info: { weekKey: string | null; status: string; weeks: number; moments: number };
  jumpToSunday0759: () => void;
  jumpToSunday0800: () => void;
  jumpNextWeek: () => void;
  partnerSeal: (withPhoto: boolean) => void;
  writeMine: () => void;
  openReveal: () => void;
  replayNote: () => void;
  seedSamples: () => void;
  openArchive: () => void;
  openJar: () => void;
  resetGratitude: () => void;
}

const btnBase = 'px-2.5 py-1.5 rounded-md border text-[11px] font-mono active:scale-95 transition disabled:opacity-40';
const btn = `${btnBase} border-slate-500 bg-slate-800 hover:bg-slate-700 text-slate-100`;
const btnOn = `${btnBase} border-amber-300 bg-amber-400 hover:bg-amber-300 text-slate-900 font-bold`;
/** 선택 상태 버튼: 기본/선택 클래스를 섞지 않고 하나만 적용 */
const toggleBtn = (on: boolean, extra = '') => `${on ? btnOn : btn} ${extra}`;

/** 패널 표기용 질문 라벨: 카테고리 이모지 + 성인 표시 + 문구 */
export const questionLabel = (q: DiscoveryQuestion) =>
  `${DISCOVERY_CATEGORIES[q.category].emoji}${q.isAdult ? '🔞' : ''} ${q.prompt}`;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5 border-t border-dashed border-slate-600 pt-2.5">
      <h4 className="text-[10px] uppercase tracking-widest text-amber-300/90 font-mono">{title}</h4>
      {children}
    </section>
  );
}

export default function PreviewTestPanel({
  state,
  info,
  handlers,
  hidden = false,
  gratitude,
  extra,
}: {
  state: PreviewState;
  info: PanelInfo;
  handlers: PanelHandlers;
  gratitude?: GratitudePanel;
  /** 다른 프리뷰(책장 등)가 덧붙이는 패널 섹션 */
  extra?: React.ReactNode;
  /** 답변 시트·미션 모달 등 서비스 오버레이가 열려 있을 때 패널을 숨겨 버튼을 가리지 않게 한다 */
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [partnerText, setPartnerText] = useState('');
  const [query, setQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<DiscoveryCategory | ''>('');
  const report = useMemo(() => validateQuestionBank(), []);
  const adultAllowed = isAdultAllowed(state);
  const searchResults = useMemo(() => {
    const list = searchDiscoveryQuestions(query);
    return searchCategory ? list.filter((q) => q.category === searchCategory) : list;
  }, [query, searchCategory]);

  if (hidden) return null;
  const me = PREVIEW_MEMBERS[state.viewer];
  const partner = PREVIEW_MEMBERS[state.viewer === 'A' ? 'B' : 'A'];

  return (
    <>
      <button
        type="button"
        data-testid="preview-panel-toggle"
        onClick={() => setOpen((v) => !v)}
        title="오늘의 질문 테스트 패널 (로컬 프리뷰 전용)"
        className="fixed z-[200] left-2 bottom-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] px-2 py-1.5 rounded-lg border-2 border-dashed border-amber-400 bg-slate-900/90 text-amber-300 text-[10px] font-mono shadow-xl"
      >
        {open ? '✕ 닫기' : `🧪 ${me.name} 시점`}
      </button>

      {open && (
        <aside
          data-testid="preview-panel"
          className="fixed z-[199] left-2 right-2 sm:left-3 sm:right-auto sm:w-[24rem] bottom-[calc(env(safe-area-inset-bottom,0px)+3.2rem)] max-h-[74dvh] overflow-y-auto rounded-xl border-2 border-dashed border-amber-400 bg-slate-900/97 text-slate-100 p-3 space-y-2.5 shadow-2xl font-mono"
        >
          <div className="flex items-center justify-between">
            <strong className="text-xs text-amber-300">{gratitude ? 'DEV · 감사일기 테스트 패널' : 'DEV · 오늘의 질문 테스트 패널'}</strong>
            <span className="text-[10px] text-slate-400">로컬 전용</span>
          </div>
          <p className="text-[11px] text-slate-300">🕒 {formatKstClock(info.nowMs)} KST</p>
          {extra}

          {gratitude && (
            <>
              <Section title="시점 (감사일기)">
                <div className="flex gap-1.5">
                  {(['A', 'B'] as MemberKey[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      data-testid={`g-viewer-${k}`}
                      onClick={() => handlers.setViewer(k)}
                      className={toggleBtn(state.viewer === k, 'flex-1')}
                    >
                      {PREVIEW_MEMBERS[k].name} 시점
                    </button>
                  ))}
                </div>
              </Section>
              <Section title="🍀 감사일기">
                <p className="text-[11px] text-slate-300" data-testid="g-status">
                  {gratitude.info.weekKey ? `주 ${gratitude.info.weekKey} · ` : ''}
                  {gratitude.info.status}
                </p>
                <p className="text-[10px] text-slate-400">
                  노트 {gratitude.info.weeks}장 · 꺼내볼 수 있는 순간 {gratitude.info.moments}개
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" data-testid="g-sunday-0759" className={btn} onClick={gratitude.jumpToSunday0759}>
                    일요일 07:59
                  </button>
                  <button type="button" data-testid="g-sunday-0800" className={btn} onClick={gratitude.jumpToSunday0800}>
                    일요일 08:00
                  </button>
                  <button type="button" data-testid="g-next-week" className={btn} onClick={gratitude.jumpNextWeek}>
                    +7일
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" data-testid="g-write-mine" className={btn} onClick={() => { gratitude.writeMine(); setOpen(false); }}>
                    {me.name} 감사일기 쓰기
                  </button>
                  <button type="button" data-testid="g-replay-note" className={btn} onClick={() => { gratitude.replayNote(); setOpen(false); }}>
                    노트 도착 다시 보기
                  </button>
                  <button type="button" data-testid="g-partner-seal" className={btn} onClick={() => gratitude.partnerSeal(false)}>
                    {partner.name} 봉인 (글)
                  </button>
                  <button type="button" data-testid="g-partner-seal-photo" className={btn} onClick={() => gratitude.partnerSeal(true)}>
                    {partner.name} 봉인 (+사진)
                  </button>
                  <button type="button" data-testid="g-open-reveal" className={btn} onClick={() => { gratitude.openReveal(); setOpen(false); }}>
                    공개 연출 보기
                  </button>
                  <button type="button" data-testid="g-open-jar" className={btn} onClick={() => { gratitude.openJar(); setOpen(false); }}>
                    지난 행복 꺼내보기
                  </button>
                  <button type="button" data-testid="g-seed" className={btn} onClick={() => { gratitude.seedSamples(); setOpen(false); }}>
                    지난 감사일기 샘플
                  </button>
                  <button type="button" data-testid="g-open-archive" className={btn} onClick={() => { gratitude.openArchive(); setOpen(false); }}>
                    서재 · 감사일기
                  </button>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input type="checkbox" checked={info.slowMotion} onChange={(e) => handlers.setSlowMotion(e.target.checked)} />
                  애니메이션 슬로 모션 (×6)
                </label>
                <button
                  type="button"
                  data-testid="g-reset"
                  className={`${btn} w-full !border-rose-400 !text-rose-200`}
                  onClick={() => {
                    if (window.confirm('감사일기 프리뷰 데이터만 초기화할까요?')) gratitude.resetGratitude();
                  }}
                >
                  감사일기 데이터만 초기화
                </button>
              </Section>
            </>
          )}

          <Section title="질문 데이터 검증">
            <p className="text-[11px] text-slate-200" data-testid="bank-report">
              총 {report.total}개 · 취향 {report.byCategory.TASTE} · 연애 {report.byCategory.ROMANCE} · 가치관{' '}
              {report.byCategory.LIFE_VALUES} · 로망 {report.byCategory.DREAMS} · 성인 전용 {report.adultCount}
            </p>
            <p
              className={`text-[11px] ${report.problems.length ? 'text-rose-300' : 'text-emerald-300'}`}
              data-testid="bank-problems"
            >
              {report.problems.length ? `문제 ${report.problems.length}건: ${report.problems.slice(0, 3).join(', ')}` : '✓ 중복 ID·누락 번호·사진 미션 없음'}
            </p>
          </Section>

          <Section title="시점">
            <div className="flex gap-1.5">
              {(['A', 'B'] as MemberKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  data-testid={`viewer-${k}`}
                  onClick={() => handlers.setViewer(k)}
                  className={toggleBtn(state.viewer === k, 'flex-1')}
                >
                  {PREVIEW_MEMBERS[k].name} {k === 'A' ? '(나)' : '(상대방)'}
                </button>
              ))}
            </div>
          </Section>

          <Section title="시간">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" data-testid="jump-0759" className={btn} onClick={handlers.jumpTo0759}>오전 7:59</button>
              <button type="button" data-testid="jump-0800" className={btn} onClick={handlers.jumpTo0800}>오전 8:00</button>
              <button type="button" data-testid="jump-next-day" className={btn} onClick={handlers.jumpNextDay}>다음 날 08:00</button>
              <button type="button" className={btn} onClick={handlers.resetClock}>실제 시간</button>
            </div>
          </Section>

          <Section title="오늘 질문">
            <p className="text-[11px] text-slate-200 leading-relaxed" data-testid="current-question">
              현재: {info.currentQuestion ? `${questionLabel(info.currentQuestion)} [${info.currentQuestion.id}]` : '도착 전'}
            </p>
            <p className="text-[10.5px] text-slate-400" data-testid="opened-status">
              질문 봉투: {info.openedStatus}
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed" data-testid="next-question">
              다음({formatDiscoveryDateLabel(info.next.dateKey)}): {questionLabel(info.next.question)}
            </p>
            <div className="flex gap-1.5 items-center">
              <select
                value={state.forcedCategory ?? ''}
                onChange={(e) => handlers.setForcedCategory((e.target.value || null) as DiscoveryCategory | null)}
                className="flex-1 min-w-0 bg-slate-800 border border-slate-500 rounded-md text-[11px] px-1.5 py-1.5"
                data-testid="category-select"
              >
                <option value="">자동 순환 (7:5:5:3)</option>
                {DISCOVERY_CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {DISCOVERY_CATEGORIES[c].emoji} {DISCOVERY_CATEGORIES[c].fullLabel}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="reassign-today"
                className={btn}
                disabled={!info.currentDateKey}
                onClick={handlers.reassignToday}
              >
                카테고리로 교체
              </button>
            </div>
            <p className="text-[10px] text-slate-500">교체·직접 선택 시 오늘 답변은 초기화돼요.</p>
            <button
              type="button"
              data-testid="replay-open"
              className={`${btn} w-full`}
              disabled={!info.currentDateKey}
              onClick={() => {
                setOpen(false);
                handlers.replayOpen();
              }}
            >
              ✉️ 개봉 애니메이션 다시 보기
            </button>
            <label className="flex items-center gap-1.5 text-[10.5px] text-slate-300">
              <input
                type="checkbox"
                data-testid="slow-motion"
                checked={info.slowMotion}
                onChange={(e) => handlers.setSlowMotion(e.target.checked)}
              />
              슬로 모션 ×6 (개봉 연출 프레임 확인용)
            </label>
          </Section>

          <Section title="서재 · 오늘의 질문 문답집">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="seed-archive"
                className={btn}
                onClick={() => {
                  setOpen(false);
                  handlers.seedArchive();
                }}
              >
                📚 지난 문답 샘플 채우기
              </button>
              <button
                type="button"
                data-testid="open-question-archive"
                className={btn}
                onClick={() => {
                  setOpen(false);
                  handlers.openQuestionArchive();
                }}
              >
                서재 문답집 열기
              </button>
            </div>
            <p className="text-[10px] text-slate-500">공개·봉인·한쪽만 답함·건너뜀·사진·링크·긴 답변이 섞인 12일치 기록 (기존 기록은 덮어쓰지 않음)</p>
          </Section>

          <Section title={`전체 질문 검색·직접 선택 (${searchResults.length}/${report.total})`}>
            <div className="flex gap-1.5">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="한/영 문구, ID, 번호"
                data-testid="question-search"
                className="flex-1 min-w-0 bg-slate-800 border border-slate-500 rounded-md text-[11px] px-2 py-1.5"
              />
              <select
                value={searchCategory}
                onChange={(e) => setSearchCategory(e.target.value as DiscoveryCategory | '')}
                className="w-24 bg-slate-800 border border-slate-500 rounded-md text-[11px] px-1 py-1.5"
                data-testid="search-category"
              >
                <option value="">전체</option>
                {DISCOVERY_CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {DISCOVERY_CATEGORIES[c].emoji} {DISCOVERY_CATEGORIES[c].label}
                  </option>
                ))}
              </select>
            </div>
            <ul className="max-h-48 overflow-y-auto space-y-1 pr-1" data-testid="question-results">
              {searchResults.map((q) => {
                const locked = q.isAdult && !adultAllowed;
                const isCurrent = info.currentQuestion?.id === q.id;
                return (
                  <li key={q.id}>
                    <button
                      type="button"
                      data-qid={q.id}
                      disabled={locked || !info.currentDateKey}
                      title={locked ? '성인 전용: 두 사람 모두 동의해야 선택 가능' : q.promptEn}
                      onClick={() => handlers.selectQuestion(q.id)}
                      className={`w-full text-left px-2 py-1 rounded border text-[10.5px] leading-snug disabled:opacity-40 ${
                        isCurrent ? 'border-amber-300 bg-amber-400/15' : 'border-slate-700 bg-slate-800/60 hover:bg-slate-700'
                      }`}
                    >
                      <span className="text-slate-500">#{q.no}</span> {questionLabel(q)}
                      {locked && <span className="text-rose-300"> · 동의 필요</span>}
                      <span className="block text-slate-500">{q.promptEn}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section title="성인 질문 동의 (두 사람 모두 필요)">
            <div className="flex gap-1.5">
              {(['A', 'B'] as MemberKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  data-testid={`consent-${k}`}
                  onClick={() => handlers.setConsent(k, !state.adultConsent[k])}
                  className={toggleBtn(state.adultConsent[k], 'flex-1')}
                >
                  {PREVIEW_MEMBERS[k].name}: {state.adultConsent[k] ? '동의' : '미동의'}
                </button>
              ))}
            </div>
          </Section>

          <Section title={`상대방(${partner.name}) 답변`}>
            <textarea
              value={partnerText}
              onChange={(e) => setPartnerText(e.target.value)}
              rows={2}
              placeholder="비워두면 샘플 답변"
              className="w-full bg-slate-800 border border-slate-500 rounded-md text-[11px] p-1.5 resize-none"
              data-testid="partner-answer-text"
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                data-testid="partner-submit"
                className={`${btn} flex-1`}
                disabled={!info.currentDateKey}
                onClick={() => {
                  handlers.partnerAnswer(partnerText, false);
                  setPartnerText('');
                }}
              >
                글로 봉인
              </button>
              <button
                type="button"
                data-testid="partner-submit-photo"
                className={`${btn} flex-1`}
                disabled={!info.currentDateKey}
                onClick={() => {
                  handlers.partnerAnswer(partnerText, true);
                  setPartnerText('');
                }}
              >
                글+사진 봉인
              </button>
              <button type="button" className={btn} disabled={!info.currentDateKey} onClick={handlers.partnerSkip}>
                건너뛰기
              </button>
            </div>
          </Section>

          <Section title="일기">
            <p className="text-[11px] text-slate-400">{info.latestDiarySummary}</p>
            <div className="flex gap-1.5">
              {(['A', 'B'] as MemberKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  data-testid={`author-${k}`}
                  onClick={() => handlers.setDiaryAuthor(k)}
                  className={toggleBtn(state.diaryAuthor === k, 'flex-1')}
                >
                  작성자: {PREVIEW_MEMBERS[k].name}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <button type="button" data-testid="send-sample-diary" className={`${btn} flex-1`} onClick={handlers.sendSampleDiary}>
                샘플 일기 전송
              </button>
              <button type="button" className={`${btn} flex-1`} onClick={handlers.writeDiaryAsAuthor}>
                직접 작성
              </button>
            </div>
            <button
              type="button"
              data-testid="open-latest"
              className={`${btn} w-full`}
              disabled={!info.canOpenLatest}
              onClick={() => {
                handlers.openLatestAsRecipient();
                setOpen(false);
              }}
            >
              수신자 시점으로 편지 개봉하러 가기 ✉️
            </button>
          </Section>

          <Section title="기타">
            <p className="text-[10px] text-slate-400">차단된 외부 호출(Gemini·Firebase·Push): {info.blockedCalls}건</p>
            <button
              type="button"
              data-testid="reset-all"
              className={`${btn} w-full !border-rose-400 !text-rose-200`}
              onClick={() => {
                if (window.confirm('프리뷰 데이터를 모두 초기화할까요?')) handlers.resetAll();
              }}
            >
              전체 프리뷰 데이터 초기화
            </button>
          </Section>
        </aside>
      )}
    </>
  );
}
