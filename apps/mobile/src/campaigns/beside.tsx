import { Chosen } from '~/pad/chosen';
import { FirstOf } from '~/pad/two';
import { Campaign } from './campaign';
import { Campaigns } from './campaigns';

/** The list; on an iPad, where the list keeps its place, the first of them open beside it. */
export const CampaignsBeside = ({ start }: { start?: 'new' }) => (
  <FirstOf
    list={<Campaigns start={start} />}
    draw={(id) => <Campaign key={id} id={id} />}
    none={<Chosen icon="flag" words="Choose a campaign" />}
  />
);
