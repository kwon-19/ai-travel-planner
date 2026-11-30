import { NextResponse } from 'next/server';
import { connection } from 'next/server';

export async function GET() {
  await connection();
  return NextResponse.json({
    kakaoKey: process.env.KAKAO_MAP_KEY || process.env.NEXT_PUBLIC_KAKAO_MAP_KEY || '',
  });
}
