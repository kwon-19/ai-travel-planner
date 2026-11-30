import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { groq } from '@ai-sdk/groq';
import { supabase } from '@/lib/supabase';

export async function POST(req: Request) {
  try {
    const { roomId } = await req.json();

    // 1. 방 정보 조회
    const { data: room } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', roomId)
      .single();

    if (!room) {
      return NextResponse.json({ error: '방을 찾을 수 없습니다.' }, { status: 404 });
    }

    // 2. 채팅 내역 전체 조회
    const { data: messages } = await supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true });

    // 3. 기존에 생성된 일정이 있는지 확인
    const { data: existingItinerary } = await supabase
      .from('itineraries')
      .select('plan_data')
      .eq('room_id', roomId)
      .single();

    const chatHistoryText = (messages || [])
      .filter((m) => m.sender_name !== 'SYSTEM')
      .map((m) => `${m.is_ai ? '[AI 플래너]' : m.sender_name}: ${m.content}`)
      .join('\n');

    // 4. 초고속 Groq AI 호출 (generateText로 순수 JSON 생성)
    const candidateModels = [
      'openai/gpt-oss-120b',
      'meta-llama/llama-4-scout-17b-16e-instruct',
    ];

    let generatedPlan = null;
    let lastErr = null;

    for (const modelId of candidateModels) {
      try {
        const { text } = await generateText({
          model: groq(modelId),
          maxRetries: 0,
                    system: `당신은 여러 명의 상충되는 여행 취향을 완벽하게 조율하는 '센스 있는 전문 여행 플래너'입니다.
반드시 아래 JSON 형식(마크다운 백틱이나 부가 설명 없이 순수 JSON 객체만)으로 응답하세요.

{
  "transport_mode": "car | public | mixed",
  "mediation_summary": "참여자들의 상충되는 의견을 어떻게 조율했는지 각자의 닉네임을 언급하며 친절하게 설명하는 한국어 브리핑 멘트",
  "total_estimated_cost": 150000,
  "days": [
    {
      "day": 1,
      "places": [
        {
          "order": 1,
          "time": "12:30",
          "place_name": "실제 존재하는 정확한 상호명 또는 랜드마크 공식 명칭",
          "search_keyword": "카카오맵에서 검색할 정확한 키워드 (예: 수원화성)",
          "category": "관광지",
          "reason": "이 장소를 추천한 이유 및 누구의 취향이 반영되었는지 설명",
          "estimated_cost": 0,
          "parking_info": "자차 이용 시 가장 가까운 실제 공영주차장 이름 및 주차 팁 (대중교통 전용일 경우 빈 문자열)",
          "transit_info": "이전 장소(또는 출발지)에서 이곳까지 대중교통(지하철/버스 번호, 정류장, 예상 소요시간) 이동 경로 (자차 전용일 경우 빈 문자열)"
        }
      ]
    }
  ]
}

[핵심 규칙]
1. 갈등 중재: 참여자들의 의견이 다를 경우 이동 거리를 최소화하는 동선을 짜고, 'mediation_summary'에 각 참여자의 닉네임을 언급하며 어떻게 절충했는지 한국어로 친절하게 설명하세요.
2. 사용자 지정 장소 절대 유지 및 실존 장소 원칙:
   - 참여자가 대화에서 특정 상호명·점포·학원·건물 이름(예: '봄씨음악교습소', 'OO식당')을 직접 언급하여 넣어달라고 요청한 경우, AI가 임의로 다른 장소(예: 대학교, 주변 명소)로 절대 바꾸거나 대체하지 말고 사용자가 말한 상호명 그대로 'place_name'과 'search_keyword'에 넣으세요.
   - 사용자가 직접 지목하지 않고 AI가 새로 추천하는 장소에 한해서만 카카오맵에서 검색되는 공식 상호명을 사용하세요.
3. 이동수단 맞춤 안내 (필수):
   - 대화에서 '차', '자차', '운전', '렌트카' 언급이 있으면 'transport_mode'를 "car"로 설정하고, 모든 장소의 'parking_info'에 근처 실제 공영주차장 이름과 주차 팁을 구체적으로 적으세요.
   - '대중교통', '버스', '지하철', '뚜벅이' 언급이 있거나 별도 언급이 없으면 'transport_mode'를 "public"으로 설정하고, 'transit_info'에 이전 장소에서 오는 구체적인 버스/지하철 경로와 소요시간을 적으세요.
   - 둘 다 섞여 있으면 "mixed"로 설정하고 두 정보 모두 채우세요.
4. 부분 수정: 기존 일정이 있고 대화 마지막 부분에서 특정 장소나 시간 변경을 요청했다면, 나머지 일정은 유지하고 요청된 부분만 수정하세요.`,
          prompt: `
[여행 정보]
- 여행지: ${room.destination}
- 기간: ${room.days === 1 ? '당일치기' : `${room.days - 1}박 ${room.days}일`}

[기존 일정]
${existingItinerary ? JSON.stringify(existingItinerary.plan_data) : '없음 (새로 생성)'}

[참여자 대화 내역]
${chatHistoryText || '아직 특별한 요구사항 없음'}
          `,
        });

        // 응답 텍스트에서 JSON 부분만 안전하게 추출하여 파싱
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error('JSON 형식을 찾을 수 없습니다.');
        generatedPlan = JSON.parse(jsonMatch[0]); // <-- [0] 추가!
        console.log(`✅ ${modelId}로 일정 생성 성공!`);
        break;
      } catch (e) {
        console.warn(`${modelId} 호출 실패:`, e);
        lastErr = e;
      }
    }

    if (!generatedPlan) {
      throw lastErr || new Error('AI 일정 생성 실패');
    }

    // 5. 생성된 일정을 itineraries 테이블에 저장
    await supabase.from('itineraries').upsert({
      room_id: roomId,
      plan_data: generatedPlan,
      updated_at: new Date().toISOString(),
    });

    // 6. 채팅방에 AI의 중재 브리핑 메시지 전송
    await supabase.from('messages').insert([
      {
        room_id: roomId,
        sender_name: 'AI_PLANNER',
        content: `✨ 일정을 완성했습니다!\n\n${generatedPlan.mediation_summary}`,
        is_ai: true,
      },
    ]);

    return NextResponse.json({ success: true, plan: generatedPlan });
  } catch (error) {
    console.error('AI 일정 생성 오류:', error);
    return NextResponse.json({ error: 'AI 일정 생성 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
