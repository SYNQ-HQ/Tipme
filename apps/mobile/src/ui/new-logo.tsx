import { StyleSheet, View } from 'react-native';
import { ImagePicker } from '@/components/image-picker/image-picker';
import type { NewLogo } from '@/lib/use-new-logo';
import { Logo } from './avatar';
import type { IconName } from './icon';
import { Face } from './parts';
import { PicturePull } from './picture-pull';

const FACE = 96;

/** At the top of a form that makes a business or an organisation (the board, batch 45): a logo, if they like. */
export function NewLogoField({
  name,
  icon,
  logo,
  error,
  disabled,
}: {
  name: string;
  /** What stands there until one is chosen. */
  icon: IconName;
  logo: NewLogo;
  /** Why it was refused, once it was sent. */
  error?: string;
  disabled: boolean;
}) {
  const has = logo.url !== null;
  return (
    <View style={styles.at}>
      <ImagePicker
        kind="logo"
        keepAlpha
        hasImage={has}
        tile={
          has ? (
            <Logo name={name} src={logo.url} size={FACE} />
          ) : (
            <Face icon={icon} size={FACE} />
          )
        }
        limits=""
        error={error}
        disabled={disabled}
        onSave={logo.save}
        around={(picture, { choose, take, saving }) => (
          <PicturePull
            what="logo"
            has={has}
            busy={saving}
            choose={choose}
            take={take}
            remove={logo.remove}
            under={has ? 'Change logo' : 'Add logo'}
          >
            {picture}
          </PicturePull>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  at: { alignItems: 'center', marginBottom: 20 },
});
