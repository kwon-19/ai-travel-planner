import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    kakaoKey: process.env.KAKAO_MAP_KEY || process.env.NEXT_PUBLIC_KAKAO_MAP_KEY || '',
  });
}
