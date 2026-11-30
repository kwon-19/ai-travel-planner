import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { groq } from '@ai-sdk/groq';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { imageBase64, destination } = await req.json();

    if (!imageBase64) {
      return NextResponse.json({ error: '이미지 데이터가 없습니다.' }, { status: 400 });
    }

    const imageUrl = imageBase64.startsWith('data:')
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;

    const promptText = `이 이미지에 적힌 한글·영문 텍스트, 간판, 제목 또는 풍경을 보고 어느 장소인지 정확히 파악하세요. 참고 여행지: '${destination || '대한민국'}'.
반드시 아래 JSON 형식으로만 답하세요:
{"place_name": "정확한 상호명 (예: 스타필드 수원)", "category": "식당|카페|관광지|쇼핑|숙소|기타", "description": "한 줄 설명"}`;

    let rawContent = '';

    // 1순위: Groq Vision 시도
    const apiKey = process.env.GROQ_API_KEY;
    if (apiKey) {
      for (const modelId of [
        'meta-llama/llama-4-scout-17b-16e-instruct',
        'meta-llama/llama-4-maverick-17b-128e-instruct',
      ]) {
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
              max_tokens: 300,
              messages: [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: promptText },
                    { type: 'image_url', image_url: { url: imageUrl } },
                  ],
                },
              ],
            }),
          });

          const textBody = await res.text();
          if (res.ok && textBody) {
            const parsed = JSON.parse(textBody);
            const candidate = parsed?.choices?.at(0)?.message?.content || '';
            if (candidate.includes('{')) {
              rawContent = candidate;
              break;
            }
          }
        } catch {
          // 다음 엔진으로 폴백
        }
      }
    }

    // 2순위: Groq 응답이 비어 있을 경우 무료 OpenAI 호환 멀티모달 API 폴백
    if (!rawContent) {
      const fallbackRes = await fetch('https://pollinations.ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai',
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: promptText },
                { type: 'image_url', image_url: { url: imageUrl } },
              ],
            },
          ],
        }),
      });

      const fallbackText = await fallbackRes.text();
      if (fallbackRes.ok && fallbackText) {
        try {
          const parsedFallback = JSON.parse(fallbackText);
          rawContent = parsedFallback?.choices?.at(0)?.message?.content || fallbackText;
        } catch {
          rawContent = fallbackText;
        }
      }
    }

    // 3순위: 추출된 텍스트에서 Groq 텍스트 모델로 최종 JSON 정제
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    let jsonString = jsonMatch?.at(0);

    if (!jsonString && rawContent.trim().length > 2) {
      const { text: cleanedJson } = await generateText({
        model: groq('llama-3.3-70b-versatile'),
        prompt: `다음 설명에서 상호명과 카테고리를 뽑아 순수 JSON 객체로만 변환하세요: {"place_name": "", "category": "", "description": ""}\n\n설명: ${rawContent}`,
      });
      jsonString = cleanedJson.match(/\{[\s\S]*\}/)?.at(0);
    }

    if (!jsonString) {
      return NextResponse.json(
        { error: '사진에서 장소 정보를 읽지 못했습니다. 간판이나 글자가 잘 보이는 사진으로 다시 시도해주세요.' },
        { status: 500 }
      );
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
