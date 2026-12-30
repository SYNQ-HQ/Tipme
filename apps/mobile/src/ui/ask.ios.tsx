import { Alert } from 'react-native';

/** A question in the middle of the screen: the phone's own. */
export const Ask = {
  alert: (...said: Parameters<typeof Alert.alert>) => Alert.alert(...said),
  prompt: (...said: Parameters<typeof Alert.prompt>) => Alert.prompt(...said),
};
/** The phone draws them. */
export const Asks = () => null;
