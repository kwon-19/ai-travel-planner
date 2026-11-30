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

    const imageUrl = imageBase64.startsWith('data:')
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;

    // 1. 현재 Groq 계정에서 활성화된 모델 목록을 조회해 비전 지원 모델 자동 추출
    let candidateModels = [
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
    ];

    try {
      const modelsRes = await fetch('https://groq.com', {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (modelsRes.ok) {
        const modelsData = await modelsRes.json();
        const availableVision = (modelsData?.data || [])
          .map((m: any) => m.id as string)
          .filter((id: string) => id.includes('llama-4') || id.includes('vision'));
        if (availableVision.length > 0) {
          candidateModels = availableVision;
        }
      }
    } catch {
      // 기본 후보군 유지
    }

    let parsedResult = null;
    let lastError = '';

    for (const modelId of candidateModels) {
      try {
        const res = await fetch('https://groq.com', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: modelId,
            temperature: 0.1,
            max_tokens: 400,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `이 이미지(사진 또는 SNS/블로그 캡처)에 적힌 한글·영문 텍스트, 간판, 제목, 인테리어, 풍경을 읽어서 어느 장소인지 파악하세요. 여행지 지역 참고: '${destination || '대한민국'}'.
반드시 아래 JSON 형식으로만 응답하세요:
{"place_name": "정확한 상호명 또는 장소명", "category": "식당|카페|관광지|쇼핑|숙소|기타", "description": "한 줄 설명"}`,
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

        const data = await res.json();
        if (!res.ok) {
          lastError = `${modelId}: ${data?.error?.message || res.status}`;
          continue;
        }

        const rawText: string = data?.choices?.at(0)?.message?.content || '';
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        const jsonString = jsonMatch?.at(0);
        if (!jsonString) {
          lastError = `${modelId}: JSON 없음`;
          continue;
        }

        parsedResult = JSON.parse(jsonString);
        break;
      } catch (e: any) {
        lastError = e?.message || '요청 오류';
      }
    }

    if (!parsedResult) {
      return NextResponse.json({ error: lastError || '장소 인식 실패' }, { status: 500 });
    }

    return NextResponse.json({ success: true, result: parsedResult });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || '서버 오류' }, { status: 500 });
  }
}
