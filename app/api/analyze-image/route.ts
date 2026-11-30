import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { groq } from '@ai-sdk/groq';

export async function POST(req: Request) {
  try {
    const { ocrText, destination } = await req.json();

    if (!ocrText || ocrText.trim().length < 2) {
      return NextResponse.json(
        { error: '사진에서 글자(간판/장소명)를 찾지 못했습니다. 간판이나 텍스트가 보이는 사진을 올려주세요.' },
        { status: 400 }
      );
    }

    const { text } = await generateText({
      model: groq('openai/gpt-oss-120b'),
      maxRetries: 1,
      prompt: `다음은 사용자가 여행 채팅방에 올린 사진(간판 또는 지도/블로그 캡처)에서 추출한 텍스트입니다.
현재 여행지 지역은 '${destination || '대한민국'}'입니다.
추출된 텍스트에서 가장 핵심적인 '실제 상호명 또는 랜드마크 공식 명칭' 하나를 찾아 아래 JSON 형식으로만 응답하세요.

[추출된 사진 텍스트]
${ocrText}

[응답 JSON 형식]
{"place_name": "정확한 상호명 (예: 스타필드 수원)", "category": "식당|카페|관광지|쇼핑|숙소|기타", "description": "한 줄 설명"}`,
    });

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const jsonString = jsonMatch?.at(0);
    if (!jsonString) {
      throw new Error('AI 장소 분석 실패');
    }

    const result = JSON.parse(jsonString);
    return NextResponse.json({ success: true, result });
  } catch (error: any) {
    console.error('이미지 분석 오류:', error);
    return NextResponse.json(
      { error: error?.message || '장소 분석 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
