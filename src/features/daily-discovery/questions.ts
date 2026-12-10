import type { DiscoveryCategory, DiscoveryCategoryMeta, DiscoveryLanguage, DiscoveryQuestion } from './types';

/**
 * 오늘의 질문 확정 질문 데이터 (200개)
 *
 * - 확정된 한국어 문구를 그대로 사용한다. AI 생성이나 임의 변경 없음.
 * - 카테고리: 취향 70 / 연애 50 / 가치관 50 / 로망 30
 * - 성인 전용 여부는 카테고리가 아니라 질문 단위(isAdult)로 관리한다.
 * - 모든 질문은 텍스트로 답할 수 있으며, 사진·링크는 선택 첨부다. 사진 미션·어린 시절 사진 콘텐츠 없음.
 * - id는 영구 고정이며 재사용하지 않는다. no는 확정 목록의 원문 번호(1~200)다.
 */

export const DISCOVERY_CATEGORIES: Record<DiscoveryCategory, DiscoveryCategoryMeta> = {
  TASTE: {
    id: 'TASTE',
    label: '취향',
    labelEn: 'Taste',
    fullLabel: '물건·패션·음식·개인 취향',
    fullLabelEn: 'Things, Fashion, Food & Personal Taste',
    emoji: '🎁',
    targetCount: 70,
  },
  ROMANCE: {
    id: 'ROMANCE',
    label: '연애·설렘',
    labelEn: 'Romance',
    fullLabel: '연애·설렘·스킨십·성인 취향',
    fullLabelEn: 'Romance, Flutter, Affection & Adult Preferences',
    emoji: '🌙',
    targetCount: 50,
  },
  LIFE_VALUES: {
    id: 'LIFE_VALUES',
    label: '가치관',
    labelEn: 'Values',
    fullLabel: '결혼·경제관념·생활 방식·가치관',
    fullLabelEn: 'Marriage, Money, Lifestyle & Values',
    emoji: '🏡',
    targetCount: 50,
  },
  DREAMS: {
    id: 'DREAMS',
    label: '로망',
    labelEn: 'Dreams',
    fullLabel: '여행·공간·미래의 로망',
    fullLabelEn: 'Travel, Spaces & Future Dreams',
    emoji: '✈️',
    targetCount: 30,
  },
};

export const DISCOVERY_CATEGORY_ORDER: DiscoveryCategory[] = ['TASTE', 'ROMANCE', 'LIFE_VALUES', 'DREAMS'];

/**
 * 20일 주기 카테고리 순환표 (취향 7 : 연애 5 : 가치관 5 : 로망 3 = 70:50:50:30)
 * 같은 카테고리가 이틀 연속(주기 경계 포함) 나오지 않도록 배치했다.
 * → 결혼·가치관 질문과 연애(성인 포함) 질문은 연속 출제되지 않는다.
 */
export const DISCOVERY_ROTATION: DiscoveryCategory[] = [
  'TASTE', 'ROMANCE', 'LIFE_VALUES', 'TASTE', 'DREAMS',
  'ROMANCE', 'TASTE', 'LIFE_VALUES', 'ROMANCE', 'TASTE',
  'LIFE_VALUES', 'DREAMS', 'TASTE', 'ROMANCE', 'LIFE_VALUES',
  'TASTE', 'DREAMS', 'LIFE_VALUES', 'TASTE', 'ROMANCE',
];

type Row = readonly [ko: string, en: string];

const TASTE_ROWS: Row[] = [
  ['요즘 가장 갖고 싶은 물건은?', 'What do you want most these days?'],
  ['내 돈으로 사기는 아깝지만 선물 받고 싶은 물건은?', "What would you love to get as a gift but wouldn't buy with your own money?"],
  ['가격에 상관없이 갖고 싶은 가방은?', 'Regardless of price, which bag would you want?'],
  ['지금 가장 사고 싶은 신발은?', 'Which shoes do you most want to buy right now?'],
  ['가장 좋아하는 향수는?', "What's your favorite perfume?"],
  ['요즘 마음에 드는 패션 브랜드는?', 'Which fashion brand are you into these days?'],
  ['평소 도전해 보고 싶었던 패션 스타일은?', 'What fashion style have you always wanted to try?'],
  ['가장 좋아하는 잠옷 스타일은?', "What's your favorite style of pajamas?"],
  ['커플로 맞추고 싶은 물건은?', 'What would you like us to have as a matching couple item?'],
  ['가장 마음에 드는 커플링 디자인은?', 'Which couple ring design do you like most?'],
  ['평생 하나만 착용한다면 고르고 싶은 시계는?', 'If you could wear only one watch for life, which would you choose?'],
  ['가장 좋아하는 꽃은?', "What's your favorite flower?"],
  ['선물 받고 싶은 액세서리는?', 'What accessory would you like to receive as a gift?'],
  ['가장 좋아하는 색 조합은?', "What's your favorite color combination?"],
  ['요즘 사고 싶은 전자기기는?', 'What gadget do you want to buy these days?'],
  ['돈이 많아지면 가장 먼저 사고 싶은 물건은?', "If you became rich, what's the first thing you'd buy?"],
  ['집에 꼭 들이고 싶은 가전제품은?', 'What home appliance do you really want to have?'],
  ['가장 좋아하는 캐릭터는?', 'Who is your favorite character?'],
  ['모아보고 싶은 수집품은?', 'What would you like to collect?'],
  ['갖고 싶은 자동차는?', 'What car would you like to own?'],
  ['지금 가장 먹고 싶은 음식은?', 'What food are you craving most right now?'],
  ['가장 좋아하는 케이크는?', "What's your favorite cake?"],
  ['가장 좋아하는 아이스크림 맛은?', "What's your favorite ice cream flavor?"],
  ['가장 좋아하는 초밥 종류는?', "What's your favorite kind of sushi?"],
  ['가장 좋아하는 과일은?', "What's your favorite fruit?"],
  ['가장 좋아하는 빵은?', "What's your favorite bread?"],
  ['가장 좋아하는 카페 음료는?', "What's your favorite café drink?"],
  ['가장 좋아하는 야식은?', "What's your favorite late-night snack?"],
  ['가장 좋아하는 과자는?', "What's your favorite packaged snack?"],
  ['가장 좋아하는 라면과 조리법은?', "What's your favorite ramen, and how do you cook it?"],
  ['특별한 날 먹고 싶은 음식은?', 'What food do you want to eat on special days?'],
  ['가장 좋아하는 고기 부위는?', "What's your favorite cut of meat?"],
  ['아무리 비싸도 한 번 먹어보고 싶은 음식은?', 'What food would you want to try once, no matter how expensive?'],
  ['사람들이 좋아하지만 나는 별로 좋아하지 않는 음식은?', "What food do most people love that you don't really like?"],
  ['상대방이 직접 만들어줬으면 하는 음식은?', 'What dish would you love your partner to make for you?'],
  ['가장 좋아하는 아침 식사 메뉴는?', "What's your favorite breakfast?"],
  ['요즘 가장 자주 듣는 노래는?', 'What song have you been listening to most these days?'],
  ['평생 한 번은 직접 보고 싶은 가수의 공연은?', "Which singer's concert do you want to see live at least once in your life?"],
  ['다시 처음 보는 기분으로 보고 싶은 영화는?', 'What movie do you wish you could watch again for the first time?'],
  ['가장 좋아하는 영화 속 캐릭터는?', 'Who is your favorite movie character?'],
  ['가장 좋아하는 계절과 그 이유는?', "What's your favorite season, and why?"],
  ['가장 기분 좋아지는 날씨는?', 'What kind of weather puts you in the best mood?'],
  ['가장 좋아하는 시간대는?', "What's your favorite time of day?"],
  ['가장 좋아하는 향기는?', "What's your favorite scent?"],
  ['스트레스받을 때 가장 하고 싶은 것은?', "What do you most want to do when you're stressed?"],
  ['하루 종일 혼자 자유롭게 쉴 수 있다면 무엇을 할까?', 'If you could rest alone, completely free, for a whole day, what would you do?'],
  ['돈을 들여서라도 배워보고 싶은 취미는?', 'What hobby would you pay to learn?'],
  ['한 번쯤 배워보고 싶은 악기는?', 'What instrument would you like to learn someday?'],
  ['가장 좋아하는 운동은?', "What's your favorite form of exercise?"],
  ['언젠가 도전해 보고 싶은 스포츠는?', 'What sport would you like to try someday?'],
  ['가장 키워보고 싶은 동물은?', 'What animal would you most like to raise?'],
  ['가장 좋아하는 강아지 또는 고양이 종류는?', "What's your favorite dog or cat breed?"],
  ['가장 좋아하는 그림이나 예술 작품은?', "What's your favorite painting or work of art?"],
  ['가장 좋아하는 사진 분위기는?', 'What mood do you like most in photographs?'],
  ['요즘 가장 재미있게 보는 콘텐츠는?', 'What content are you enjoying most these days?'],
  ['한 번쯤 직접 만들어보고 싶은 물건은?', 'What would you like to try making yourself someday?'],
  ['생일에 받고 싶은 선물은?', 'What gift would you like for your birthday?'],
  ['기념일에 가장 가보고 싶은 식당은?', 'Which restaurant would you most like to visit on an anniversary?'],
  ['평소에 가장 돈을 쓰는 것이 아깝지 않은 분야는?', 'What do you never regret spending money on?'],
  ['지금 가지고 있는 물건 중 가장 아끼는 것은?', 'Of everything you own, what do you treasure most?'],
  ['비싼 제품을 사더라도 품질을 타협하고 싶지 않은 물건은?', "What item won't you compromise on quality for, even if it's expensive?"],
  ['아무리 유행해도 사고 싶지 않은 패션 아이템은?', 'What fashion item would you never buy, no matter how trendy?'],
  ['요즘 가장 잘 샀다고 생각하는 물건은?', "What's the best thing you've bought lately?"],
  ['한 번 사용해 보고 싶었던 명품 브랜드나 제품은?', 'What luxury brand or product have you always wanted to try?'],
  ['상대방과 함께 즐겨보고 싶은 게임은?', 'What game would you like to enjoy together with your partner?'],
  ['선물 받으면 의외로 기분이 좋을 것 같은 실용적인 물건은?', 'What practical item would surprisingly make you happy as a gift?'],
  ['가장 좋아하는 술이나 무알코올 음료는?', "What's your favorite alcoholic or non-alcoholic drink?"],
  ['평생 한 가지 나라의 음식만 먹어야 한다면 어느 나라를 고를까?', "If you could eat only one country's food for life, which would you choose?"],
  ['나만의 카페를 만든다면 어떤 분위기로 꾸미고 싶어?', 'If you opened your own café, what atmosphere would you create?'],
  ['요즘 가장 관심 있게 찾아보고 있는 것은?', 'What have you been most curious about and looking up lately?'],
];

const ROMANCE_ROWS: Row[] = [
  ['상대방이 입었을 때 가장 매력적으로 느껴지는 옷은?', 'What outfit makes your partner look most attractive?'],
  ['상대방에게 가장 잘 어울린다고 생각하는 헤어스타일은?', 'What hairstyle do you think suits your partner best?'],
  ['상대방에게서 맡고 싶은 향기는?', 'What scent would you love to smell on your partner?'],
  ['상대방의 외모에서 가장 좋아하는 부분은?', "What do you like most about your partner's looks?"],
  ['상대방의 목소리가 가장 매력적으로 느껴지는 순간은?', "When does your partner's voice sound most attractive to you?"],
  ['상대방의 어떤 표정을 가장 좋아해?', "Which of your partner's expressions do you love most?"],
  ['상대방에게 가장 듣고 싶은 애칭은?', 'What pet name would you most like your partner to call you?'],
  ['상대방에게 가장 듣고 싶은 칭찬은?', 'What compliment would you most like to hear from your partner?'],
  ['가장 좋아하는 애정 표현은?', "What's your favorite way to receive affection?"],
  ['가장 좋아하는 스킨십은?', "What's your favorite kind of physical affection?"],
  ['가장 설레는 포옹 방식은?', 'What kind of hug makes your heart flutter most?'],
  ['가장 좋아하는 키스 분위기는?', 'What mood do you like most for a kiss?'],
  ['먼저 다가가는 것과 상대방이 먼저 다가오는 것 중 어느 쪽이 좋아?', 'Do you prefer making the first move, or having your partner come to you?'],
  ['자연스러운 스킨십과 로맨틱한 분위기에서의 스킨십 중 어느 쪽이 좋아?', 'Do you prefer casual, natural touch or touch in a romantic mood?'],
  ['아침과 밤 중 어느 때 애정 표현을 받는 것이 더 좋아?', 'Do you prefer receiving affection in the morning or at night?'],
  ['밖에서 손잡기와 팔짱 끼기 중 더 좋아하는 것은?', 'When you are out, do you prefer holding hands or linking arms?'],
  ['둘만 있을 때 가장 편안하게 느껴지는 거리감은?', "When it's just the two of us, what distance feels most comfortable?"],
  ['상대방에게 가장 안기고 싶은 순간은?', 'When do you most want to be held by your partner?'],
  ['상대방이 가장 섹시해 보이는 순간은?', 'When does your partner look the sexiest?'],
  ['내가 가장 매력적으로 보인다고 생각하는 순간은?', 'When do you think you look most attractive?'],
  ['내가 좋아하는 속옷 스타일은?', 'What style of underwear do you like?'],
  ['상대방에게 잘 어울릴 것 같은 속옷 스타일은?', 'What style of underwear do you think would suit your partner?'],
  ['둘만의 시간을 보낼 때 선호하는 조명 분위기는?', 'What lighting do you prefer when spending private time together?'],
  ['로맨틱한 분위기에 어울린다고 생각하는 음악은?', 'What music do you think suits a romantic mood?'],
  ['둘만의 로맨틱한 시간을 보내고 싶은 장소는?', 'Where would you like to spend romantic time, just the two of us?'],
  ['가장 이상적인 호텔 데이트는?', "What's your ideal hotel date?"],
  ['둘만의 여행에서 가장 기대되는 순간은?', 'What moment are you most looking forward to on a trip for two?'],
  ['상대방에게 아직 말하지 않은 로맨틱한 취향은?', "What romantic preference haven't you told your partner yet?"],
  ['상대방이 먼저 표현해 줬으면 하는 애정 표현은?', 'What kind of affection do you wish your partner would show first?'],
  ['조금 더 자주 나누고 싶은 스킨십은?', 'What kind of physical affection would you like to share more often?'],
  ['스킨십할 때 중요하게 생각하는 분위기는?', 'What atmosphere matters to you during physical intimacy?'],
  ['친밀한 순간에 상대방에게 가장 듣고 싶은 말은?', 'What would you most like to hear from your partner in intimate moments?'],
  ['친밀한 순간에 상대방이 배려해 줬으면 하는 것은?', 'What would you like your partner to be considerate of in intimate moments?'],
  ['스킨십할 때 선호하지 않는 행동이나 분위기는?', "What actions or moods don't you like during physical intimacy?"],
  ['둘만의 시간을 보내기 전 좋아하는 준비나 분위기는?', 'What preparation or atmosphere do you like before intimate time together?'],
  ['친밀한 시간을 보낸 후 가장 하고 싶은 것은?', 'What do you most want to do after intimate time together?'],
  ['서로의 친밀한 취향에 대해 어떤 방식으로 이야기하고 싶어?', "How would you like us to talk about each other's intimate preferences?"],
  ['바쁜 일상에서도 유지하고 싶은 둘만의 친밀한 습관은?', 'What intimate habit would you like us to keep, even in busy times?'],
  ['오래 사귀어도 계속 받고 싶은 애정 표현은?', 'What affection would you want to keep receiving even after a long time together?'],
  ['아직 함께 해보지 않은 로맨틱한 데이트 중 해보고 싶은 것은?', "What romantic date that we haven't tried yet would you like to do?"],
  ['상대방의 평소 모습과 꾸민 모습 중 어느 쪽에 더 설레?', "Which makes your heart flutter more: your partner's everyday look or dressed-up look?"],
  ['상대방의 어떤 무의식적인 행동이 매력적으로 느껴져?', "Which of your partner's unconscious habits do you find attractive?"],
  ['둘이 집에서 데이트한다면 가장 하고 싶은 것은?', 'If we had a date at home, what would you most want to do?'],
  ['상대방과 함께 입어보고 싶은 커플룩은?', 'What matching couple outfit would you like to wear with your partner?'],
  ['상대방에게 받고 싶은 깜짝 이벤트는?', 'What surprise would you like to receive from your partner?'],
  ['상대방이 데이트를 전부 계획해 준다면 어떤 데이트였으면 좋겠어?', 'If your partner planned an entire date, what would you want it to be like?'],
  ['사람들 앞에서 애정을 표현하는 것은 어느 정도가 좋아?', 'How much public display of affection are you comfortable with?'],
  ['둘만의 시간을 얼마나 자주 보내는 것이 이상적이라고 생각해?', 'How often do you think it is ideal to spend time alone together?'],
  ['친밀한 관계에서 서로의 의사를 확인하는 가장 편안한 방식은?', "What's the most comfortable way for us to check in on each other's wishes in intimacy?"],
  ['연애할 때 상대방에게 가장 존중받고 싶다고 느끼는 부분은?', 'In a relationship, in what way do you most want to feel respected by your partner?'],
];

const LIFE_VALUES_ROWS: Row[] = [
  ['결혼 후 부부의 수입은 어떻게 관리하고 싶어?', 'After marriage, how would you like to manage our income as a couple?'],
  ['결혼 후 각자의 용돈은 어떻게 정하고 싶어?', "After marriage, how would you like to set each person's personal allowance?"],
  ['매달 수입 중 어느 정도를 저축하고 싶어?', 'How much of your monthly income would you like to save?'],
  ['배우자와 어느 범위까지 자산과 부채를 공유하고 싶어?', 'To what extent would you like to share assets and debts with your spouse?'],
  ['부부가 큰 금액을 소비할 때 어느 정도부터 상의해야 한다고 생각해?', 'Above what amount should a couple discuss a purchase first?'],
  ['결혼 후에도 돈을 아끼고 싶지 않은 분야는?', "What wouldn't you want to skimp on, even after marriage?"],
  ['결혼 후 투자와 저축의 비중을 어떻게 가져가고 싶어?', 'After marriage, how would you like to balance investing and saving?'],
  ['경제적 여유와 충분한 여가 시간 중 무엇을 더 중요하게 생각해?', 'Which matters more to you: financial comfort or plenty of free time?'],
  ['배우자가 창업하거나 새로운 커리어에 도전하는 것에 대해 어떻게 생각해?', 'How would you feel about your spouse starting a business or a new career?'],
  ['배우자가 해외 근무 기회를 얻는다면 어떤 방식으로 결정하고 싶어?', 'If your spouse got a chance to work abroad, how would you want to decide?'],
  ['결혼 후 맞벌이에 대해 어떻게 생각해?', 'How do you feel about both of us working after marriage?'],
  ['배우자가 한동안 경제활동을 쉬어야 한다면 어떻게 생각해?', 'How would you feel if your spouse needed to stop working for a while?'],
  ['신혼집을 고를 때 가장 중요하게 생각하는 조건은?', 'What matters most to you when choosing our first home together?'],
  ['자가 마련과 여유로운 생활 중 무엇을 우선하고 싶어?', 'Which would you prioritize: owning a home or living comfortably?'],
  ['결혼 후 집안일은 어떤 방식으로 나누고 싶어?', 'After marriage, how would you like to divide the housework?'],
  ['집안일 중 가장 하기 싫은 것은?', 'Which household chore do you dislike most?'],
  ['집안일을 줄이기 위해 돈을 쓰는 것에 대해 어떻게 생각해?', 'How do you feel about spending money to reduce housework?'],
  ['집의 청결 상태는 어느 정도여야 편안해?', 'How clean does a home need to be for you to feel comfortable?'],
  ['결혼 후에도 각자의 방이나 개인 공간이 필요하다고 생각해?', 'After marriage, do you think each of us needs our own room or personal space?'],
  ['결혼 후 이상적인 평일 저녁 일과는?', "What's your ideal weekday evening routine after marriage?"],
  ['결혼 후 이상적인 주말 일과는?', "What's your ideal weekend routine after marriage?"],
  ['결혼 후에도 유지하고 싶은 개인적인 취미는?', 'What personal hobby would you like to keep after marriage?'],
  ['결혼 후 각자의 친구를 만나는 빈도는 어느 정도가 좋을까?', 'After marriage, how often should each of us see our own friends?'],
  ['부부가 서로의 휴대폰이나 비밀번호를 공유하는 것에 대해 어떻게 생각해?', "How do you feel about spouses sharing each other's phones or passwords?"],
  ['부부 사이에도 어디까지 개인적인 사생활이 필요하다고 생각해?', 'How much personal privacy do you think spouses need from each other?'],
  ['결혼 후 양가 부모님을 얼마나 자주 만나고 싶어?', "After marriage, how often would you like to see both of our parents?"],
  ['명절을 어떤 방식으로 보내고 싶어?', 'How would you like to spend the major family holidays?'],
  ['양가 부모님께 경제적 지원을 하는 것에 대해 어떻게 생각해?', 'How do you feel about supporting our parents financially?'],
  ['부모님이 부부의 결정에 관여할 때 어떻게 대처하고 싶어?', "How would you like to handle it when parents get involved in our decisions?"],
  ['자녀를 갖는 것에 대해 어떤 생각을 가지고 있어?', 'What are your thoughts on having children?'],
  ['자녀를 갖는다면 육아와 커리어를 어떻게 병행하고 싶어?', 'If we have children, how would you like to balance parenting and careers?'],
  ['자녀 교육에서 가장 중요하게 생각하는 가치는?', 'What value matters most to you in raising children?'],
  ['자녀의 교육비에 어느 정도 투자하고 싶어?', "How much would you like to invest in our children's education?"],
  ['자녀가 부모의 기대와 다른 진로를 선택한다면 어떻게 대하고 싶어?', 'If our child chose a path different from what we expected, how would you respond?'],
  ['부부싸움을 했을 때 바로 대화하는 것과 시간을 갖는 것 중 어느 쪽이 좋아?', 'After an argument, do you prefer talking right away or taking some time first?'],
  ['사과를 받을 때 가장 중요하게 생각하는 것은?', 'What matters most to you when receiving an apology?'],
  ['아무리 화가 나도 부부 사이에서 하지 말아야 한다고 생각하는 행동은?', 'What should a couple never do to each other, no matter how angry?'],
  ['결혼 후에도 꼭 지키고 싶은 둘만의 약속은?', 'What promise between us would you want to keep even after marriage?'],
  ['배우자가 힘든 시기를 보낼 때 어떤 방식으로 곁에 있어 주고 싶어?', 'When your spouse is going through a hard time, how would you want to be there for them?'],
  ['내가 생각하는 행복한 결혼 생활의 가장 중요한 조건은?', 'What do you think is the most important condition for a happy marriage?'],
  ['결혼을 결정하기 전에 어느 정도의 경제적 준비가 필요하다고 생각해?', 'How much financial preparation do you think is needed before deciding to marry?'],
  ['결혼식 비용과 신혼집 비용 중 어디에 더 투자하고 싶어?', 'Would you rather invest more in the wedding or in our first home?'],
  ['결혼 후 각자의 부모님과 가까이 사는 것에 대해 어떻게 생각해?', "How do you feel about living close to either of our parents after marriage?"],
  ['배우자의 출퇴근 시간과 집의 위치 중 어떤 기준을 우선하고 싶어?', "Which would you prioritize: your spouse's commute or where the home is?"],
  ['결혼 후 반려동물을 키우는 것에 대해 어떻게 생각해?', 'How do you feel about having a pet after marriage?'],
  ['배우자와 수면 시간이 다르다면 어떻게 생활하고 싶어?', 'If you and your spouse kept different sleep schedules, how would you want to live?'],
  ['배우자가 나보다 훨씬 많은 돈을 벌거나 적게 벌어도 괜찮을까?', 'Would it be okay if your spouse earned much more or much less than you?'],
  ['부부 중 한 사람에게 큰 경제적 위기가 생긴다면 어떻게 대처하고 싶어?', 'If one of us faced a major financial crisis, how would you want to handle it?'],
  ['결혼 후 혼자 여행을 가거나 친구들과 여행을 가는 것에 대해 어떻게 생각해?', 'How do you feel about traveling alone or with friends after marriage?'],
  ['결혼 후에도 서로의 생일과 기념일을 어느 정도 챙기고 싶어?', "After marriage, how much would you like to celebrate each other's birthdays and anniversaries?"],
];

const DREAMS_ROWS: Row[] = [
  ['내가 꿈꾸는 신혼집 인테리어는?', 'What interior do you dream of for our first home?'],
  ['가장 마음에 드는 침실 인테리어는?', 'What bedroom interior do you like most?'],
  ['가장 마음에 드는 거실 인테리어는?', 'What living room interior do you like most?'],
  ['가장 마음에 드는 주방 인테리어는?', 'What kitchen interior do you like most?'],
  ['집에 나만의 공간을 만든다면 어떤 모습일까?', 'If you made a space of your own at home, what would it look like?'],
  ['언젠가 살고 싶은 도시나 동네는?', 'What city or neighborhood would you like to live in someday?'],
  ['가장 마음에 드는 결혼식 분위기는?', 'What wedding atmosphere do you like most?'],
  ['내가 꿈꾸는 웨딩 촬영 스타일은?', 'What wedding photo shoot style do you dream of?'],
  ['가장 마음에 드는 웨딩드레스나 예복 스타일은?', 'What wedding dress or suit style do you like most?'],
  ['가장 가고 싶은 신혼여행지는?', 'Where would you most like to go on our honeymoon?'],
  ['둘이 한 달 살기를 해보고 싶은 나라는?', 'Which country would you like to live in together for a month?'],
  ['함께 가보고 싶은 해외 휴양지는?', 'What overseas resort would you like to visit together?'],
  ['함께 가보고 싶은 국내 여행지는?', 'Where in Korea would you like to travel together?'],
  ['언젠가 함께 묵어보고 싶은 호텔은?', 'What hotel would you like to stay at together someday?'],
  ['둘이 함께 타고 여행하고 싶은 자동차는?', 'What car would you like to take on a road trip together?'],
  ['경제적으로 여유로워지면 함께 해보고 싶은 것은?', 'What would you like to do together once we are financially comfortable?'],
  ['둘만의 별장을 갖는다면 어떤 곳에 있었으면 좋겠어?', 'If we had our own vacation home, where would you want it to be?'],
  ['앞으로 매년 함께하고 싶은 특별한 전통은?', 'What special tradition would you like us to share every year?'],
  ['은퇴 후 살고 싶은 곳은?', 'Where would you like to live after retirement?'],
  ['나이가 들어서도 둘이 함께하고 싶은 일상은?', 'What everyday moments would you like to share as we grow old together?'],
  ['해외에서 살아볼 기회가 생긴다면 어느 나라에서 살고 싶어?', 'If you had a chance to live abroad, which country would you choose?'],
  ['둘이 함께 가보고 싶은 해외 축제나 특별한 행사는?', 'What overseas festival or special event would you like to attend together?'],
  ['여행할 때 가장 돈을 많이 쓰고 싶은 분야는?', 'What do you most want to spend money on when traveling?'],
  ['둘이 함께 떠나는 여행에서 절대 포기하고 싶지 않은 것은?', 'What would you never give up on a trip together?'],
  ['신혼집에 꼭 만들고 싶은 특별한 공간은?', 'What special space would you love to create in our first home?'],
  ['아파트, 단독주택, 타운하우스 중 어떤 집에서 살고 싶어?', 'Would you rather live in an apartment, a detached house, or a townhouse?'],
  ['둘만의 작은 가게를 운영한다면 어떤 가게를 만들고 싶어?', 'If we ran a small shop together, what kind of shop would it be?'],
  ['둘이 함께 배워보고 싶은 새로운 기술이나 취미는?', 'What new skill or hobby would you like to learn together?'],
  ['10년 뒤 우리 둘의 이상적인 하루는 어떤 모습일까?', 'What would our ideal day look like 10 years from now?'],
  ['평생 한 번은 상대방과 함께 이루고 싶은 버킷리스트는?', 'What bucket-list item do you want to achieve with your partner at least once in your life?'],
];

/**
 * 성인 전용 질문의 원문 번호 (질문 단위 관리)
 * 성적 친밀감·속옷 등 성인 취향을 직접 묻는 질문만 지정했다.
 * 애칭·포옹·손잡기 같은 일반 연애·설렘 질문은 동의 없이도 출제된다.
 */
export const ADULT_ONLY_QUESTION_NOS: ReadonlySet<number> = new Set([
  89, 91, 92, 93, 98, 100, 101, 102, 103, 104, 105, 106, 107, 108, 119,
]);

function build(rows: Row[], category: DiscoveryCategory, idPrefix: string, startNo: number): DiscoveryQuestion[] {
  return rows.map(([ko, en], i) => {
    const no = startNo + i;
    return {
      id: `${idPrefix}-${String(i + 1).padStart(3, '0')}`,
      no,
      category,
      prompt: ko,
      promptEn: en,
      isAdult: ADULT_ONLY_QUESTION_NOS.has(no),
    };
  });
}

export const DISCOVERY_QUESTION_BANK: DiscoveryQuestion[] = [
  ...build(TASTE_ROWS, 'TASTE', 'taste', 1),
  ...build(ROMANCE_ROWS, 'ROMANCE', 'romance', 71),
  ...build(LIFE_VALUES_ROWS, 'LIFE_VALUES', 'values', 121),
  ...build(DREAMS_ROWS, 'DREAMS', 'dreams', 171),
];

export const DISCOVERY_TOTAL_COUNT = 200;

const QUESTION_INDEX = new Map(DISCOVERY_QUESTION_BANK.map((q) => [q.id, q]));

export function getDiscoveryQuestion(id: string | null | undefined): DiscoveryQuestion | null {
  if (!id) return null;
  return QUESTION_INDEX.get(id) ?? null;
}

export function getQuestionText(q: DiscoveryQuestion, lang: DiscoveryLanguage = 'ko'): string {
  return lang === 'en' ? q.promptEn : q.prompt;
}

export function getCategoryLabel(category: DiscoveryCategory, lang: DiscoveryLanguage = 'ko'): string {
  const meta = DISCOVERY_CATEGORIES[category];
  return lang === 'en' ? meta.labelEn : meta.label;
}

/** 한국어·영어 문구, ID, 원문 번호로 질문 검색 */
export function searchDiscoveryQuestions(query: string, bank: DiscoveryQuestion[] = DISCOVERY_QUESTION_BANK): DiscoveryQuestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return bank;
  return bank.filter(
    (item) =>
      item.prompt.toLowerCase().includes(q) ||
      item.promptEn.toLowerCase().includes(q) ||
      item.id.includes(q) ||
      String(item.no) === q
  );
}

export interface QuestionBankReport {
  total: number;
  byCategory: Record<DiscoveryCategory, number>;
  adultCount: number;
  problems: string[];
}

/**
 * 질문 데이터 무결성 검사
 * - 총 200개, 카테고리별 70/50/50/30
 * - 중복 ID·중복 문구 없음, 원문 번호 1~200 누락 없음
 * - 한/영 문구 모두 존재
 * - 사진 미션·어린 시절 사진 콘텐츠 없음
 */
export function validateQuestionBank(bank: DiscoveryQuestion[] = DISCOVERY_QUESTION_BANK): QuestionBankReport {
  const problems: string[] = [];
  const byCategory = { TASTE: 0, ROMANCE: 0, LIFE_VALUES: 0, DREAMS: 0 } as Record<DiscoveryCategory, number>;
  const ids = new Set<string>();
  const nos = new Set<number>();
  const texts = new Set<string>();

  for (const q of bank) {
    byCategory[q.category] = (byCategory[q.category] ?? 0) + 1;
    if (ids.has(q.id)) problems.push(`중복 ID: ${q.id}`);
    ids.add(q.id);
    if (nos.has(q.no)) problems.push(`중복 번호: ${q.no}`);
    nos.add(q.no);
    if (texts.has(q.prompt)) problems.push(`중복 문구: ${q.prompt}`);
    texts.add(q.prompt);
    if (!q.prompt.trim()) problems.push(`한국어 문구 누락: ${q.id}`);
    if (!q.promptEn.trim()) problems.push(`영어 번역 누락: ${q.id}`);
    // 사진 제출을 요구하는 명령형 미션 문구 검출 (예: '~을 보여줘', '찍어줘', '사진 올려줘')
    if (/보여\s*줘|찍어\s*(줘|서|봐)|사진을?\s*(올려|보내)/.test(q.prompt)) problems.push(`사진 미션형 문구: ${q.id}`);
    if (/어린\s*시절|어릴\s*적|아기\s*때/.test(q.prompt)) problems.push(`어린 시절 콘텐츠: ${q.id}`);
    if (q.isAdult && q.category !== 'ROMANCE') problems.push(`성인 질문 카테고리 오류: ${q.id}`);
  }
  for (let n = 1; n <= DISCOVERY_TOTAL_COUNT; n++) {
    if (!nos.has(n)) problems.push(`누락 번호: ${n}`);
  }
  if (bank.length !== DISCOVERY_TOTAL_COUNT) problems.push(`총 문항 수 ${bank.length} ≠ ${DISCOVERY_TOTAL_COUNT}`);
  for (const meta of Object.values(DISCOVERY_CATEGORIES)) {
    if (byCategory[meta.id] !== meta.targetCount) {
      problems.push(`${meta.fullLabel} ${byCategory[meta.id]}개 ≠ ${meta.targetCount}개`);
    }
  }
  return { total: bank.length, byCategory, adultCount: bank.filter((q) => q.isAdult).length, problems };
}
