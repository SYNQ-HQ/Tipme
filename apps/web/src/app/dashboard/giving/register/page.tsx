import type { Metadata } from 'next';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: GIVING_COPY.setup.register.title };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell).
export const instant = false;

export default function RegisterPage() {
  return <RegisterForm />;
}
