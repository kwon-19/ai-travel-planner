import { NextResponse } from 'next/server';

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

    // Data URL 형식 보장 (data:image/jpeg;base64,...)
    const imageUrl = imageBase64.startsWith('data:')
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;

    // 현재 Groq에서 활성화된 비전 모델 후보 순차 시도
    const visionModels = [
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
      'llama-3.2-90b-vision-preview',
      'llama-3.2-11b-vision-preview',
    ];

    let parsedResult = null;
    let lastError = '';

    for (const modelId of visionModels) {
      try {
        const res = await fetch('https://groq.com', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: modelId,
            temperature: 0.2,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `당신은 한국의 여행지, 맛집, 카페, 쇼핑몰, 랜드마크를 정확히 찾아내는 여행 전문가입니다.
이 이미지(사진 또는 블로그/SNS 캡처 이미지 포함)에 적힌 한글·영문 텍스트, 간판, 제목, 인테리어, 풍경 단서를 모두 읽어 어느 장소인지 정확히 파악하세요.
현재 일행이 계획 중인 여행지 지역은 '${destination || '대한민국'}'입니다.

반드시 아래 JSON 형식(마크다운 백틱이나 부가 설명 없이 순수 JSON 객체만)으로 답하세요:
{
  "place_name": "파악된 정확한 상호명 또는 랜드마크 공식 명칭 (예: 스타필드 수원, 화성행궁)",
  "category": "식당 | 카페 | 관광지 | 쇼핑 | 숙소 | 기타",
  "confidence": "높음 | 보통 | 낮음",
  "description": "이미지 속 텍스트나 풍경에서 확인한 장소 특징 한 줄 설명"
}`,
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: imageUrl,
                    },
                  },
                ],
              },
            ],
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          lastError = data?.error?.message || `HTTP ${res.status}`;
          continue;
        }

        const rawText: string = data?.choices?.at(0)?.message?.content || '';
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        const jsonString = jsonMatch?.at(0);
        if (!jsonString) {
          lastError = 'JSON 파싱 실패';
          continue;
        }

        parsedResult = JSON.parse(jsonString);
        break;
      } catch (e: any) {
        lastError = e?.message || '요청 실패';
      }
    }

    if (!parsedResult) {
      console.error('모든 비전 모델 실패:', lastError);
      return NextResponse.json(
        { error: `장소 인식 실패: ${lastError}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, result: parsedResult });
  } catch (error: any) {
    console.error('이미지 분석 오류:', error);
    return NextResponse.json(
      { error: error?.message || '사진 속 장소를 인식하는 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
