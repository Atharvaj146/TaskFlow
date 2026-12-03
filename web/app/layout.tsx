import type { Metadata } from 'next';
import './globals.css';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { AuthProvider } from '@/components/auth/AuthProvider';
import { SocketProvider } from '@/components/socket/SocketProvider';

export const metadata: Metadata = {
  title: {
    default: 'Project & Task Management',
    template: '%s | PTM',
  },
  description: 'A collaborative project and task management platform for modern teams.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900">
        <ToastProvider>
          <AuthProvider>
            <SocketProvider>{children}</SocketProvider>
          </AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
