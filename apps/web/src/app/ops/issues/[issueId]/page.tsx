'use client';
import { useParams } from 'next/navigation';
import { IssueDetail } from '../issue-detail';

/** One issue with every data point needed to resolve it or decide, and the actions allowed. */
export default function IssuePage() {
  const { issueId } = useParams<{ issueId: string }>();
  return <IssueDetail issueId={issueId} />;
}
