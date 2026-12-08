import { isFreeBeta } from './serviceMode';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { KoreanText as Text } from './KoreanText';
import { colors } from './styles';

const sections = [
  {
    title: '로그인할 때',
    body: '말똑무는 카카오, Google 또는 Apple에서 받은 회원 식별번호와 표시 이름으로 계정을 구분해요. 가입 시각과 최근 로그인 시각도 저장해요. Google과 Apple은 탈퇴할 때 연결을 해제할 수 있도록 인증 정보를 암호화해 보관해요.',
  },
  {
    standardOnly: true,
    title: '만 60세 무료 혜택을 확인할 때',
    body: '카카오에서 출생 연도와 생일 제공에 동의하면 말똑무가 만 60세 이상인지 확인해요. 서버에는 확인 결과만 남기고, 로그인 기간 중 만 60세가 되면 혜택을 시작할 날짜도 저장해요. 동의는 선택이에요. 동의하지 않아도 일반 회원으로 대화할 수 있어요.',
  },
  {
    title: '손님으로 체험할 때',
    body: '손님 대화 기록은 이 기기에만 저장해요. 말똑무는 앱에 저장한 손님 식별 정보나 브라우저 쿠키로 손님을 구분하고 서버에 체험 이용 상태를 기록해요. 로그인하면 손님으로 이용한 대화도 회원 체험에 포함돼요.',
  },
  {
    title: 'AI와 대화할 때',
    body: '서버 AI로 답변을 만들 때는 지금 보낸 말과 최근 주고받은 대화를 OpenAI에 보내요. 건강정보에 답할 때는 질문을 바탕으로 공공기관 자료를 검색할 수 있어요.',
  },
  {
    title: '말로 입력하거나 답변을 들을 때',
    body: '받아쓰기는 휴대폰이나 브라우저의 음성 인식 서비스를 사용해요. 서비스 설정에 따라 음성이 해당 제공업체로 전달될 수 있어요. 말똑무는 녹음을 저장하지 않아요. 받아쓰기가 끝나면 인식한 글을 말똑무에 자동으로 보내요. 캐릭터 음성으로 읽을 때는 답변 글을 타입캐스트에 보내요. 기기 음성은 휴대폰의 음성 서비스를 이용해요.',
  },
  {
    standardOnly: true,
    title: '이용권을 결제할 때',
    body: '말똑무는 결제를 확인하기 위해 카카오페이에 회원 번호, 주문 번호, 상품과 금액을 보내요. 결제·취소 내역은 탈퇴 후에도 거래를 확인할 수 있도록 주문 기록에 남아요. 대화 이용료는 AI와 음성 서비스의 사용량을 기준으로 계산해요.',
  },
  {
    title: '대화는 어디에 남나요?',
    body: '회원이 보낸 말과 답변은 회원 번호, 시각, 말동무, 주제, 처리 결과와 함께 운영자의 비공개 Google 스프레드시트에 저장돼요. 운영자가 이 기록을 볼 수 있어요. 기기 답변과 끝말잇기도 기록돼요. 휴대폰의 ‘이전 대화’에서는 이 기기에 저장된 최근 문답을 볼 수 있어요.',
  },
  {
    title: '기록을 지우려면',
    body: '손님 대화 기록을 지우려면 앱을 삭제하거나 브라우저의 사이트 데이터를 지워 주세요. 회원은 화면 위의 ‘설정’을 열어 ‘계정’ 아래의 ‘회원 탈퇴’를 누르고 ‘기록을 삭제하고 탈퇴하기’를 선택하세요. 말똑무 서버의 회원 정보와 대화 기록, 지금 쓰는 기기의 해당 회원 기록이 삭제돼요. 다른 기기에 저장된 기록은 그 기기에 남아요.',
  },
];

function policyAddress(value: string | undefined): `https://${string}` | undefined {
  if (!value?.trim()) return;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href as `https://${string}`;
  } catch { /* 공개 주소가 없을 때도 앱 안에서 데이터 이용 안내를 읽을 수 있다. */ }
}

const policyUrl = policyAddress(process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL);

export function DataUseNotice() {
  return <View style={styles.content}>
    {sections.filter(section => !section.standardOnly || !isFreeBeta()).map(({ title, body }) => <View key={title} style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      <Text selectable style={styles.body}>{body}</Text>
    </View>)}
    {policyUrl && <Link href={policyUrl} target="_blank" rel="noopener noreferrer" style={styles.link}>
      개인정보처리방침 전문 보기
    </Link>}
  </View>;
}

const styles = StyleSheet.create({
  content: { gap: 24 },
  section: { gap: 6 },
  heading: { color: colors.ink, fontSize: 20, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 19, lineHeight: 29 },
  link: { color: colors.green, fontSize: 17, fontWeight: '600', textDecorationLine: 'underline', paddingVertical: 12 },
});
