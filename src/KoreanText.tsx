import { Platform, Text as NativeText, type TextProps } from 'react-native';

// 안드로이드에서 ‘20초’, ‘두’로 같은 어절이 갈라지지 않도록 표시용 글자만 묶는다.
export function KoreanText({ children, accessibilityLabel, ...props }: TextProps) {
  if (Platform.OS === 'android' && !props.selectable) {
    const text = Array.isArray(children) && children.every(part => typeof part === 'string' || typeof part === 'number')
      ? children.join('')
      : children;
    if (typeof text === 'string' && /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(text)) {
      return <NativeText {...props} accessibilityLabel={accessibilityLabel ?? text}>
        {text.replace(/[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9‘’“”"']+/g, word =>
          /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(word) ? [...word].join('\u2060') : word)}
      </NativeText>;
    }
  }
  return <NativeText lineBreakStrategyIOS="hangul-word" {...props} accessibilityLabel={accessibilityLabel}>{children}</NativeText>;
}
