import { useLocalSearchParams } from 'expo-router';
import { StepPage } from '~/developers/home-page';

/** `call`: the first one; `payment`: a test payment. */
export default function StepScreen() {
  const { step = '' } = useLocalSearchParams<{ step: string }>();
  return <StepPage step={step} />;
}
