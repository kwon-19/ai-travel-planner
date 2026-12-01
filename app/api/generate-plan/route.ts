import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { groq } from '@ai-sdk/groq';
import { supabase } from '@/lib/supabase';

export const maxDuration = 60;

interface KakaoPlaceDoc {
  place_name: string;
  address_name: string;
  road_address_name: string;
  category_group_code: string;
  x: string;
  y: string;
}

async function searchKakaoLocal(
  query: string,
  restApiKey: string,
  center?: { x: string; y: string },
  radius = 3500
): Promise<KakaoPlaceDoc[]> {
  try {
    const host = ['dapi', 'kakao', 'com'].join('.');
    const url = new URL(`https://${host}`);
    url.pathname = ['v2', 'local', 'search', 'keyword.json'].join('/');
    url.searchParams.set('query', query);
    url.searchParams.set('size', '10');
    if (center) {
      url.searchParams.set('x', center.x);
      url.searchParams.set('y', center.y);
      url.searchParams.set('radius', String(radius));
      url.searchParams.set('sort', 'accuracy');
    }
    const res = await fetch(url.toString(), {
      headers: { Authorization: `KakaoAK ${restApiKey}` },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.documents || [];
  } catch {
    return [];
  }
}

export async function POST(req: Request) {
  try {
    const { roomId } = await req.json();
    const restApiKey = process.env.KAKAO_REST_API_KEY || '';

    const { data: room } = await supabase.from('rooms').select('*').eq('id', roomId).single();
    if (!room) return NextResponse.json({ error: '방을 찾을 수 없습니다.' }, { status: 404 });

    const { data: messages } = await supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true });

    const { data: existingItinerary } = await supabase
      .from('itineraries')
      .select('plan_data')
      .eq('room_id', roomId)
      .maybeSingle();

    const chatHistoryText = (messages || [])
      .filter((m) => m.sender_name !== 'SYSTEM' && m.sender_name !== 'AI_PLANNER')
      .slice(-25)
      .map((m) => `${m.sender_name}: ${m.content}`)
      .join('\n');

    // 1. 여행지('행궁동' 등)의 실제 중심 좌표 조회 (반경 3.5km 이내로 모든 검색 잠금!)
    const destDocs = restApiKey ? await searchKakaoLocal(room.destination, restApiKey) : [];
    const destCenter = destDocs.at(0) ? { x: destDocs[0].x, y: destDocs[0].y } : undefined;
    const regionPrefix = destDocs.at(0)?.address_name?.split(' ').slice(0, 2).join(' ') || room.destination;

    // 2. 카카오 DB에서 해당 지역 반경 3.5km 내 실제 존재하는 식당·카페·명소 목록 사전 수집
    const [realRestaurants, realCafes, realSpots] = restApiKey
      ? await Promise.all([
          searchKakaoLocal(`${room.destination} 맛집`, restApiKey, destCenter, 3500),
          searchKakaoLocal(`${room.destination} 카페`, restApiKey, destCenter, 3500),
          searchKakaoLocal(`${room.destination} 가볼만한곳`, restApiKey, destCenter, 3500),
        ])
      : [[], [], []];

    const formatCandidates = (docs: KakaoPlaceDoc[]) =>
      docs.map((d) => `- ${d.place_name} (주소: ${d.road_address_name || d.address_name})`).join('\n');

    const nowKst = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const daysOfWeek = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    const todayStr = `${nowKst.getFullYear()}년 ${nowKst.getMonth() + 1}월 ${nowKst.getDate()}일 (${daysOfWeek[nowKst.getDay()]})`;

    const candidateModels = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'];
    let generatedPlan = null;
    let lastErr: any = null;

    for (const modelId of candidateModels) {
      try {
        const { text } = await generateText({
          model: groq(modelId),
          maxRetries: 0,
          system: `당신은 실제 검증된 장소 데이터만으로 완벽한 여행 동선을 설계하는 '전문 여행 플래너'입니다.
오늘 날짜는 **${todayStr}**, 여행지는 **${room.destination} (${regionPrefix})**입니다.

반드시 아래 순수 JSON 객체 형식으로만 응답하세요:
{
  "transport_mode": "car | public | mixed",
  "mediation_summary": "참여자들의 취향을 조율한 한국어 브리핑 멘트",
  "total_estimated_cost": 30000,
  "days": [
    {
      "day": 1,
      "places": [
        {
          "order": 1,
          "time": "10:30",
          "place_name": "실제 존재하는 정확한 상호명",
          "search_keyword": "${regionPrefix} 상호명",
          "category": "카페",
          "reason": "추천 이유",
          "estimated_cost": 5000,
          "recommended_menu": "식당·카페·시장일 경우 대표 메뉴 2~3가지와 개별 가격 (예: 아메리카노 5,000원, 라떼 5,500원 / 그 외 빈 문자열)",
          "parking_info": "자차 이용 시 근처 실제 공영주차장 (대중교통 전용 시 빈 문자열)",
          "transit_info": "이전 장소에서 오는 대중교통/도보 이동 경로 (자차 전용 시 빈 문자열)"
        }
      ]
    }
  ]
}

[절대 준수 규칙]
1. **실존 검증 목록 우선 사용**: 아래 제공된 [카카오맵 실존 검증 장소 목록]에 있는 가게와 명소 중에서 선택하세요. 목록에 없는 가짜 상호명을 절대 지어내지 마세요! (단, 참여자가 채팅에서 직접 지목한 고유 장소는 예외로 포함)
2. **지역 이탈 절대 금지**: 모든 장소는 반드시 **${regionPrefix} (${room.destination})** 반경 3km 이내에 위치해야 합니다. 서울 등 타 지역 장소를 절대 넣지 마세요.
3. **식사 시간 & 카페·식당 연속 금지**: 점심(11:30~13:30), 저녁(17:30~19:30)에 식당 배치. 카페는 10:00~11:00 또는 14:30~16:30에 배치하며 카페->카페, 식당->식당 연속 배치 금지.
4. **1인 1메뉴 기준 비용**: 'estimated_cost'는 메뉴 3개 합산이 아닌 **1인이 대표 메뉴 1개만 먹을 때의 가격**만 숫자로 적으세요.`,
          prompt: `
[여행지 정보]
- 날짜/요일: ${todayStr}
- 여행지: ${room.destination} (실제 행정구역: ${regionPrefix})
- 기간: ${room.days === 1 ? '당일치기' : `${room.days - 1}박 ${room.days}일`}

[카카오맵 실존 검증 장소 목록 - 반드시 이 목록 안에서 고르세요!]
▶ 실존 식당:
${formatCandidates(realRestaurants) || '없음'}

▶ 실존 카페:
${formatCandidates(realCafes) || '없음'}

▶ 실존 관광지/명소:
${formatCandidates(realSpots) || '없음'}

[기존 일정]
${existingItinerary ? JSON.stringify(existingItinerary.plan_data) : '없음'}

[참여자 대화 내역]
${chatHistoryText || '없음'}
          `,
        });

        const jsonString = text.match(/\{[\s\S]*\}/)?.at(0);
        if (!jsonString) throw new Error('JSON 파싱 실패');
        generatedPlan = JSON.parse(jsonString);
        break;
      } catch (e) {
        lastErr = e;
      }
    }

    if (!generatedPlan) throw lastErr || new Error('AI 일정 생성 실패');

    // 3. 모든 장소의 실제 좌표를 destCenter(행궁동 중심) 반경 4km 이내로 최종 확정 매핑
    if (restApiKey && generatedPlan?.days) {
      const allRealDocs = [...realRestaurants, ...realCafes, ...realSpots];
      for (const dayObj of generatedPlan.days) {
        for (const place of dayObj.places || []) {
          const preMatched = allRealDocs.find((d) => d.place_name === place.place_name);
          if (preMatched) {
            place.lat = parseFloat(preMatched.y);
            place.lng = parseFloat(preMatched.x);
            place.search_keyword = `${regionPrefix} ${preMatched.place_name}`;
          } else {
            const searched = await searchKakaoLocal(place.place_name, restApiKey, destCenter, 5000);
            const best = searched.at(0);
            if (best) {
              place.place_name = best.place_name;
              place.lat = parseFloat(best.y);
              place.lng = parseFloat(best.x);
              place.search_keyword = `${regionPrefix} ${best.place_name}`;
            }
          }
        }
      }
    }

    await supabase.from('itineraries').upsert({
      room_id: roomId,
      plan_data: generatedPlan,
      updated_at: new Date().toISOString(),
    });

    await supabase.from('messages').insert([
      {
        room_id: roomId,
        sender_name: 'AI_PLANNER',
        content: `✨ 일정을 완성했습니다!\n\n${generatedPlan.mediation_summary}`,
        is_ai: true,
      },
    ]);

    return NextResponse.json({ success: true, plan: generatedPlan });
  } catch (error: any) {
    console.error('AI 일정 생성 오류:', error);
    return NextResponse.json({ error: error?.message || 'AI 일정 생성 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
