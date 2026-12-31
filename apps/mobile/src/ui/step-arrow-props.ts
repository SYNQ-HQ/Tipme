export interface StepArrowProps {
  label: 'Earlier' | 'Later';
  /** Null: there is none that way. */
  onPress: (() => void) | null;
}
