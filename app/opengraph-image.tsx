import { ImageResponse } from 'next/og';

export const runtime = 'edge';
export const alt = '같이 짜는 AI 여행 플래너';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '70px 80px',
          background: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 55%, #2563eb 100%)',
          color: 'white',
          fontFamily: 'sans-serif',
        }}
      >
        {/* 상단 배지 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.14)',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            padding: '12px 24px',
            borderRadius: '999px',
            fontSize: '24px',
            fontWeight: 700,
            alignSelf: 'flex-start',
          }}
        >
          <span>✈️ AI MULTIPLAYER TRAVEL PLANNER</span>
        </div>

        {/* 중앙 메인 타이틀 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            style={{
              fontSize: '72px',
              fontWeight: 900,
              lineHeight: 1.15,
              letterSpacing: '-0.02em',
            }}
          >
            일행과 같이 짜는
            <br />
            실시간 AI 여행 플래너
          </div>
          <div
            style={{
              fontSize: '30px',
              color: '#cbd5e1',
              lineHeight: 1.4,
            }}
          >
            상충되는 취향 조율부터 카카오맵 동선·맛집·주차장 추천까지 한 번에!
          </div>
        </div>

        {/* 하단 기능 태그 */}
        <div style={{ display: 'flex', gap: '16px' }}>
          {['💬 실시간 다자간 채팅', '🤖 AI 갈등 중재 코스', '🗺️ 카카오맵 동선 시각화', '📷 사진 장소 인식'].map(
            (tag) => (
              <div
                key={tag}
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.12)',
                  padding: '14px 24px',
                  borderRadius: '16px',
                  fontSize: '22px',
                  fontWeight: 600,
                  color: '#f8fafc',
                }}
              >
                {tag}
              </div>
            )
          )}
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
