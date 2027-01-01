declare module 'virtual:actual' {
  const v: { fetchedAt: number; base: string; real: boolean; calls: number; places: { code: string; name: string; days: import('@/features/winter/snowTimeline').SnowDay[]; verdict: Record<string, boolean> }[] };
  export default v;
}
