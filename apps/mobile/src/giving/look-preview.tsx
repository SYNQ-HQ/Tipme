import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import {
  accentValues,
  STUDIO_STYLES,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingOrganisationDetail,
  type StudioCuratedAccentId,
  type StudioStyleId,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce } from '@tipme/domain';
import { usePrivateLogo } from '@/lib/business/logo';
import { givingImagePreviewPath } from '@/lib/giving/setup-api';
import { Logo } from '~/ui/avatar';
import { Icon } from '~/ui/icon';
import { Txt } from '~/ui/type';
import { CategoryIcon } from './category-icon';

export type Choice = {
  style: StudioStyleId;
  accent: StudioCuratedAccentId | null;
};

/**
 * The top of the giving page in this look: who it is for, and the first thing someone giving is asked. A
 * picture of it, so nothing in it can be pressed and a screen reader has the words under it instead.
 */
export function LookPreview({
  organisation,
  categories,
  branches,
  look,
  whole = false,
}: {
  organisation: GivingOrganisationDetail;
  categories: GivingCategoryRow[];
  branches: GivingBranchRow[];
  look: Choice;
  /** It is all of a phone's screen, not a card of its own. */
  whole?: boolean;
}) {
  const { id, name, logoPath, coverPath, status } = organisation;
  const logo = usePrivateLogo(givingImagePreviewPath(id, 'logo'), logoPath);
  const cover = usePrivateLogo(givingImagePreviewPath(id, 'cover'), coverPath);
  const mode = STUDIO_STYLES[look.style].naturalMode;
  const { bg, card, line, fg, fg2 } = STUDIO_STYLES[look.style].neutrals[mode];
  const { fill, label } = accentValues(look.style, look.accent, mode);
  // Where they give comes first while there are branches to choose.
  const places = branchesInForce(organisation)
    ? branches.filter((branch) => !branch.closed)
    : [];
  const shown = categories.filter(
    (one) => !one.hidden && !one.archived && !one.branchId,
  );
  const ink = { color: fg };
  return (
    <View
      testID="giving-look-preview"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        whole ? styles.whole : styles.page,
        { backgroundColor: bg, borderColor: line },
      ]}
    >
      {cover && (
        <Image source={cover} style={styles.cover} contentFit="cover" />
      )}
      <View style={styles.inner}>
        <View style={styles.who}>
          <Logo name={name} src={logo} size={56} />
          <View style={styles.grow}>
            <Txt kind="lead" {...ink}>
              {name}
            </Txt>
            {status === 'verified' && (
              <View style={styles.badge}>
                <Icon name="check" size={14} color={fg2} />
                <Txt kind="tiny" weight={600} color={fg2}>
                  {GIVING_COPY.verified}
                </Txt>
              </View>
            )}
          </View>
        </View>
        <Txt kind="card" {...ink}>
          {places.length > 0
            ? GIVING_COPY.page.branchQuestion
            : GIVING_COPY.whatToGive}
        </Txt>
        {places.map((branch) => (
          <View
            key={branch.id}
            style={[styles.line, { backgroundColor: card, borderColor: line }]}
          >
            <Txt weight={700} {...ink}>
              {branch.name}
            </Txt>
            <Txt kind="tiny" color={fg2}>
              {branch.city}
            </Txt>
          </View>
        ))}
        {places.length === 0 && (
          <View style={styles.purposes}>
            {shown.map((one) => (
              <View
                key={one.id}
                style={[
                  styles.purpose,
                  { backgroundColor: card, borderColor: line },
                ]}
              >
                <View style={[styles.face, { backgroundColor: fill }]}>
                  <CategoryIcon icon={one.icon} color={label} size={20} />
                </View>
                <Txt kind="small" weight={700} {...ink}>
                  {one.name}
                </Txt>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  page: { overflow: 'hidden', borderRadius: 28, borderWidth: 1 },
  whole: { flex: 1, overflow: 'hidden' },
  cover: { width: '100%', aspectRatio: 3 },
  inner: { padding: 18, gap: 12 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  line: { padding: 14, borderRadius: 16, borderWidth: 1 },
  purposes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  purpose: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  face: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
