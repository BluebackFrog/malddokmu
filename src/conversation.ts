import type { ChatSource } from './chat';
import { replyParagraph } from './replyText';
import { jokes, presetDialogue } from './presetDialogue';
import { companionProfiles } from './companionProfiles';
import {
  asksAboutMedication, asksHealthQuestion, healthFact, healthSources,
  type HealthSource,
} from './healthEducation';
import { words as learningWords } from './wordChainNouns.json';

export const friends = {
  boksil: {
    ...companionProfiles.boksil,
    callName: '복실아', pastime: '저는 방 안에서 공을 살살 굴렸다가 쫓아가는 걸 좋아해요!',
    offlineReply: '제가 옆에서 듣고 있어요. 어떤 기분이 드셨어요?',
    room: require('../assets/friends/phone-boksil.webp'),
    resting: require('../assets/friends/boksil-rest.webp'),
    portrait: require('../assets/friends/01-boksil-thumb.webp'),
  },
  hodam: {
    ...companionProfiles.hodam,
    callName: '호담아', pastime: '저는 솔방울을 데굴데굴 굴리며 친구랑 수다 떠는 걸 좋아해유.',
    offlineReply: '귀 쫑긋하고 있어유. 조금 더 들려주실래유?',
    room: require('../assets/friends/phone-hodam.webp'),
    resting: require('../assets/friends/hodam-rest.webp'),
    portrait: require('../assets/friends/02-hodam-thumb.webp'),
  },
  dodam: {
    ...companionProfiles.dodam,
    callName: '도담아', pastime: '저는 정자에서 새 이야기를 짓고 들려주는 걸 좋아해유.',
    offlineReply: '천천히 말씀하셔유. 이야기는 서두를 것 없지유.',
    room: require('../assets/friends/phone-dodam.webp'),
    resting: require('../assets/friends/dodam-rest.webp'),
    portrait: require('../assets/friends/03-dodam-thumb.webp'),
  },
  boksoon: {
    ...companionProfiles.boksoon,
    callName: '할머니', pastime: '나는 차 한 잔 놓고 도란도란 이야기하는 게 즐거워요잉.',
    offlineReply: '그랬구만요. 마음에 남은 얘기를 더 들려줘요잉.',
    room: require('../assets/friends/phone-boksoon.webp'),
    resting: require('../assets/friends/boksoon-rest.webp'),
    portrait: require('../assets/friends/05-boksoon-thumb.webp'),
  },
  deoksu: {
    ...companionProfiles.deoksu,
    callName: '할아버지', pastime: '나는 마루에서 옛날이야기 한 자락 풀 때가 제일 즐겁습니더.',
    offlineReply: '급할 거 있습니꺼. 천천히 말씀해 주이소.',
    room: require('../assets/friends/phone-deoksu.webp'),
    resting: require('../assets/friends/deoksu-rest.webp'),
    portrait: require('../assets/friends/06-deoksu-thumb.webp'),
  },
};

export type FriendId = keyof typeof friends;
export type Topic = '말동무' | '끝말잇기' | '건강정보' | '유머';
export type Pose = 'greet' | 'listen' | 'wave' | 'apple' | 'relax';
export type Exchange = { sent: string; reply: string };
export type Turn = {
  topic: Topic;
  text: string;
  pose: Pose;
  word: string;
  sent?: string;
  usedWords?: string[];
  jokeIndex?: number;
  jokeRevealed?: boolean;
  cue?: number;
  suggestion?: string;
  localOnly?: boolean;
  healthSource?: HealthSource;
  sources?: ChatSource[];
};

const flowerNames = '봉선화|봉숭아|수선화|장미|튤립|국화|민들레|채송화|해바라기|코스모스|벚꽃|진달래|백일홍|동백꽃|무궁화';
const completedGardening = new RegExp(
  String.raw`(?:^|[^가-힣])(?:${flowerNames}|꽃|화초|화분)(?:[을를은는도]?\s*(?:직접\s*)?(?:심었|가꿨|가꾸었|돌봤|돌보았)|에\s*물[을도]?\s*(?:줬|주었))(?:어요|습니다|어|죠|지요)[.!~…]*$`,
);

const observedBloom = new RegExp(
  String.raw`(?:^|[^가-힣])(?:[가-힣]*꽃|${flowerNames})[이가은는도]?\s*(?:(?:활짝|한창)\s*)?(?:피었|폈|피어\s*있)(?:어요|습니다|네요|죠)[.!~…]*$`,
);

// 연습 예문과 그 후속 답변은 화면에 표시된 질문과 짝을 이룬다.
const cues = [
  { match: /(?:마음이\s*(?:(?:좀|한결)\s*)?(?:놓였(?:어요|습니다)|놓이네요)|안심(?:이\s*(?:됐|되었)|했)(?:어요|습니다))[.!~…\s]*$/,
    localOnly: true, question: '한결 마음이 편해지셨겠어요.',
    example: '네, 이제 좀 쉬려고요.', followUp: '편히 쉬실 수 있으면 좋겠어요.' },
  { match: /외로|외롭|외로운|쓸쓸|허전|적적/,
    question: '오늘은 마음이 허전하셨군요. 어느 때 가장 그렇게 느끼세요?',
    example: '저녁에 집이 조용할 때요.', followUp: '그때의 마음을 들려주셔서 고마워요. 하고 싶은 얘기가 있으면 더 들려주세요.' },
  { match: /슬프|슬펐|속상|서운|우울|걱정|힘들|힘든|마음이?\s*아[파프픈팠]|기분이?\s*(?:안\s*좋|좋지\s*않|나[쁘빠])/,
    question: '마음이 무거우셨겠어요. 어떤 일이 있었는지 들려주실래요?',
    example: '친구와 다퉈서 마음이 쓰여요.', followUp: '마음에 걸리는 일이 있으셨군요. 편한 만큼만 말씀해 주세요.' },
  { match: /피곤|피로|지쳤|지치|지친|잠을?\s*(?:설쳤|못)/,
    question: '많이 피곤하셨겠어요. 오늘은 쉴 틈이 있으셨어요?',
    example: '점심 뒤에 잠깐 쉬었어요.', followUp: '오늘 하루 이야기를 들려주셔서 고마워요. 여기서 잠깐 쉬어 가요.' },
  { match: /(?:산책|운동|공원)(?:을|은|에도?|에는|도)?\s*(?:(?:못|안)\s*(?:[해했가갔]|나[가갔])|(?:하|가|나가)지\s*(?:못|않))/,
    question: '그런 날도 있지요. 오늘은 어떻게 시간을 보내셨어요?',
    example: '집에서 음악을 들었어요.', followUp: '오늘 하루를 함께 나눠 주셔서 고마워요.' },
  { match: /산책|공원|걸었|걷고/,
    question: {
      boksil: '산책길 이야기가 궁금해요. 가장 기억에 남는 풍경이 있었나요?',
      hodam: '산책길에 뭐가 보이던가유? 저도 그 풍경이 궁금해유.',
      dodam: '산책길에서 본 이야기, 하나 들려줘유!',
      boksoon: '산책길 풍경은 어땠어요잉? 마음에 남은 게 있어요?',
      deoksu: '산책길 풍경이 궁금하네예. 뭐가 기억에 남습니꺼?',
    },
    example: '길가에 꽃이 피었어요.', followUp: '산책길 이야기를 함께 나눠서 좋아요. 다른 이야기도 들려주세요.' },
  { match: /식사|요리|맛있|아침밥|점심|저녁밥|밥을?\s*(?:먹|드셨)/,
    question: '음식 이야기를 해 볼까요? 요즘 생각나는 음식이 있으세요?',
    example: '어릴 때 먹던 된장찌개요.', followUp: '음식 이야기에는 추억이 묻어나지요. 다른 이야기도 들려주세요.' },
  { match: /(?:와|과|이랑|랑|하고)\s+(?:(?:잠깐|한참|오래)\s+)?통화(?:를\s*)?했(?:어요|습니다|죠|지요)[.!~…\s]*$/,
    localOnly: true, question: '어떤 이야기를 나누셨어요?',
    example: '서로 어떻게 지내는지 물었어요.', followUp: '통화 이야기를 들려주셔서 고마워요.' },
  { match: /손주|손녀|손자|가족|친구/,
    question: '그분과 함께한 시간 중에 떠오르는 기억이 있으세요?',
    example: '함께 웃던 날이 떠올라요.', followUp: '문득 떠오르는 기억이 있지요. 편하게 더 들려주세요.' },
  { match: /잠을?\s*잘\s*(?:자|잤)|푹\s*(?:자|잤)/,
    question: '편안히 주무셨군요. 아침에 일어나셨을 때 기분은 어땠어요?',
    example: '한결 개운했어요.', followUp: '아침 안부를 나눠 주셔서 고마워요. 또 하고 싶은 이야기가 있으세요?' },
  { match: /기분이?\s*좋|즐거웠|즐거워|행복|기뻐|기뻤|신나|신났/,
    question: '기분 좋은 일이 있으셨군요. 어떤 순간이 가장 좋으셨어요?',
    example: '좋아하는 노래를 들었어요.', followUp: '그 순간을 나눠 주셔서 고마워요. 또 생각나는 게 있으세요?' },
  { match: completedGardening,
    question: '식물 곁에서 시간을 보내셨네요. 눈에 띈 모습이 있었어요?',
    example: '작은 새잎이 연둣빛이었어요.', followUp: '곁에서 살펴본 이야기를 들려주셔서 고마워요.' },
  { match: observedBloom,
    question: '꽃이 피었군요. 어떤 모습이 가장 눈에 띄었어요?',
    example: '작은 꽃잎이 나란히 피어 있었어요.', followUp: '가까이서 보신 꽃 이야기를 들려주셔서 고마워요.' },
];

// 예시와 답변에는 익숙한 놀이 단어를 우선하고, 없으면 국립국어원 학습 어휘에서 찾습니다.
const preferredWords = [
  '과자', '자두', '두부', '부채', '채소', '소나기', '기차', '차표', '표지', '지도',
  '도시', '시계', '계단', '단어', '어부', '일기', '부모', '모자', '자전거', '거미',
  '미소', '소금', '금요일', '일요일', '과일', '학생', '생강', '강아지', '지우개',
  '개나리', '리본', '본보기', '원숭이', '이불', '불고기', '정원', '과수원', '과학',
  '사과', '관람차', '도장', '과학관', '도서관', '과학자', '두루미', '두꺼비', '두더지',
  '두루마리', '과녁', '비누', '누룽지', '손전등', '등대', '대나무', '무지개', '개구리',
  '비둘기', '기린', '린스', '스키', '키위', '위성', '성냥', '두유', '유리', '리어카',
  '카메라', '라디오', '오리', '풍선', '선풍기', '도토리', '리듬', '박물관', '관악기',
  '두릅', '자동차', '부자', '기구', '차도', '표시', '지구', '도자기', '시소', '계기', '단지', '학자', '구두', '금고', '고기',
];

const words = new Set([...preferredWords, ...learningWords]);

// 끝말잇기에서는 원래 음절도 그대로 인정하고, 두음으로 바꿀 때에는 받침을 보존한다.
const initialSoundChanges: Readonly<Record<string, string>> = {
  녀: '여', 뇨: '요', 뉴: '유', 니: '이',
  랴: '야', 려: '여', 례: '예', 료: '요', 류: '유', 리: '이',
  라: '나', 래: '내', 로: '노', 뢰: '뇌', 루: '누', 르: '느',
};

function finalConsonantIndex(letter: string): number {
  // 완성형 한글은 같은 초성·중성마다 받침 없음부터 28개 음절이 이어진다.
  return (letter.charCodeAt(0) - 0xac00) % 28;
}

const startingWord = '사과';

function startingLetters(previousWord: string): string[] {
  const last = (previousWord || startingWord).slice(-1);
  const final = finalConsonantIndex(last);
  const openSyllable = String.fromCharCode(last.charCodeAt(0) - final);
  const alternate = initialSoundChanges[openSyllable];
  return alternate ? [last, String.fromCharCode(alternate.charCodeAt(0) + final)] : [last];
}

function startingPhrase(letters: readonly string[]): string {
  const final = finalConsonantIndex(letters[letters.length - 1]);
  // 받침이 없거나 ㄹ(8번) 받침이면 조사 ‘로’를 쓴다.
  const particle = final && final !== 8 ? '으로' : '로';
  return letters.map(letter => '‘' + letter + '’').join(' 또는 ') + particle;
}

export function wordChainStartPhrase(word: string): string {
  return startingPhrase(startingLetters(word));
}

function nextWord(word: string, used: readonly string[]): string | undefined {
  for (const letter of startingLetters(word)) {
    for (const candidate of words) {
      if (candidate.startsWith(letter) && !used.includes(candidate)) return candidate;
    }
  }
}

// 지난 버전의 저장 기록에는 사용한 단어 목록이 없을 수 있다.
function wordsInRound(turn: Turn): string[] {
  const current = turn.word || startingWord;
  const used = turn.usedWords ?? [];
  if (used.includes(startingWord) && used.includes(current)) return used;
  return [...new Set([startingWord, ...used, current])];
}

export function greetingTurn(friend: FriendId): Turn {
  return { ...startTopic(friend, '말동무'), text: friends[friend].hello, pose: 'greet' };
}

export function startTopic(friend: FriendId, topic: Topic): Turn {
  const turn: Turn = { topic, text: friends[friend].opener, pose: 'listen', word: startingWord };
  const lines = presetDialogue[friend];
  switch (topic) {
    case '끝말잇기': return { ...turn, text: lines.wordStart + ' 제가 먼저, ' + turn.word + '!', pose: 'apple', usedWords: [turn.word], localOnly: true };
    case '건강정보': return { ...turn, text: lines.healthStart, pose: 'relax' };
    case '유머': return { ...turn, text: jokes[0].lines[friend].question + ' ' + lines.inviteGuess, pose: 'wave', jokeIndex: 0, localOnly: true };
    case '말동무': return turn;
  }
}

export function exampleInput(turn: Turn): string {
  switch (turn.topic) {
    case '끝말잇기': return nextWord(turn.word, wordsInRound(turn)) ?? '새 판';
    case '유머': return turn.jokeRevealed ? '하나 더 들려주세요.' : '정답이 뭐예요?';
    case '건강정보': return turn.suggestion ?? '손을 어떻게 씻으면 좋을까요?';
    case '말동무': return turn.suggestion ?? '오늘 산책을 다녀왔어요.';
  }
}

function asksForHint(message: string) {
  const request = message.trim().replace(/[.!?？~…]+$/, '').replace(/\s/g, '');
  return /^(?:힌트|도움말)(?:[을를이가]|하나|한개|좀|조금|더|만)*(?:주세요|줘요?|부탁해요|있나요|필요해요|듣고싶어요)?$/.test(request);
}

export function canRequestHint(turn: Turn): boolean {
  if (turn.sent && asksForHint(turn.sent)) return false;
  return turn.topic === '끝말잇기' || (turn.topic === '유머' && !turn.jokeRevealed);
}

function submittedNoun(sent: string): string {
  const input = sent.replace(/[.!?。！？]+$/, '').trimEnd();
  if (words.has(input)) return input;

  // ‘가요’처럼 말끝과 겹치는 단어는 원문을 우선하고, 존댓말을 뗀 결과도 목록에 있어야 한다.
  for (const ending of ['입니다', '이에요', '예요', '요', '이요']) {
    if (!input.endsWith(ending)) continue;
    const noun = input.slice(0, -ending.length).trimEnd();
    if (words.has(noun)) return noun;
  }
  return input;
}

function playWordChain(friend: FriendId, turn: Turn, sent: string): Turn {
  const lines = presetDialogue[friend];
  const current = turn.word || startingWord;
  const used = wordsInRound(turn);
  const next: Turn = { ...turn, word: current, usedWords: used, sent, pose: 'apple' };
  const letters = startingLetters(current);
  const prompt = startingPhrase(letters);
  const word = submittedNoun(sent);
  if (/^새\s*판$/.test(word)) return { ...startTopic(friend, '끝말잇기'), sent };
  if (asksForHint(word) && !(words.has(word) && letters.includes(word[0]))) {
    const candidate = nextWord(turn.word, used);
    if (!candidate) return { ...next, text: '제 목록에는 이어갈 단어가 없어요. ' + lines.restart };
    // 한글 한 음절은 초성 하나마다 중성 21개와 종성 28개가 이어진다.
    const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
    const clue = [...candidate].map(ch => initials[Math.floor((ch.charCodeAt(0) - 0xac00) / (21 * 28))]).join(' · ');
    return { ...next, text: `${startingPhrase([candidate[0]])} 시작하는 ${candidate.length}${lines.hintWord} 초성은 ${clue}입니다.` };
  }
  if (!/^[가-힣]{2,}$/.test(word) || !letters.includes(word[0])) {
    return { ...next, text: `${prompt} 시작하는 단어를 ${lines.twoLetters}` };
  }
  if (used.includes(word)) return { ...next, text: `이미 나온 단어예요. ${prompt} ${lines.anotherWord}` };
  if (!words.has(word)) {
    return { ...next, text: `제 단어 목록에서는 확인하기 어려워요. ${prompt} ${lines.tryAnother}` };
  }
  const usedWords = [...used, word];
  const reply = nextWord(word, usedWords);
  if (!reply) return { ...startTopic(friend, '끝말잇기'), sent, text: '제가 졌어요! ' + lines.lost };
  return { ...next, word: reply, usedWords: [...usedWords, reply],
    text: `저는 ‘${reply}’! ${wordChainStartPhrase(reply)} ${lines.pass}` };
}

function answerRiddle(friend: FriendId, turn: Turn, sent: string): Turn {
  const next: Turn = { ...turn, sent, pose: 'wave' };
  const index = turn.jokeIndex ?? 0;
  const joke = jokes[index];
  const lines = joke.lines[friend];
  if (!turn.jokeRevealed && asksForHint(sent)) return { ...next, text: lines.hint };
  if (/^(그만|싫어|됐어|다음에)/.test(sent) || (turn.jokeRevealed && /^아니[요오에]/.test(sent))) {
    return { ...next, jokeRevealed: true, text: '여기까지 할게요. ' + presetDialogue[friend].endRiddle };
  }
  if (turn.jokeRevealed && /왜|무슨\s*뜻|이해|설명/.test(sent)) return { ...next, text: lines.reason };
  if (turn.jokeRevealed || /하나\s*더|다른\s*(?:문제|유머)/.test(sent)) {
    const nextIndex = (index + 1) % jokes.length;
    return { ...next, jokeIndex: nextIndex, jokeRevealed: false, text: jokes[nextIndex].lines[friend].question };
  }
  // '우하하는 아닌 것 같아요'처럼 정답을 언급만 한 문장은 맞힌 것으로 세지 않는다.
  const guess = sent.replace(/['"‘’“”]/g, '').trim().replace(/[.!?？~…]+$/, '');
  const ending = String.raw`(?:이?요|예요|에요|이에요|입니다|인가요|일까요|이죠|이네요|인\s*것\s*같아요|일\s*것\s*같아요|이?\s*아닌가요)?`;
  const correct = new RegExp(`(?:^|[^가-힣]|정답은|답은)${joke.answer}${ending}$`).test(guess);
  return { ...next, jokeRevealed: true,
    text: `${correct ? '맞았어요' : '정답은'} ‘${joke.answer}’! ${presetDialogue[friend].nextRiddle}` };
}

const rememberedSubjects = {
  꽃: {
    action: '심었',
    performed: /심었|심은|심어\s*(?:두|놓|뒀|놨)/,
    named: new RegExp(String.raw`라는\s*꽃|(?:^|[^가-힣])(?:${flowerNames})(?=$|[^가-힣]|[을를은는이가와과도]|예요|였어요)`),
  },
  책: {
    action: '읽었',
    performed: /읽었|읽은/,
    named: /라는\s*책|[“「『《].+?[”」』》][을를]\s*읽/,
  },
  노래: {
    action: '들었',
    performed: /들었|들은/,
    named: /라는\s*노래|[“「『《].+?[”」』》][을를]\s*들/,
  },
};
type RememberedSubject = keyof typeof rememberedSubjects;
// '을/를'이 붙은 사용자의 표현을 그대로 써서 이름이나 색을 짐작하지 않는다.
const dailyActivities = [
  { reported: /^(?:키운|기른)$/, stated: /(?:키워요|키웁니다|길러요|기릅니다|(?:키우|기르)고\s*있(?:어요|습니다))/,
    reply: (object: string) => `${object} 키우시는군요. 요즘 눈에 띄는 변화가 있나요?` },
  { reported: /^(?:만들었|만든)$/, stated: /(?:만들었(?:어요|습니다|죠)|만들어\s*(?:봤어요|놨어요))/,
    reply: (object: string) => `${object} 만드셨군요. 어느 부분이 가장 마음에 드세요?` },
  { reported: /^심었$/, stated: /심었(?:어요|습니다|죠)|심어\s*(?:뒀어요|놨어요)/ },
];

function describesOwnActivity(clause: string) {
  const narrative = clause.replace(/[“「『《][^”」』》]*[”」』》]/g, '');
  const otherPerson = /(?:동생|언니|누나|형|오빠|친구|이웃|엄마|아빠|남편|아내|할머니|할아버지|손주|손자|손녀|가족|아들|딸)(?:이|가|은|는|께서)\s/u;
  const negatedAction = /(?:안|못)\s*(?:키우|키워|기르|길러|만들|심|읽|들었)/u;
  const reportedSpeech = /(?:다고|냐고)\s*(?:물|들|말|하)|(?:었|았)대요/u;
  return !otherPerson.test(narrative) && !negatedAction.test(narrative) && !reportedSpeech.test(narrative);
}

function dailyActivityReply(message: string): string | undefined {
  const statement = message.replace(/[.!~…\s]+$/, '');
  if (!describesOwnActivity(statement) || /[?？]/.test(statement)) return;
  for (const activity of dailyActivities) {
    const verb = statement.match(activity.stated);
    if (!activity.reply || !verb || !statement.endsWith(verb[0])) continue;
    const beforeVerb = statement.slice(0, verb.index).trimEnd();
    const object = beforeVerb.match(/(?:^|\s)((?:(?:[가-힣]+색|작은|커다란|새)\s+)?[가-힣]+[을를])(?:\s+직접)?$/)?.[1];
    if (object) return activity.reply(replyParagraph(object));
  }
}
type Recall = {
  order: 'first' | 'last';
  subject?: RememberedSubject;
  checkAction?: boolean;
  activity?: RegExp;
  place?: string;
};

function recallRequest(message: string): Recall | undefined {
  const question = message.trim().replace(/[.!?~…]+$/, '').replace(/\s/g, '');
  const selfReference = /^(?:내가|제가|방금|아까|(?:맨)?처음에?|마지막에?|먼저)+/;
  const prefix = question.match(selfReference)?.[0];
  if (!prefix) return;
  const requested = question.slice(prefix.length);
  const order = /처음|먼저/.test(prefix) ? 'first' : 'last';
  const ending = /(?:었)?(?:어(?:요)?|지요?|죠|나요|더라)$/;
  if (!ending.test(requested)) return;
  const stem = requested.replace(ending, '');
  if (/내가|제가/.test(prefix) && /^(?:뭐라(?:고)?(?:말)?했|무슨(?:말|얘기|이야기)[을를]?했|(?:한|했던)(?:말|얘기)[이가]?뭐였)$/.test(stem)) {
    return { order };
  }
  const activityQuestion = stem.match(/^(?:([가-힣]{1,12}?)(?:에서는|에서|에는|에))?(?:무엇을|무얼|뭐를|뭘)([가-힣]+?)다고(?:말)?했$/);
  if (activityQuestion) {
    const activity = dailyActivities.find(item => item.reported.test(activityQuestion[2]));
    if (activity) return { order, activity: activity.stated, place: activityQuestion[1] };
  }
  const byName = stem.match(/^(?:말한|말했던|얘기한|이야기한)(꽃|책|노래)(?:이름|제목)[이가]?뭐였$/);
  if (byName) return { order, subject: byName[1] as RememberedSubject };
  const byAction = stem.match(/^(?:어떤|무슨)(꽃|책|노래)[을를]?(심었|읽었|들었)다고(?:말)?했$/);
  if (byAction) {
    const subject = byAction[1] as RememberedSubject;
    if (rememberedSubjects[subject].action === byAction[2]) return { order, subject, checkAction: true };
  }
}

function matchesRecall(message: string, request: Recall) {
  if (!message.trim() || recallRequest(message)) return false;
  if (request.activity) {
    const activity = request.activity;
    return message.split(/[.!?？。\n]|지만\s+/).some(clause => {
      if (request.place && !clause.replace(/\s/g, '').includes(request.place)) return false;
      return describesOwnActivity(clause) && activity.test(clause);
    }) && !/[?？]|(?:나요|까요)[.!\s]*$/.test(message);
  }
  if (!request.subject) return true;
  // 기억이 나지 않는다는 말이나 질문은 이름을 확인할 근거가 되지 않는다.
  if (/[?？]|모르겠|몰라|생각이?\s*안\s*나|기억이?\s*안\s*나/.test(message)) return false;
  const subject = rememberedSubjects[request.subject];
  if (!request.checkAction) {
    const named = message.match(/(꽃|책|노래)\s*(?:이름|제목)[은이]\s*[가-힣]+(?:\s+[가-힣]+){0,3}(?:예요|이에요|였어요|입니다)(?:[.!\s]|$)/);
    return subject.named.test(message) || named?.[1] === request.subject;
  }
  const clauses = message.split(/[.,!\n]|(?:고|지만|면서)\s+/);
  return clauses.some(clause => describesOwnActivity(clause) && subject.named.test(clause) && subject.performed.test(clause));
}

function asksCompanionPastime(friend: FriendId, message: string) {
  const question = message.replace(/\s/g, '').replace(/[?？!.~…]+$/, '');
  const hobby = /^취미[가는]?(?:뭐(?:예요|에요|야|죠|니)|무엇(?:인가요|입니까))$/;
  if (hobby.test(question)) return true;
  const companion = friends[friend];
  const address = [companion.name.replace(/\s/g, ''), companion.callName, '너', '넌', '네', '당신']
    .find(name => question.startsWith(name));
  if (!address) return false;
  const addressed = question.slice(address.length).replace(/^[은는야의,~!]+/, '');
  const activity = addressed.replace(/^(?:비가?오는날|비올때|쉬는날|심심할때|평소)(?:에는|엔|에|은|는)?/, '');
  return hobby.test(activity) || /^(?:(?:뭐|무얼)(?:하고|하며)놀(?:아요|아|지)|(?:무슨|어떤)놀이를?좋아(?:해요?|하나요))$/.test(activity);
}

function withoutCompanionName(friend: FriendId, message: string): string {
  const companion = friends[friend];
  for (const name of [companion.name, companion.callName]) {
    if (message.startsWith(name)) {
      const rest = message.slice(name.length);
      if (/^[,，!~\s]/.test(rest)) return rest.replace(/^[,，!~\s]+/, '');
    }
  }
  return message;
}

export function answer(friend: FriendId, turn: Turn, message: string, history?: readonly Exchange[]): Turn {
  const sent = message.trim().normalize('NFC');
  if (!sent) return turn;
  if (/죽고\s*싶[어다네습]|스스로\s*(?:를\s*)?해치고\s*싶[어다네습]/.test(sent)) {
    return { ...startTopic(friend, '말동무'), sent, localOnly: true, text: '지금 가까운 분에게 이 마음을 알려주세요. 당장 다칠 위험이 있다면 현지 응급전화로 도움을 요청해 주세요.' };
  }
  if (/숨을?\s*못\s*쉬|숨을?\s*쉴\s*수(?:가)?\s*없|숨이\s*안\s*쉬어/.test(sent)) {
    return { ...startTopic(friend, '건강정보'), sent, localOnly: true, text: '지금 숨을 쉴 수 없다면 즉시 현지 응급전화로 연락해 주세요. 곁에 있는 분에게도 도움을 요청하세요.' };
  }
  const next: Turn = { ...turn, sent, cue: undefined, suggestion: undefined, healthSource: undefined, sources: undefined, localOnly: false, pose: 'relax', text: friends[friend].offlineReply };
  const recall = recallRequest(sent);
  if (recall) {
    const exchanges = history ?? (turn.sent ? [{ sent: turn.sent, reply: turn.text }] : []);
    const previous = exchanges.filter(exchange => matchesRecall(exchange.sent, recall));
    const remembered = previous[recall.order === 'first' ? 0 : previous.length - 1];
    if (!remembered) {
      if (recall.activity) return { ...next, localOnly: true, text: '남아 있는 대화에서 그 일을 찾기 어려워요. 다시 알려주실래요?' };
      const text = recall.subject ? '남아 있는 대화에서 그 이름을 찾기 어려워요. 다시 알려주실래요?' : '지금 이 대화에 남아 있는 이전 이야기가 없어요.';
      return { ...next, localOnly: true, text };
    }
    const intro = recall.order === 'first' ? '남아 있는 대화에서 처음 하신 말씀이에요.' : '앞서 이렇게 말씀하셨어요.';
    return { ...next, localOnly: true, text: `${intro} “${replyParagraph(remembered.sent)}”` };
  }
  const phrase = withoutCompanionName(friend, sent).replace(/[.!~…\s]+$/, '');
  const lastSentence = phrase.split(/[.!。！\n]/).at(-1)?.trim() ?? '';
  const goodbye = /^(?:(?:이제|그럼|오늘은)\s*)*(?:(?:그만|이만|여기까지)\s*할게요?|다음에\s*(?:또\s*)?(?:봐요|봬요|만나요)|안녕히\s*계세요)$/;
  if (goodbye.test(withoutCompanionName(friend, lastSentence))) {
    return { ...next, localOnly: true, text: presetDialogue[friend].bye, pose: 'wave' };
  }
  if (/(?:^|들어\s*줘서\s*|함께해\s*줘서\s*)(?:정말\s*)?(?:고마워요?|고맙습니다|감사해요|감사합니다)$/.test(phrase)) {
    return { ...next, localOnly: true, text: presetDialogue[friend].thanks };
  }
  if (turn.topic === '끝말잇기') return { ...playWordChain(friend, next, sent), localOnly: true };
  if (turn.topic === '유머') return { ...answerRiddle(friend, next, sent), localOnly: true };

  const medicationAnswer = '약을 얼마나, 어떻게 드실지는 ' + friends[friend].consult;
  if (asksAboutMedication(sent, turn.text, medicationAnswer)) {
    return { ...next, localOnly: true, text: medicationAnswer };
  }
  if (turn.topic === '건강정보' && asksHealthQuestion(sent)) {
    if (/진단/.test(sent)) {
      return { ...next, localOnly: true, text: '개인에게 맞는 진단이나 약에 관해서는 ' + friends[friend].consult };
    }
    const fact = healthFact(sent, turn.text, friend);
    if (fact) return { ...next, ...fact, sources: [healthSources[fact.healthSource]], localOnly: true };
    if (/아파|아프|통증|어지러|어지럼/.test(sent)) {
      return { ...next, localOnly: true, text: '이곳에서 증상의 원인을 판단하기 어려워요. ' + presetDialogue[friend].askClinician };
    }
    return { ...next, localOnly: true, text: presetDialogue[friend].unknownHealth };
  }
  if (/안\s*(?:아파|아프|피곤|외로)|(?:아프|힘들|외롭|피곤하)지\s*않|통증[이은]?\s*없/.test(sent)) {
    return { ...next, text: '지금은 어떻게 지내시는지 궁금해요. 오늘 하루 이야기를 조금 더 들려주세요.' };
  }
  if (/아파|아프|아팠|아픕|아픈|통증|어지러|어지럼/.test(sent) && !/마음이?\s*아/.test(sent)) {
    return { ...next, localOnly: true, text: '몸이 불편하면 마음도 쓰이지요. 증상이 걱정되시면 의료진에게 상담해 주세요.' };
  }
  if (/^(안녕(?:하세요)?|반가워요|반갑습니다)[~!.?\s]*$/.test(phrase)) {
    return { ...next, localOnly: true, text: friends[friend].hello, pose: 'wave' };
  }
  if (asksCompanionPastime(friend, sent)) return { ...next, localOnly: true, text: friends[friend].pastime };
  if (/^(?:너|넌|네|니|당신|그쪽|이름).*(?:이름|누구|뭐[야예에]|뭡니)/.test(sent)) {
    return { ...next, localOnly: true, text: `제 이름은 ${friends[friend].name}예요. ${friends[friend].home}에서 지내요.`, pose: 'wave' };
  }
  if (turn.topic === '말동무' && /(?:어떻게|뭐라고|어떤\s*말로)\s*축하(?:해\s*(?:줄까요|드릴까요|(?:주면|드리면)\s*좋을까요)|하면\s*좋을까요|할까요)[?？.!…\s]*$/.test(sent)) {
    const toFamily = /(?:딸|아들|손주|손녀|손자)(?:이|가|은|는|에게|한테)/.test(sent);
    const greeting = toFamily ? '정말 축하해! 나도 참 기쁘다.' : '정말 축하해요! 좋은 소식을 들으니 저도 기뻐요.';
    return { ...next, localOnly: true, text: '“' + greeting + '”라고 전해 보세요.' };
  }
  const activityReply = turn.topic === '말동무' ? dailyActivityReply(sent) : undefined;
  if (activityReply) return { ...next, text: activityReply };
  const previous = turn.cue === undefined ? undefined : cues[turn.cue];
  const cue = cues.findIndex(item => item.match.test(sent));
  if (previous && cue < 0 && turn.topic === '말동무' && !/[?？]|(?:나요|까요|습니까)[.!…]*$/.test(sent)) {
    const correction = /^(?:아니요|아뇨)[\s,，.!]+(?:다시|자세히)\s*보(?:니|니까)|^(?:(?:아까|방금|제가)\s*)*(?:잘못\s*(?:말했|봤)|정정할게요)/;
    if (correction.test(sent)) return { ...next, text: '바로잡아 주셔서 고마워요.' };
  }
  if (previous && (sent === previous.example || cue === turn.cue || (cue < 0 && turn.topic === '말동무'))) {
    const alternative = turn.topic === '건강정보' ? '어제는 푹 잤어요.' : '오늘은 친구와 통화했어요.';
    return { ...next, text: previous.followUp, suggestion: previous.match.test(alternative) ? undefined : alternative };
  }
  if (cue >= 0) {
    const prompt = cues[cue];
    const text = typeof prompt.question === 'string' ? prompt.question : prompt.question[friend];
    return { ...next, cue, text, suggestion: prompt.example, localOnly: prompt.localOnly === true };
  }
  if (turn.topic === '건강정보') {
    return { ...next, localOnly: true, text: presetDialogue[friend].unknownHealth };
  }
  return turn.text === next.text ? { ...next, text: '함께 이야기해 주셔서 고마워요. 또 어떤 이야기를 나눌까요?' } : next;
}
