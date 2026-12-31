import { IconButton } from './press';
import type { StepArrowProps } from './step-arrow-props';
import { useTheme } from './theme';

export function StepArrow({ label, onPress }: StepArrowProps) {
  const t = useTheme();
  return (
    <IconButton
      plain
      icon={label === 'Earlier' ? 'back' : 'chev'}
      label={label}
      color={onPress ? t.link : t.cardQuiet}
      disabled={!onPress}
      onPress={onPress ?? undefined}
    />
  );
}
