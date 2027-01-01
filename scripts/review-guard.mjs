/**
 * [검수 브랜치 전용] 이 브랜치는 가상 데이터로 만든 정적 페이지(review-site)만 배포한다.
 * 실수로 main 에 합쳐지거나 운영으로 배포되면 여기서 빌드를 실패시켜 기존 운영 화면이 유지되게 한다.
 */
import fs from 'node:fs';
if (process.env.VERCEL_ENV === 'production') {
  console.error('검수 전용 페이지는 운영으로 배포할 수 없습니다.');
  process.exit(1);
}
for (const f of ['index.html', 'app.js', 'app.css']) if (!fs.existsSync(`review-site/${f}`)) { console.error(f + ' 없음'); process.exit(1); }
const js = fs.readFileSync('review-site/app.js', 'utf8');
for (const k of ['AIza', 'identitytoolkit', 'firestore.googleapis', 'firebaseio', 'firebaseapp.com', 'PRIVATE KEY']) if (js.includes(k)) { console.error('운영 접속 정보로 보이는 내용이 있습니다: ' + k); process.exit(1); }
console.log('검수용 정적 페이지 확인 완료');
