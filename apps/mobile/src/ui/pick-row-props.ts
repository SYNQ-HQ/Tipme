export interface PickRowProps {
  title: string;
  mode: 'date' | 'time';
  value: Date;
  /** The first and the last that can be picked. */
  least?: Date;
  most?: Date;
  testID: string;
  onPick: (at: Date) => void;
  /** It can be left out again. */
  remove?: { label: string; onPress: () => void };
}
