import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Raddad AI',
  description: 'AI WhatsApp assistant for small businesses'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar">
      <body>{children}</body>
    </html>
  );
}
