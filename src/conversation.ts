import type { ChatSource } from './chat';
import { companionProfiles } from './companionProfiles';

export const friends = {
  hodam: {
    ...companionProfiles.hodam,
    room: require('../assets/friends/phone-hodam.webp'),
    idle: require('../assets/friends/hodam-idle.webp'),
    portrait: require('../assets/friends/02-hodam-thumb.webp'),
  },
  boksil: {
    ...companionProfiles.boksil,
    room: require('../assets/friends/phone-boksil.webp'),
    idle: require('../assets/friends/boksil-idle.webp'),
    portrait: require('../assets/friends/01-boksil-thumb.webp'),
  },
  dodam: {
    ...companionProfiles.dodam,
    room: require('../assets/friends/phone-dodam.webp'),
    idle: require('../assets/friends/dodam-idle.webp'),
    portrait: require('../assets/friends/03-dodam-thumb.webp'),
  },
  boksoon: {
    ...companionProfiles.boksoon,
    room: require('../assets/friends/phone-boksoon.webp'),
    idle: require('../assets/friends/boksoon-idle.webp'),
    portrait: require('../assets/friends/05-boksoon-thumb.webp'),
  },
  deoksu: {
    ...companionProfiles.deoksu,
    room: require('../assets/friends/phone-deoksu.webp'),
    idle: require('../assets/friends/deoksu-idle.webp'),
    portrait: require('../assets/friends/06-deoksu-thumb.webp'),
  },
};

export type FriendId = keyof typeof friends;
export type Topic = '말동무' | '끝말잇기' | '건강정보' | '유머';
export type Pose = 'greet' | 'listen' | 'wave' | 'apple' | 'relax';
export type Turn = {
  topic: Topic; text: string; pose: Pose; word: string;
  usedWords?: string[]; sent?: string; sources?: ChatSource[];
};

const startingWord = '사과';

export function greetingTurn(friend: FriendId): Turn {
  return { ...startTopic(friend, '말동무'), text: friends[friend].hello, pose: 'greet' };
}

export function startTopic(friend: FriendId, topic: Topic): Turn {
  const turn: Turn = { topic, text: friends[friend].opener, pose: 'listen', word: startingWord };
  switch (topic) {
    case '끝말잇기': return { ...turn, usedWords: [startingWord], text: '끝말잇기 해볼까요?\n제가 먼저, 사과!', pose: 'apple' };
    case '건강정보': return { ...turn, text: '오늘은 몸이 좀 어떠세요?\n가볍게 안부부터 나눠요.', pose: 'relax' };
    case '유머': return { ...turn, text: '왕이 넘어지면 뭐라고 할까요?\n한번 맞혀 보세요!', pose: 'wave' };
    case '말동무': return turn;
  }
}

// 이 목록은 말동무의 답과 연습 예시에만 쓴다. 사용자는 다른 단어도 낼 수 있다.
const words = [
  '과자', '자두', '두부', '부채', '채소', '소나기', '기차', '차표', '표지', '지도',
  '도시', '시계', '계단', '단어', '어부', '일기', '과일', '자동차', '두더지', '부자',
  '소금', '기구', '차도', '표시', '지구', '도자기', '시소', '계기', '단지', '학자',
  '구두', '금고', '고기',
];

function wordsInRound(turn: Turn): Set<string> {
  return new Set([startingWord, ...(turn.usedWords ?? []), turn.word || startingWord]);
}

function nextWord(lastWord: string, used: Set<string>): string | undefined {
  const letter = lastWord.slice(-1);
  return words.find(word => word.startsWith(letter) && !used.has(word));
}

export function exampleInput(turn: Turn): string {
  switch (turn.topic) {
    case '끝말잇기': return nextWord(turn.word || startingWord, wordsInRound(turn)) ?? '';
    case '유머': return '왕이 넘어지면 뭐라고 해요?';
    case '건강정보': return '오늘은 기분이 좋아요.';
    case '말동무': return '오늘 산책을 다녀왔어요.';
  }
}

export function answer(friend: FriendId, turn: Turn, sent: string): Turn {
  const next: Turn = { ...turn, sent, sources: undefined, pose: 'relax', text: friends[friend].reply };
  if (turn.topic === '끝말잇기') {
    const lastWord = turn.word || startingWord;
    const letter = lastWord.slice(-1);
    const game: Turn = { ...next, word: lastWord, pose: 'apple' };
    const word = sent.trim();
    if (!/^[가-힣]{2,}$/.test(word) || !word.startsWith(letter)) {
      return { ...game, text: `‘${letter}’로 시작하는 단어를\n두 글자 이상 써 주세요.` };
    }

    const used = wordsInRound(turn);
    if (used.has(word)) {
      return { ...game, text: `이미 나온 단어예요.\n‘${letter}’로 시작하는 다른 단어를 써 주세요.` };
    }
    used.add(word);
    const reply = nextWord(word, used);
    if (!reply) {
      return { ...game, word: startingWord, usedWords: [startingWord], text: '제가 졌어요! 새 판은 ‘사과’로 시작할게요.' };
    }
    used.add(reply);
    return {
      ...game, word: reply, usedWords: [...used],
      text: `저는 ‘${reply}’!\n‘${reply.slice(-1)}’로 이어 주세요.`,
    };
  }
  if (turn.topic === '유머') return { ...next, text: '킹콩!\n왕이 쿵 하고 넘어졌대요.', pose: 'wave' };
  if (turn.topic === '건강정보') return { ...next, text: '들려주셔서 고마워요.\n오늘 내 몸에 해 준 일을 떠올려 볼까요?' };
  return next;
}
