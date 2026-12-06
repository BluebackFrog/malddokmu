import type { FriendId } from './conversation';

// 미국 질병통제예방센터(CDC)의 일반 생활 건강 자료를 바탕으로 작성한 기기 내 답변입니다.
const handwashingQuestion = '손은 언제 씻으면 좋아요?';
const sleepQuestion = '잠을 잘 자려면 어떤 습관이 좋아요?';

export const healthSources = {
  hands: { title: '미국 CDC · 손 씻기 (영어)', url: 'https://www.cdc.gov/clean-hands/about/index.html' },
  soap: { title: '미국 CDC · 비누와 손 위생 (영어)', url: 'https://www.cdc.gov/clean-hands/faq/index.html' },
  sleep: { title: '미국 CDC · 수면 (영어)', url: 'https://www.cdc.gov/sleep/about/index.html' },
  activity: { title: '미국 CDC · 신체활동 (영어)', url: 'https://www.cdc.gov/physical-activity-basics/benefits/index.html' },
  water: { title: '미국 CDC · 수분 섭취 (영어)', url: 'https://www.cdc.gov/healthy-weight-growth/water-healthy-drinks/index.html' },
};

export type HealthSource = keyof typeof healthSources;
type HealthFact = { text: Record<FriendId, string>; suggestion: string; healthSource: HealthSource };

export const medicationAnswer = '약을 얼마나, 어떻게 드실지는\n담당 의사나 약사에게 확인해 주세요.';

// 사실·수치·출처는 공유하고 마지막 어미만 캐릭터의 대사로 들려준다.
const endings = {
  good: { boksil: '좋아요.', hodam: '좋아유.', dodam: '좋아유.', boksoon: '좋아요잉.', deoksu: '좋습니더.' },
  helps: { boksil: '도움이 돼요.', hodam: '도움이 돼유.', dodam: '도움이 되지유.', boksoon: '도움이 돼요잉.', deoksu: '도움이 됩니더.' },
  dry: { boksil: '말리세요.', hodam: '말려 주셔유.', dodam: '말려 줘유.', boksoon: '말려 주세요잉.', deoksu: '말려 주이소.' },
  rinse: { boksil: '씻겨 나가요.', hodam: '씻겨 나가유.', dodam: '씻겨 나가지유.', boksoon: '씻겨 나가요잉.', deoksu: '씻겨 나갑니더.' },
};

function healthLine(start: string, end: Record<FriendId, string>): Record<FriendId, string> {
  return {
    boksil: start + end.boksil, hodam: start + end.hodam, dodam: start + end.dodam,
    boksoon: start + end.boksoon, deoksu: start + end.deoksu,
  };
}

const sleepHabits: HealthFact = {
  healthSource: 'sleep', text: healthLine('매일 비슷한 시각에 잠자리에 들고 일어나 보세요.\n오후나 저녁에는 카페인을 피하는 것도 ', endings.helps), suggestion: handwashingQuestion,
};

const coffeeTiming: HealthFact = {
  healthSource: 'sleep', text: healthLine('잠을 잘 자려면 오후나 저녁에는 카페인이 든 커피를 피하는 게 ', endings.good), suggestion: sleepQuestion,
};

const handwashing = {
  meals: { healthSource: 'hands', text: healthLine('네. 음식을 먹기 전과 먹은 뒤 모두 손을 씻는 게 ', endings.good), suggestion: '손을 어떻게 씻으면 좋을까요?' },
  timing: { healthSource: 'hands', text: healthLine('음식을 준비하거나 먹기 전, 화장실에 다녀온 뒤에는 손을 씻으세요.\n코를 풀거나 기침한 뒤에도 씻는 게 ', endings.good), suggestion: sleepQuestion },
  steps: { healthSource: 'hands', text: healthLine('손을 물에 적시고 비누 거품을 내세요.\n손등, 손가락 사이, 손톱 밑까지 20초 이상 문지른 뒤 헹구고 ', endings.dry), suggestion: handwashingQuestion },
  reason: { healthSource: 'soap', text: healthLine('비누는 손에 붙은 기름때와 세균을 떼어 내요.\n흐르는 물로 헹구면 함께 ', endings.rinse), suggestion: '손을 어떻게 씻으면 좋을까요?' },
  duration: { healthSource: 'hands', text: healthLine('비누 거품을 낸 손을 20초 이상 문지르세요.\n손등과 손가락 사이, 손톱 밑도 함께 문지르면 ', endings.good), suggestion: handwashingQuestion },
} satisfies Record<string, HealthFact>;

const waterFact: HealthFact = { healthSource: 'water', text: healthLine('물은 우리 몸이 체온을 조절하고 노폐물을 내보내는 데 쓰여요.\n물을 충분히 마시면 탈수를 예방하는 데 ', endings.helps), suggestion: handwashingQuestion };

const activityFact: HealthFact = { healthSource: 'activity', text: healthLine('빠르게 걷기 같은 운동을 꾸준히 하면 잠을 더 잘 자는 데 도움이 돼요.\n심장을 건강하게 지키는 데도 ', endings.good), suggestion: sleepQuestion };

// 출처를 따로 저장하기 전의 기록은 당시 답변 전문이 일치할 때만 연결합니다.
const sourceByAnswer = new Map<string, HealthSource>(
  [...Object.values(handwashing), sleepHabits, coffeeTiming, waterFact, activityFact].flatMap(fact =>
    Object.values(fact.text).map(text => [text, fact.healthSource] as const)),
);

export function historicalHealthSource(reply: string, savedSource?: HealthSource): HealthSource | undefined {
  if (savedSource === undefined) return sourceByAnswer.get(reply);
  return Object.hasOwn(healthSources, savedSource) ? savedSource : undefined;
}

// 손 씻기를 방금 이야기했다면 ‘식사 후에도요?’처럼 동작을 생략할 수 있습니다.
function asksAboutWashingAfterMeals(phrase: string, handwashingContext: boolean): boolean {
  const meal = /^(?:식사후|식사를?한(?:뒤|후)|(?:밥|음식)을?먹(?:고(?:나서)?|은(?:뒤|후)))(?:에)?(?:도)?/.exec(phrase);
  if (!meal) return false;
  const rest = phrase.slice(meal[0].length);
  if (handwashingContext && /^(?:요|인가요)?$/.test(rest)) return true;
  return /^손[은을도]?(?:씻어야(?:해요|하나요|할까요)|씻(?:나요|어요)|씻으면(?:될까요|되나요))$/.test(rest);
}

function handwashingFollowUp(phrase: string): HealthFact | undefined {
  // 시간 표현과 문지르는 동작만 남은 질문을 받습니다. 새로 언급된 활동은 추정하지 않습니다.
  const duration = /^(?:몇(?:초|분)(?:나|정도|동안)?|얼마나(?:오래)?)/;
  const amount = phrase.match(duration);
  if (amount) {
    const rest = phrase.slice(amount[0].length);
    const hasTimeUnit = amount[0] !== '얼마나';
    if (hasTimeUnit && /^(?:요|예요|인가요|면돼요|면되나요)?$/.test(rest)) return handwashing.duration;
    const asksHowLong = /^(?:문질러|씻어|닦아)(?:요|야(?:해요|하나요|할까요|돼요|되나요)|주나요|야죠)$/.test(rest);
    const asksIfEnough = /^(?:문지르면|씻으면|닦으면)(?:돼요|되나요|될까요)$/.test(rest);
    if (asksHowLong || asksIfEnough) return handwashing.duration;
  }
  if (/^언제(?:요|예요|하면(?:돼요|되나요|좋아요))?$/.test(phrase)) return handwashing.timing;
  if (/^(?:방법|순서)(?:은요|는요|요)$/.test(phrase)) return handwashing.steps;
}

// 물음표 없이 받아쓴 질문도 일상 대화의 되묻기로 넘어가지 않게 합니다.
export function asksHealthQuestion(message: string): boolean {
  return /[?？]|궁금|알려|설명|무엇|무슨|어떤|어떻게|왜|언제|얼마나|몇\s*(?:번|초|분|시간|잔)|방법|이유|나요|까요|가요|는지|됩니까|해야\s*해|야\s*(?:돼|해요)|(?:에[도는]요|도\s*돼요)[.!…]?\s*$/.test(message);
}

export function asksAboutMedication(message: string, previousReply: string, medicationReply = medicationAnswer): boolean {
  const namedMedicine = /처방|복용|복약|약물|부작용|(?:혈압|감기|수면|당뇨|진통)약|수면제|진통제|항생제|해열제/.test(message);
  const medicineWord = /(?:^|[\s,，])약(?:[을은이도만]|이랑|하고)?(?=$|[\s.?!,，])/.test(message);
  const joinedMedicine = /(?:^|[\s,，])약(?:[을은]?(?:먹|끊|드셔|바르|발라|몇|얼마|더)|과\s*(?:함께|같이|술))/.test(message);
  if (namedMedicine || medicineWord || joinedMedicine) {
    return asksHealthQuestion(message) || /처방|복용량|몇\s*알|깜빡|잊었|약을?\s*(?:끊|먹어도|더)/.test(message);
  }
  // 음식도 ‘몇 알’로 셉니다. 대상이 생략되면 바로 앞에서 약을 이야기한 경우만 이어갑니다.
  return (previousReply === medicationReply || previousReply === medicationAnswer) && /^(?:(?:그럼|그러면)[,，]?\s*)?(?:몇\s*알|두\s*배로)/.test(message);
}

function findHealthFact(message: string, previousReply: string): HealthFact | undefined {
  const fullQuestion = message.replace(/\s/g, '');
  // 질병·치료·특정 제품에 대한 질문에 일반적인 효능을 대신 제시하지 않습니다.
  if (/진단|처방|복용|치료|병원|수술|질환|알레르기|부작용|통증|당뇨|혈당|혈압|심장병|신장병|신부전|제품|브랜드/.test(fullQuestion)) return;

  // 앞에서 제외한 주제의 낱말과 직전 답변이 새 질문의 근거로 선택되지 않게 합니다.
  const change = fullQuestion.lastIndexOf('말고');
  const question = change < 0 ? fullQuestion : fullQuestion.slice(change + '말고'.length);
  const phrase = question.replace(/^(?:그럼|그러면|그렇다면)[,，]?/, '').replace(/[?？!.~…]+$/, '');
  const previousSource = sourceByAnswer.get(previousReply);
  const followsHands = change < 0 && (previousSource === 'hands' || previousSource === 'soap');
  if (asksAboutWashingAfterMeals(phrase, followsHands)) return handwashing.meals;

  const washesHands = /손(?:을|은|도)?(?:깨끗이|자주|왜|어떻게|언제|얼마나오래|몇초(?:나|동안)?|비누로|물로만)*(?:씻|닦)|손위생/.test(question);
  const afterWashing = /(?:씻|닦)(?:고|은(?:뒤|다음|후))/.test(question);
  if (washesHands && !afterWashing) {
    if (/언제|어느때|어떤때|어떤상황/.test(question)) {
      return handwashing.timing;
    }
    if (/몇초|얼마나오래|몇분|씻는시간|씻는(?:방법|순서|법)|손씻기(?:방법|순서)|어떻게(?:손[을은]?)?씻/.test(question)) {
      return handwashing.steps;
    }
    const asksAboutSoap = /비누(?:를|는|가)?(?:꼭|왜)?(?:쓰|써|사용|필요)|비누로(?:손[을은]?)?씻/.test(question);
    const asksWhy = /왜|이유|필요|써야|사용해야/.test(question);
    const asksAboutWaterOnly = /물로만(?:손[을은]?)?씻어도/.test(question);
    const asksWhyWash = /씻(?:는|어야하는)이유|왜(?:손[을은]?)?씻|씻으면(?:왜|뭐가|어떤점이)좋/.test(question);
    if ((asksAboutSoap && asksWhy) || asksAboutWaterOnly || asksWhyWash) {
      return handwashing.reason;
    }
  }

  const asksAboutSleepHabits = /수면(?:에좋은)?습관|숙면(?:을위한)?(?:방법|습관)|잠을?잘자는(?:방법|법|습관)|잠을?잘자려면(?:어떻게|어떤습관)/.test(question);
  if (asksAboutSleepHabits) return sleepHabits;
  const followsSleep = change < 0 && previousSource === 'sleep';
  if (followsSleep && /^(?:커피|카페인)[는은를을]?언제(?:부터)?피(?:하면(?:돼요|되나요)|해야(?:해요|하나요)|하나요|하라고요)$/.test(phrase)) {
    return coffeeTiming;
  }

  const asksAboutActivity = /(?:산책|걷기|운동)(?:의|하는)?(?:효과|이점|장점|좋은점)|(?:걸으면|산책(?:을)?하면|운동(?:을)?하면)(?:건강에|몸에)?(?:어떻게|어떤점이|뭐가|왜)좋|(?:걷기|운동|산책)[가이은는](?:몸에|건강에)?왜좋/.test(question);
  if (asksAboutActivity) {
    return activityFact;
  }

  const asksAboutWater = /물[을은]?왜마셔야|물을마셔야하는이유|수분(?:섭취|보충)?[가이은는]?왜(?:중요|필요)|물을마시면(?:몸에|건강에)?(?:뭐가|왜|어떤점이)좋/.test(question);
  if (asksAboutWater) {
    return waterFact;
  }
  return followsHands ? handwashingFollowUp(phrase) : undefined;
}

export function healthFact(message: string, previousReply: string, friend: FriendId = 'boksil') {
  const fact = findHealthFact(message, previousReply);
  if (fact) return { text: fact.text[friend], suggestion: fact.suggestion, healthSource: fact.healthSource };
}
