import { Redirect } from 'expo-router';
import { Platform } from 'react-native';
import { ConversationHome } from '../ConversationHome';

export default function Guest() {
  return Platform.OS === 'web' ? <ConversationHome /> : <Redirect href="/" />;
}
