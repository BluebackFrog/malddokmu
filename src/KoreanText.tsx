import { Platform, Text as NativeText, type TextProps } from 'react-native';

// Android permits breaks between Hangul syllables even with its balanced line breaker.
// Join syllables only for display. Selection, accessibility and speech use the original.
export function KoreanText({ children, accessibilityLabel, ...props }: TextProps) {
  if (Platform.OS === 'android' && !props.selectable) {
    const text = Array.isArray(children) && children.every(part => typeof part === 'string' || typeof part === 'number')
      ? children.join('')
      : children;
    if (typeof text === 'string' && /[가-힣]{2}/.test(text)) {
      return <NativeText {...props} accessibilityLabel={accessibilityLabel ?? text}>
        {text.replace(/([가-힣])(?=[가-힣])/g, '$1\u2060')}
      </NativeText>;
    }
  }
  return <NativeText lineBreakStrategyIOS="hangul-word" {...props} accessibilityLabel={accessibilityLabel}>{children}</NativeText>;
}
