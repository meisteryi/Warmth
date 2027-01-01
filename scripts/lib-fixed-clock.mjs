/**
 * 화면 테스트의 '오늘'을 고정한다. 실행하는 날짜(새해 · 월초 · 요일)에 따라 결과가 달라지지 않게 한다.
 * TEST_NOW 로 다른 날을 지정할 수 있다 (예: TEST_NOW=2027-01-01T12:00:00+09:00).
 */
export const OFFSET = Date.parse(process.env.TEST_NOW || '2026-12-10T12:00:00+09:00') - Date.now();
export const nowMs = () => Date.now() + OFFSET;
export async function fixClock(page) {
  await page.evaluateOnNewDocument((offset) => {
    const Real = Date;
    window.Date = class extends Real {
      constructor(...a) {
        if (a.length) super(...a);
        else super(Real.now() + offset);
      }
      static now() {
        return Real.now() + offset;
      }
    };
  }, OFFSET);
}
