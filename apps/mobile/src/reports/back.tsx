import type { ReactNode } from 'react';
import { Alone, Bone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Stale } from './parts';

type Read = {
  data: unknown;
  error: unknown;
  reload: () => Promise<unknown>;
};

/** The page of a finished week or month: being read, not there (`gone`), not loaded, or what it says. */
export function LookBackPage({
  title,
  testID,
  read,
  gone,
  middle = false,
  children,
}: {
  title: string;
  testID: string;
  /** Null when there is nothing to read. */
  read: Read | null;
  gone: { title: string; body: string } | null;
  middle?: boolean;
  children: ReactNode;
}) {
  const shown = read === null || Boolean(read.data);
  return (
    <Screen
      title={title}
      small
      testID={testID}
      reads={read ? [read] : undefined}
      middle={shown ? middle : Boolean(read.error)}
    >
      {shown ? (
        <>
          {read?.error ? <Stale read={read} /> : null}
          {children}
        </>
      ) : !read.error ? (
        <>
          <Bone height={300} />
          <RowBones rows={4} label={`Loading ${title.toLowerCase()}`} />
        </>
      ) : gone ? (
        <Alone icon="cal" title={gone.title} body={gone.body}>
          <Button
            kind="purple"
            label="See earnings"
            href="/dashboard/earnings"
          />
        </Alone>
      ) : (
        <LoadFailed onRetry={read.reload} />
      )}
    </Screen>
  );
}
