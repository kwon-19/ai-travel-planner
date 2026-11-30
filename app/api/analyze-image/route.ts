import { NextResponse } from 'next/server';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { imageBase64, destination } = await req.json();

    if (!imageBase64) {
      return NextResponse.json({ error: '이미지 데이터가 없습니다.' }, { status: 400 });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'GROQ_API_KEY가 설정되지 않았습니다.' }, { status: 500 });
    }

    const imageUrl = imageBase64.startsWith('data:')
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;

    const res = await fetch('https://groq.com', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        temperature: 0.1,
        max_tokens: 250,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `이 이미지에 적힌 한글·영문 텍스트, 간판, 제목 또는 풍경을 보고 어느 장소인지 파악하세요. 참고 여행지: '${destination || '대한민국'}'.
반드시 아래 JSON 형식으로만 답하세요:
{"place_name": "정확한 상호명 (예: 스타필드 수원)", "category": "식당|카페|관광지|쇼핑|숙소|기타", "description": "한 줄 설명"}`,
              },
              {
                type: 'image_url',
                image_url: { url: imageUrl },
              },
            ],
          },
        ],
      }),
    });

    const rawBody = await res.text();
    if (!rawBody) {
      return NextResponse.json({ error: 'AI 서버 응답이 비어 있습니다.' }, { status: 500 });
    }

    const data = JSON.parse(rawBody);
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message || `Groq 오류 (${res.status})` },
        { status: 500 }
      );
    }

    const content: string = data?.choices?.at(0)?.message?.content || '';
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    const jsonString = jsonMatch?.at(0);
    if (!jsonString) {
      return NextResponse.json({ error: '장소 정보를 추출하지 못했습니다.' }, { status: 500 });
    }

    const result = JSON.parse(jsonString);
    return NextResponse.json({ success: true, result });
  } catch (error: any) {
    console.error('이미지 분석 오류:', error);
    return NextResponse.json(
      { error: error?.message || '사진 분석 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
