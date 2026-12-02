import AsyncStorage from '@react-native-async-storage/async-storage';

import { friends, type FriendId } from './conversation';

const key = 'malddokmu.preferredFriend';

export async function loadPreferredFriend(): Promise<FriendId> {
  try {
    const saved = await AsyncStorage.getItem(key);
    if (saved && Object.hasOwn(friends, saved)) return saved as FriendId;
  } catch {
    // The conversation is usable even when device storage is unavailable.
  }
  return 'hodam';
}

export function savePreferredFriend(friend: FriendId) {
  void AsyncStorage.setItem(key, friend).catch(() => {});
}
