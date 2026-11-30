import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: '같이 짜는 AI 여행 플래너 ✈️',
  description: '일행과 실시간 채팅하며 취향을 조율하고, AI가 최적 동선·맛집·주차장까지 한 번에 완성하는 스마트 여행 플래너',
  openGraph: {
    title: '같이 짜는 AI 여행 플래너 ✈️',
    description: '링크 하나로 일행과 함께 대화하며 완벽한 여행 코스와 지도를 완성해보세요!',
    siteName: 'AI Travel Planner',
    locale: 'ko_KR',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        {children}
      </body>
    </html>
  );
}
