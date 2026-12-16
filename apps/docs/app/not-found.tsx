import { HomeLayout } from 'fumadocs-ui/layouts/home';
import Link from 'next/link';
import { baseOptions } from '@/lib/layout.shared';

export default function NotFound() {
  return (
    <HomeLayout {...baseOptions()}>
      <main className="tm-not-found">
        <h1>This page isn&apos;t here.</h1>
        <p>
          It may have moved. Start again from the{' '}
          <Link href="/">developer home</Link>.
        </p>
      </main>
    </HomeLayout>
  );
}
