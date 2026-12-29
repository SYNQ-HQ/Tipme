import { BusinessLogoTile } from '@/components/business/business-logo-tile';

/** An organisation's logo, or the first letter of its name. The name is always beside it. */
export function PubOrg({ name, src }: { name: string; src: string | null }) {
  return <BusinessLogoTile name={name} src={src} className="pub-org" />;
}
