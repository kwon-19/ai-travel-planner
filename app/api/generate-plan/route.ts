import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { groq } from '@ai-sdk/groq';
import { supabase } from '@/lib/supabase';

export const maxDuration = 60;

interface KakaoPlaceDoc {
  place_name: string;
  address_name: string;
  road_address_name: string;
  x: string;
  y: string;
}

async function searchKakaoLocal(
  query: string,
  restApiKey: string,
  nearCoords?: { x: string; y: string }
): Promise<KakaoPlaceDoc[]> {
  try {
    const host = ['dapi', 'kakao', 'com'].join('.');
    const url = new URL(`https://${host}`);
    url.pathname = ['v2', 'local', 'search', 'keyword.json'].join('/');
    url.searchParams.set('query', query);
    url.searchParams.set('size', '5');
    if (nearCoords) {
      url.searchParams.set('x', nearCoords.x);
      url.searchParams.set('y', nearCoords.y);
      url.searchParams.set('radius', '3000');
      url.searchParams.set('sort', 'distance');
    }

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `KakaoAK ${restApiKey}`,
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.documents || [];
  } catch {
    return [];
  }
}

async function verifyAndFixPlaces(plan: any, destination: string, restApiKey?: string) {
  if (!restApiKey || !plan?.days) return plan;

  const coreDest = destination.replace(/(시|군|구|도|특별시|광역시)$/g, '').trim();
  const usedNames = new Set<string>();

  for (const dayObj of plan.days) {
    if (!Array.isArray(dayObj.places)) continue;
    let prevCoords: { x: string; y: string } | undefined = undefined;

    for (const place of dayObj.places) {
      const brandPrefix = place.place_name.split(' ').at(0) || '';
      const isChain = [
        '스타벅스',
        '투썸플레이스',
        '메가커피',
        '컴포즈커피',
        '이디야',
        '빽다방',
        '폴바셋',
        '할리스',
        '맥도날드',
        '버거킹',
        '올리브영',
      ].some((b) => brandPrefix.includes(b));

      let validMatch: KakaoPlaceDoc | undefined;

      if (isChain && prevCoords) {
        const nearChains = await searchKakaoLocal(brandPrefix, restApiKey, prevCoords);
        validMatch = nearChains.find(
          (doc) =>
            (doc.address_name.includes(coreDest) || doc.road_address_name.includes(coreDest)) &&
            !usedNames.has(doc.place_name)
        );
      }

      if (!validMatch) {
        const candidates = await searchKakaoLocal(`${coreDest} ${place.place_name}`, restApiKey);
        validMatch = candidates.find(
          (doc) =>
            (doc.address_name.includes(coreDest) || doc.road_address_name.includes(coreDest)) &&
            !usedNames.has(doc.place_name)
        );
      }

      if (!validMatch) {
        const exactCandidates = await searchKakaoLocal(place.place_name, restApiKey);
        validMatch = exactCandidates.find(
          (doc) =>
            (doc.address_name.includes(coreDest) || doc.road_address_name.includes(coreDest)) &&
            !usedNames.has(doc.place_name)
        );
      }

      if (validMatch) {
        place.place_name = validMatch.place_name;
        place.search_keyword = `${coreDest} ${validMatch.place_name}`;
        place.lat = parseFloat(validMatch.y);
        place.lng = parseFloat(validMatch.x);
        usedNames.add(validMatch.place_name);
        prevCoords = { x: validMatch.x, y: validMatch.y };
      } else {
        const isUserCustom =
          place.reason?.includes('요청') ||
          place.place_name.includes('교습소') ||
          place.place_name.includes('학원');
        if (!isUserCustom) {
          const fallbackQuery = place.place_name.includes('시장')
            ? `${coreDest} 전통시장`
            : `${coreDest} ${place.category || '맛집'}`;

          const fallbackList = await searchKakaoLocal(fallbackQuery, restApiKey, prevCoords);
          const replacement = fallbackList.find(
            (doc) =>
              (doc.address_name.includes(coreDest) || doc.road_address_name.includes(coreDest)) &&
              !usedNames.has(doc.place_name)
          );

          if (replacement) {
            place.place_name = replacement.place_name;
            place.search_keyword = `${coreDest} ${replacement.place_name}`;
            place.lat = parseFloat(replacement.y);
            place.lng = parseFloat(replacement.x);
            usedNames.add(replacement.place_name);
            prevCoords = { x: replacement.x, y: replacement.y };
          }
        }
      }
    }
  }

  return plan;
}

export async function POST(req: Request) {
  try {
    const { roomId } = await req.json();

    const { data: room } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', roomId)
      .single();

    if (!room) {
      return NextResponse.json({ error: '방을 찾을 수 없습니다.' }, { status: 404 });
    }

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

    const nowKst = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const daysOfWeek = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    const todayStr = `${nowKst.getFullYear()}년 ${nowKst.getMonth() + 1}월 ${nowKst.getDate()}일 (${daysOfWeek[nowKst.getDay()]})`;

    const candidateModels = [
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      'meta-llama/llama-4-scout-17b-16e-instruct',
    ];

    let generatedPlan = null;
    let lastErr: any = null;

    for (const modelId of candidateModels) {
      try {
        const { text } = await generateText({
          model: groq(modelId),
          maxRetries: 0,
          system: `당신은 여러 명의 상충되는 여행 취향을 조율하고 현실적인 영업일, 식사 리듬, 대표 메뉴와 1인 기준 가격까지 설계하는 '베테랑 전문 여행 플래너'입니다.
오늘 날짜는 **${todayStr}**입니다.

반드시 아래 JSON 형식(마크다운 백틱이나 부가 설명 없이 순수 JSON 객체만)으로 응답하세요.

{
  "transport_mode": "car | public | mixed",
  "mediation_summary": "참여자들의 상충되는 의견을 어떻게 조율했는지 각자의 닉네임을 언급하며 친절하게 설명하는 한국어 브리핑 멘트",
  "total_estimated_cost": 45000,
  "days": [
    {
      "day": 1,
      "places": [
        {
          "order": 1,
          "time": "12:00",
          "place_name": "실제 존재하는 정확한 상호명 또는 랜드마크 공식 명칭",
          "search_keyword": "카카오맵에서 검색할 정확한 키워드 (예: 수원화성)",
          "category": "식당",
          "reason": "이 장소를 추천한 이유 및 누구의 취향이 반영되었는지 설명",
          "estimated_cost": 15000,
          "recommended_menu": "식당·음식점·시장·카페일 경우 대표 메뉴 2~3가지와 개별 가격 (예: 들깨삼계탕 15,000원, 한방삼계탕 16,000원 / 음식 관련 장소가 아니면 빈 문자열)",
          "parking_info": "자차 이용 시 가장 가까운 실제 공영주차장 이름 및 주차 팁 (대중교통 전용일 경우 빈 문자열)",
          "transit_info": "이전 장소(또는 출발지)에서 이곳까지 대중교통(지하철/버스 번호, 정류장, 예상 소요시간) 이동 경로 (자차 전용일 경우 빈 문자열)"
        }
      ]
    }
  ]
}

[핵심 규칙]
1. 휴무일 제외: 여행 시작 기준일(${todayStr})의 요일을 고려해 정기 휴무일 매장은 추천하지 마세요.
2. 식사 시간대 엄수 및 카페·식당 연속 배치 금지:
   - 카페->카페, 식당->식당 연속 배치를 절대 금지합니다.
   - 점심은 11:30~13:30, 저녁은 17:30~19:30에 식당을 배치하고, 카페는 휴식 시간대(10:00~11:00, 14:30~16:30, 20:00 이후)에 하루 최대 1~2곳만 분산 배치하세요.
3. 식당·음식점·시장·카페 대표 메뉴와 1인 1메뉴 기준 예상 비용(estimated_cost):
   - 음식 관련 장소는 'recommended_menu'에 실제 대표 메뉴 2~3가지와 각 메뉴 가격을 적으세요.
   - **중요**: 'estimated_cost'에는 추천 메뉴 3가지 가격을 모두 합산하지 말고, **1명이 대표 메뉴 1개만 주문해서 먹을 때의 1인 기준 금액**(예: 들깨삼계탕 15,000원, 한방삼계탕 16,000원이면 estimated_cost는 15000 / 아메리카노 4,500원, 라떼 5,000원이면 estimated_cost는 5000)만 넣으세요!
4. 사용자 지정 장소 유지 및 삭제 요청 반영:
   - 참여자가 새로 추가 요청한 상호명은 유지하되, 참여자가 "OO은 빼줘", "제외해줘"라고 요청한 장소는 일정에서 즉시 삭제하세요.
5. 이동수단 안내: 자차 언급 시 'parking_info'에 근처 공영주차장을, 대중교통 언급/기본 시 'transit_info'에 이동 경로를 적으세요.`,
          prompt: `
[여행 정보]
- 기준 날짜 및 요일: ${todayStr}
- 여행지: ${room.destination}
- 기간: ${room.days === 1 ? '당일치기' : `${room.days - 1}박 ${room.days}일`}

[기존 일정 요약]
${existingItinerary ? JSON.stringify(existingItinerary.plan_data) : '없음 (새로 생성)'}

[참여자 대화 내역]
${chatHistoryText || '아직 특별한 요구사항 없음'}
          `,
        });

        const jsonMatch = text.match(/\{[\s\S]*\}/);
        const jsonString = jsonMatch?.at(0);
        if (!jsonString) throw new Error('JSON 형식을 찾을 수 없습니다.');
        generatedPlan = JSON.parse(jsonString);
        break;
      } catch (e) {
        console.warn(`${modelId} 호출 실패:`, e);
        lastErr = e;
      }
    }

    if (!generatedPlan) {
      throw lastErr || new Error('AI 일정 생성 실패');
    }

    generatedPlan = await verifyAndFixPlaces(
      generatedPlan,
      room.destination,
      process.env.KAKAO_REST_API_KEY
    );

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
    return NextResponse.json(
      { error: error?.message || 'AI 일정 생성 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
