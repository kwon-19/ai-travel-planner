import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { groq } from '@ai-sdk/groq';

export async function POST(req: Request) {
  try {
    const { imageBase64, destination } = await req.json();

    if (!imageBase64) {
      return NextResponse.json({ error: '이미지 데이터가 없습니다.' }, { status: 400 });
    }

    const { text } = await generateText({
      model: groq('meta-llama/llama-4-scout-17b-16e-instruct'),
      maxRetries: 1,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `당신은 한국의 여행지, 맛집, 카페, 랜드마크를 정확히 찾아내는 여행 전문가입니다.
이 사진 속 장소가 어디인지(간판 텍스트, 인테리어, 대표 메뉴, 주변 건축물, 풍경 단서 활용) 분석하세요.
현재 일행이 계획 중인 여행지 지역은 '${destination || '대한민국'}'입니다.

반드시 아래 JSON 형식(마크다운 백틱 없이 순수 JSON만)으로 답하세요:
{
  "place_name": "추정되는 정확한 상호명 또는 랜드마크 공식 명칭 (예: 화성행궁, 카페베네 수원아이파크몰점)",
  "category": "식당 | 카페 | 관광지 | 숙소 | 기타",
  "confidence": "높음 | 보통 | 낮음",
  "description": "사진 속 단서와 장소 특징 한 줄 설명"
}`,
            },
            {
              type: 'image',
              image: imageBase64,
            },
          ],
        },
      ],
    });

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const jsonString = jsonMatch?.at(0);
    if (!jsonString) {
      throw new Error('AI 응답을 JSON으로 파싱할 수 없습니다.');
    }

    const result = JSON.parse(jsonString);
    return NextResponse.json({ success: true, result });
  } catch (error) {
    console.error('이미지 분석 오류:', error);
    return NextResponse.json(
      { error: '사진 속 장소를 인식하는 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
