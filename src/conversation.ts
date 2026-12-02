export const friends = {
  hodam: {
    name: '호담이', home: '소나무 숲', description: '어흥보다 수다가 좋은 호랑이',
    callName: '호담아', pastime: '저는 솔방울을 데굴데굴 굴리며 친구랑 수다 떠는 걸 좋아해유.',
    hello: '어흥~ 놀라셨슈?\n저 수다 떨러 왔어유.',
    opener: '오늘 뭐 하셨슈?\n산중엔 소문이 늦게 와유.',
    reply: '귀 쫑긋하고 있어유.\n조금 더 들려주실래유?',
    room: require('../assets/friends/phone-hodam.webp'),
    poses: require('../assets/friends/hodam-poses.webp'),
    portrait: require('../assets/friends/02-hodam-thumb.webp'),
  },
  boksil: {
    name: '복실이', home: '햇살 드는 마당', description: '마당에서 반겨주는 강아지',
    callName: '복실아', pastime: '저는 방 안에서 공을 살살 굴렸다가 쫓아가는 걸 좋아해요!',
    hello: '오셨어요? 오늘 이야기가 궁금해요!',
    opener: '오늘은 어디 다녀오셨어요?\n그 이야기가 궁금해요!',
    reply: '제가 옆에서 듣고 있어요.\n어떤 기분이 드셨어요?',
    room: require('../assets/friends/phone-boksil.webp'),
    poses: require('../assets/friends/boksil-poses.webp'),
    portrait: require('../assets/friends/01-boksil-thumb.webp'),
  },
  dodam: {
    name: '도담이', home: '숲속 정자', description: '이야기보따리를 푸는 도깨비',
    callName: '도담아', pastime: '저는 정자에서 새 이야기를 짓고 들려주는 걸 좋아해유.',
    hello: '반가워유. 오늘은 어땠어유?',
    opener: '별일 없던 하루도 좋아유.\n무슨 일이 있었는지 들려줘유.',
    reply: '천천히 말씀하셔유.\n이야기는 서두를 것 없지유.',
    room: require('../assets/friends/phone-dodam.webp'),
    poses: require('../assets/friends/dodam-poses.webp'),
    portrait: require('../assets/friends/03-dodam-thumb.webp'),
  },
  boksoon: {
    name: '복순 할머니', home: '아늑한 거실', description: '살가운 전라도 이웃',
    callName: '할머니', pastime: '나는 차 한 잔 놓고 도란도란 이야기하는 게 즐거워요잉.',
    hello: '어서 오세요잉. 오늘은 어찌 지내셨어요?',
    opener: '오늘 무슨 일 있으셨어요?\n편하게 들려줘요잉.',
    reply: '그랬구만요.\n마음에 남은 얘기를 더 들려줘요잉.',
    room: require('../assets/friends/phone-boksoon.webp'),
    poses: require('../assets/friends/boksoon-poses.webp'),
    portrait: require('../assets/friends/05-boksoon-thumb.webp'),
  },
  deoksu: {
    name: '덕수 할아버지', home: '한옥 마루', description: '느긋한 경상도 이야기꾼',
    callName: '할아버지', pastime: '나는 마루에서 옛날이야기 한 자락 풀 때가 제일 즐겁습니더.',
    hello: '어서 오이소. 오늘 하루는 어땠습니꺼?',
    opener: '오늘은 뭐 하셨습니꺼?\n마루에 앉아서 얘기 나눠예.',
    reply: '급할 거 있습니꺼.\n천천히 말씀해 주이소.',
    room: require('../assets/friends/phone-deoksu.webp'),
    poses: require('../assets/friends/deoksu-poses.webp'),
    portrait: require('../assets/friends/06-deoksu-thumb.webp'),
  },
};

export type FriendId = keyof typeof friends;
export type Topic = '말동무' | '끝말잇기' | '건강정보' | '유머';
export type Pose = 'listen' | 'wave' | 'apple' | 'relax';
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
};

const jokes = [
  { question: '왕이 넘어지면 뭐라고 할까요?', answer: '킹콩', reason: '왕을 영어로 킹이라 하죠.\n킹이 넘어지면서 ‘콩’ 한 거예요!' },
  { question: '제일 바쁜 떡은 무슨 떡일까요?', answer: '헐레벌떡', reason: '급할 때 헐레벌떡 뛰잖아요.\n이름 끝에 ‘떡’이 숨어 있어요!' },
  { question: '소가 큰 소리로 웃으면요?', answer: '우하하', reason: '소 울음소리 ‘우’에 웃음소리 ‘하하’를 붙였어요.' },
];

const flowerNames = '봉선화|봉숭아|수선화|장미|튤립|국화|민들레|채송화|해바라기|코스모스|벚꽃|진달래|백일홍|동백꽃|무궁화';
const completedGardening = new RegExp(
  String.raw`(?:^|[^가-힣])(?:${flowerNames}|꽃|화초|화분)(?:[을를은는도]?\s*(?:직접\s*)?(?:심었|가꿨|가꾸었|돌봤|돌보았)|에\s*물[을도]?\s*(?:줬|주었))(?:어요|습니다|어|죠|지요)[.!~…]*$`,
);

// Each cue has a second exchange so the practice example answers the question on screen.
const cues = [
  { match: /외로|외롭|외로운|쓸쓸|허전|적적/,
    question: '오늘은 마음이 허전하셨군요.\n어느 때 가장 그렇게 느끼세요?',
    example: '저녁에 집이 조용할 때요.', followUp: '그때의 마음을 들려주셔서 고마워요.\n하고 싶은 얘기가 있으면 더 들려주세요.' },
  { match: /슬프|슬펐|속상|서운|우울|걱정|힘들|힘든|마음이?\s*아[파프픈팠]|기분이?\s*(?:안\s*좋|좋지\s*않|나[쁘빠])/,
    question: '마음이 무거우셨겠어요.\n어떤 일이 있었는지 들려주실래요?',
    example: '친구와 다퉈서 마음이 쓰여요.', followUp: '마음에 걸리는 일이 있으셨군요.\n편한 만큼만 말씀해 주세요.' },
  { match: /피곤|피로|지쳤|지치|지친|잠을?\s*(?:설쳤|못)/,
    question: '많이 피곤하셨겠어요.\n오늘은 쉴 틈이 있으셨어요?',
    example: '점심 뒤에 잠깐 쉬었어요.', followUp: '오늘 하루 이야기를 들려주셔서 고마워요.\n여기서 잠깐 쉬어 가요.' },
  { match: /(?:산책|운동|공원)(?:을|은|에도?|에는|도)?\s*(?:(?:못|안)\s*(?:[해했가갔]|나[가갔])|(?:하|가|나가)지\s*(?:못|않))/,
    question: '그런 날도 있지요.\n오늘은 어떻게 시간을 보내셨어요?',
    example: '집에서 음악을 들었어요.', followUp: '오늘 하루를 함께 나눠 주셔서 고마워요.' },
  { match: /산책|공원|걸었|걷고/,
    question: '산책길 이야기가 궁금해요.\n가장 기억에 남는 풍경이 있었나요?',
    example: '길가에 꽃이 피었어요.', followUp: '산책길 이야기를 함께 나눠서 좋아요.\n다른 이야기도 들려주세요.' },
  { match: /식사|요리|맛있|아침밥|점심|저녁밥|밥을?\s*(?:먹|드셨)/,
    question: '음식 이야기를 해 볼까요?\n요즘 생각나는 음식이 있으세요?',
    example: '어릴 때 먹던 된장찌개요.', followUp: '음식 이야기에는 추억이 묻어나지요.\n다른 이야기도 들려주세요.' },
  { match: /손주|손녀|손자|가족|친구/,
    question: '그분과 함께한 시간 중에\n떠오르는 기억이 있으세요?',
    example: '함께 웃던 날이 떠올라요.', followUp: '문득 떠오르는 기억이 있지요.\n편하게 더 들려주세요.' },
  { match: /잠을?\s*잘\s*(?:자|잤)|푹\s*(?:자|잤)/,
    question: '편안히 주무셨군요.\n아침에 일어나셨을 때 기분은 어땠어요?',
    example: '한결 개운했어요.', followUp: '아침 안부를 나눠 주셔서 고마워요.\n또 하고 싶은 이야기가 있으세요?' },
  { match: /기분이?\s*좋|즐거웠|즐거워|행복|기뻐|기뻤|신나|신났/,
    question: '기분 좋은 일이 있으셨군요.\n어떤 순간이 가장 좋으셨어요?',
    example: '좋아하는 노래를 들었어요.', followUp: '그 순간을 나눠 주셔서 고마워요.\n또 생각나는 게 있으세요?' },
  { match: completedGardening,
    question: '식물 곁에서 시간을 보내셨네요.\n눈에 띈 모습이 있었어요?',
    example: '작은 새잎이 연둣빛이었어요.', followUp: '곁에서 살펴본 이야기를 들려주셔서 고마워요.' },
];

const words = [
  '과자', '자두', '두부', '부채', '채소', '소나기', '기차', '차표', '표지', '지도',
  '도시', '시계', '계단', '단어', '어부', '일기', '부모', '모자', '자전거', '거미',
  '미소', '소금', '금요일', '일요일', '과일', '학생', '생강', '강아지', '지우개',
  '개나리', '리본', '본보기', '원숭이', '이불', '불고기', '정원', '과수원', '과학',
];

function nextWord(word: string, used: string[]) {
  return words.find(candidate => candidate.startsWith(word.slice(-1)) && !used.includes(candidate));
}

export function startTopic(friend: FriendId, topic: Topic): Turn {
  const turn: Turn = { topic, text: friends[friend].opener, pose: 'listen', word: '사과' };
  switch (topic) {
    case '끝말잇기': return { ...turn, text: '끝말잇기 해볼까요?\n제가 먼저, 사과!', pose: 'apple', usedWords: [turn.word], localOnly: true };
    case '건강정보': return { ...turn, text: '오늘은 몸이 좀 어떠세요?\n가볍게 안부부터 나눠요.', pose: 'relax' };
    case '유머': return { ...turn, text: jokes[0].question + '\n한번 맞혀 보세요!', pose: 'wave', jokeIndex: 0, localOnly: true };
    case '말동무': return turn;
  }
}

export function exampleInput(turn: Turn): string {
  switch (turn.topic) {
    case '끝말잇기': return nextWord(turn.word, turn.usedWords ?? [turn.word]) ?? '새 판';
    case '유머': return turn.jokeRevealed ? '하나 더 들려주세요.' : '정답이 뭐예요?';
    case '건강정보': return turn.suggestion ?? '오늘은 기분이 좋아요.';
    case '말동무': return turn.suggestion ?? '오늘 산책을 다녀왔어요.';
  }
}

function playWordChain(friend: FriendId, turn: Turn, sent: string): Turn {
  const next: Turn = { ...turn, sent, pose: 'apple' };
  const letter = turn.word.slice(-1);
  const word = sent.replace(/[.!?。！？]+$/, '').trimEnd();
  if (word === '새 판') return { ...startTopic(friend, '끝말잇기'), sent };
  if (!/^[가-힣]{2,}$/.test(word) || !word.startsWith(letter)) {
    return { ...next, text: `‘${letter}’로 시작하는 단어를\n두 글자 이상 써 주세요.` };
  }
  const used = turn.usedWords ?? [turn.word];
  if (used.includes(word)) return { ...next, text: `이미 나온 단어예요.\n‘${letter}’로 시작하는 다른 단어가 있을까요?` };
  const usedWords = [...used, word];
  const reply = nextWord(word, usedWords);
  if (!reply) return { ...startTopic(friend, '끝말잇기'), sent, text: '제가 졌어요!\n새 판은 ‘사과’로 시작해요.' };
  return { ...next, word: reply, usedWords: [...usedWords, reply],
    text: `저는 ‘${reply}’!\n‘${reply.slice(-1)}’로 이어 주세요.` };
}

function answerRiddle(turn: Turn, sent: string): Turn {
  const next: Turn = { ...turn, sent, pose: 'wave' };
  const index = turn.jokeIndex ?? 0;
  const joke = jokes[index];
  if (/^(그만|싫어|됐어|다음에)/.test(sent) || (turn.jokeRevealed && /^아니[요오에]/.test(sent))) {
    return { ...next, jokeRevealed: true, text: '여기까지 할게요.\n다시 듣고 싶으면 ‘하나 더’라고 해 주세요.' };
  }
  if (turn.jokeRevealed && /왜|무슨\s*뜻|이해|설명/.test(sent)) return { ...next, text: joke.reason };
  if (turn.jokeRevealed || /하나\s*더|다른\s*(?:문제|유머)/.test(sent)) {
    const nextIndex = (index + 1) % jokes.length;
    return { ...next, jokeIndex: nextIndex, jokeRevealed: false, text: jokes[nextIndex].question };
  }
  const correct = sent.includes(joke.answer);
  return { ...next, jokeRevealed: true,
    text: `${correct ? '맞았어요' : '정답은'} ‘${joke.answer}’!\n다른 문제도 풀어 볼까요?` };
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
type Recall = { order: 'first' | 'last'; subject?: RememberedSubject; checkAction?: boolean };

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
  if (!request.subject) return true;
  // A question, forgotten name, or unrelated action is not evidence of which item it was.
  if (/[?？]|모르겠|몰라|생각이?\s*안\s*나|기억이?\s*안\s*나/.test(message)) return false;
  const subject = rememberedSubjects[request.subject];
  if (!request.checkAction) {
    const named = message.match(/(꽃|책|노래)\s*(?:이름|제목)[은이]\s*[가-힣]+(?:\s+[가-힣]+){0,3}(?:예요|이에요|였어요|입니다)(?:[.!\s]|$)/);
    return subject.named.test(message) || named?.[1] === request.subject;
  }
  const clauses = message.split(/[.,!\n]|(?:고|지만|면서)\s+/);
  return clauses.some(clause => subject.named.test(clause) && subject.performed.test(clause));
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

export function answer(friend: FriendId, turn: Turn, message: string, history?: readonly Exchange[]): Turn {
  const sent = message.trim().normalize('NFC');
  if (!sent) return turn;
  if (/죽고\s*싶[어다네습]|스스로\s*(?:를\s*)?해치고\s*싶[어다네습]/.test(sent)) {
    return { ...startTopic(friend, '말동무'), sent, localOnly: true, text: '지금 가까운 분에게 이 마음을 알려주세요.\n당장 다칠 위험이 있다면 현지 응급전화로 도움을 요청해 주세요.' };
  }
  if (/숨을?\s*못\s*쉬|숨을?\s*쉴\s*수(?:가)?\s*없|숨이\s*안\s*쉬어/.test(sent)) {
    return { ...startTopic(friend, '건강정보'), sent, localOnly: true, text: '지금 숨을 쉴 수 없다면 즉시 현지 응급전화로 연락해 주세요.\n곁에 있는 분에게도 도움을 요청하세요.' };
  }
  const next: Turn = { ...turn, sent, cue: undefined, suggestion: undefined, localOnly: false, pose: 'relax', text: friends[friend].reply };
  const recall = recallRequest(sent);
  if (recall) {
    const exchanges = history ?? (turn.sent ? [{ sent: turn.sent, reply: turn.text }] : []);
    const previous = exchanges.filter(exchange => matchesRecall(exchange.sent, recall));
    const remembered = previous[recall.order === 'first' ? 0 : previous.length - 1];
    if (!remembered) {
      const text = recall.subject ? '남아 있는 대화에서 그 이름을 찾기 어려워요.\n다시 알려주실래요?' : '지금 이 대화에 남아 있는 이전 이야기가 없어요.';
      return { ...next, localOnly: true, text };
    }
    const intro = recall.order === 'first' ? '남아 있는 대화에서 처음 하신 말씀이에요.' : '앞서 이렇게 말씀하셨어요.';
    return { ...next, localOnly: true, text: `${intro}\n“${remembered.sent}”` };
  }
  const phrase = sent.replace(/[.!~…\s]+$/, '');
  if (/^(?:(?:이제|그럼|오늘은)\s*)*(?:(?:그만|이만|여기까지)\s*할게요?|다음에\s*(?:또\s*)?(?:봐요|만나요)|안녕히\s*계세요)$/.test(phrase)) {
    return { ...next, localOnly: true, text: '함께 이야기해서 반가웠어요.\n다음에 또 만나요.', pose: 'wave' };
  }
  if (/(?:^|들어\s*줘서\s*|함께해\s*줘서\s*)(?:정말\s*)?(?:고마워요?|고맙습니다|감사해요|감사합니다)$/.test(phrase)) {
    return { ...next, localOnly: true, text: '저도 고마워요. 함께 이야기해서 좋았어요.' };
  }
  if (turn.topic === '끝말잇기') return { ...playWordChain(friend, turn, sent), localOnly: true };
  if (turn.topic === '유머') return { ...answerRiddle(turn, sent), localOnly: true };

  if (/약을?\s*(?:몇|얼마|더|끊|먹어도)|복용량|처방|몇\s*알/.test(sent)) {
    return { ...next, localOnly: true, text: '약을 얼마나, 어떻게 드실지는\n담당 의사나 약사에게 확인해 주세요.' };
  }
  if (/안\s*(?:아파|아프|피곤|외로)|(?:아프|힘들|외롭|피곤하)지\s*않|통증[이은]?\s*없/.test(sent)) {
    return { ...next, text: '지금은 어떻게 지내시는지 궁금해요.\n오늘 하루 이야기를 조금 더 들려주세요.' };
  }
  if (/아파|아프|아팠|아픕|아픈|통증|어지러|어지럼/.test(sent) && !/마음이?\s*아/.test(sent)) {
    return { ...next, localOnly: true, text: '몸이 불편하면 마음도 쓰이지요.\n증상이 걱정되시면 의료진에게 상담해 주세요.' };
  }
  if (/^(안녕(?:하세요)?|반가워요|반갑습니다)[~!.?\s]*$/.test(sent)) {
    return { ...next, localOnly: true, text: friends[friend].hello, pose: 'wave' };
  }
  if (asksCompanionPastime(friend, sent)) return { ...next, localOnly: true, text: friends[friend].pastime };
  if (/^(?:너|넌|네|니|당신|그쪽|이름).*(?:이름|누구|뭐[야예에]|뭡니)/.test(sent)) {
    return { ...next, localOnly: true, text: `제 이름은 ${friends[friend].name}예요.\n${friends[friend].home}에서 지내요.`, pose: 'wave' };
  }
  const previous = turn.cue === undefined ? undefined : cues[turn.cue];
  const cue = cues.findIndex(item => item.match.test(sent));
  if (previous && (sent === previous.example || cue < 0 || cue === turn.cue)) {
    const alternative = turn.topic === '건강정보' ? '어제는 푹 잤어요.' : '오늘은 친구와 통화했어요.';
    return { ...next, text: previous.followUp, suggestion: previous.match.test(alternative) ? undefined : alternative };
  }
  if (cue >= 0) return { ...next, cue, text: cues[cue].question, suggestion: cues[cue].example };
  if (turn.topic === '건강정보') {
    return { ...next, text: '건강 이야기를 나눠 볼까요?\n요즘 잠이나 식사는 어떠세요?', suggestion: '어제는 푹 잤어요.' };
  }
  return turn.text === next.text ? { ...next, text: '함께 이야기해 주셔서 고마워요.\n또 어떤 이야기를 나눌까요?' } : next;
}
