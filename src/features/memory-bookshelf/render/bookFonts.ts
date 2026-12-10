/** 표지·책등 서체 준비 (three 없이 가볍게: 책장 화면이 열리자마자 바로 불러 시작) */
let loading: Promise<void> | null = null;

/** 폰트가 늦게 로드되면 표지 글자가 기본 서체로 그려지므로 먼저 기다린다 (최대 2.5초, 한 번만 불러옴) */
export function ensureBookFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  if (!loading) {
    const loads = [
      "700 40px 'Gowun Batang'",
      "600 40px 'Cinzel'",
      "600 40px 'Cormorant Garamond'",
      "italic 400 40px 'Cormorant Garamond'",
    ].map((f) => document.fonts.load(f).catch(() => []));
    loading = Promise.race([Promise.all(loads).then(() => undefined), new Promise<void>((r) => setTimeout(r, 2500))]);
  }
  return loading;
}
