import { Suspense } from 'react';

export const instant = false;

export default function RoomLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
          여행 방 불러오는 중...
        </div>
      }
    >
      {children}
    </Suspense>
  );
}
