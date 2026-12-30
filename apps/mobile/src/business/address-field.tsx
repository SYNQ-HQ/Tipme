import type { ComponentProps } from 'react';
import { Field } from '~/ui/field';

/** Part of a page's address, after the part that is fixed. */
export const AddressField = (
  props: Omit<ComponentProps<typeof Field>, 'lead'> & { lead: string },
) => (
  <Field
    autoCapitalize="none"
    autoComplete="off"
    autoCorrect={false}
    {...props}
  />
);
