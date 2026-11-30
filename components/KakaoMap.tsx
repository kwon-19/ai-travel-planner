'use client';

import { useEffect, useRef, useState } from 'react';

interface Place {
  order: number;
  time: string;
  place_name: string;
  search_keyword: string;
  category: string;
  reason: string;
  estimated_cost: number;
}

interface KakaoMapProps {
  places: Place[];
  destination: string;
}

declare global {
  interface Window {
    kakao: any;
  }
}

export default function KakaoMap({ places, destination }: KakaoMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [statusMsg, setStatusMsg] = useState<string>('지도 불러오는 중...');

  useEffect(() => {
    const apiKey = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY;
    if (!apiKey) {
      setStatusMsg('❌ Vercel 환경변수에 NEXT_PUBLIC_KAKAO_MAP_KEY가 설정되지 않았습니다.');
      return;
    }

    const renderMap = () => {
      if (!window.kakao || !window.kakao.maps || !mapContainerRef.current) {
        setStatusMsg('❌ 카카오맵 SDK 로드 실패 (카카오 디벨로퍼스 Web 도메인 확인 필요)');
        return;
      }

      window.kakao.maps.load(() => {
        setStatusMsg('');
        const kakao = window.kakao;
        const map = new kakao.maps.Map(mapContainerRef.current, {
          center: new kakao.maps.LatLng(37.5665, 126.978),
          level: 7,
        });

        if (!places || places.length === 0) return;

        const ps = new kakao.maps.services.Places();
        const bounds = new kakao.maps.LatLngBounds();

        const searchPromises = places.map(
          (place) =>
            new Promise<{ place: Place; coords: any } | null>((resolve) => {
              ps.keywordSearch(place.search_keyword, (data: any[], status: any) => {
                if (status === kakao.maps.services.Status.OK && data.length > 0) {
                  resolve({
                    place,
                    coords: new kakao.maps.LatLng(data[0].y, data[0].x),
                  });
                } else {
                  ps.keywordSearch(`${destination} ${place.place_name}`, (retryData: any[], retryStatus: any) => {
                    if (retryStatus === kakao.maps.services.Status.OK && retryData.length > 0) {
                      resolve({
                        place,
                        coords: new kakao.maps.LatLng(retryData[0].y, retryData[0].x),
                      });
                    } else {
                      resolve(null);
                    }
                  });
                }
              });
            })
        );

        Promise.all(searchPromises).then((results) => {
          const validResults = results.filter((r): r is { place: Place; coords: any } => r !== null);
          const linePath: any[] = [];

          if (validResults.length === 0) {
            setStatusMsg('⚠️ 카카오맵은 국내 여행지만 지도 동선을 지원합니다. (해외 장소 검색 불가)');
            return;
          }

          validResults.forEach(({ place, coords }) => {
            linePath.push(coords);
            bounds.extend(coords);

            const content = `
              <div style="background:#2563eb; color:white; font-weight:bold; font-size:12px; padding:4px 9px; border-radius:20px; border:2px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.3); white-space:nowrap;">
                ${place.order}. ${place.place_name}
              </div>
            `;

            new kakao.maps.CustomOverlay({
              position: coords,
              content,
              yAnchor: 1.3,
            }).setMap(map);
          });

          if (linePath.length > 1) {
            new kakao.maps.Polyline({
              path: linePath,
              strokeWeight: 4,
              strokeColor: '#2563eb',
              strokeOpacity: 0.75,
              strokeStyle: 'solid',
            }).setMap(map);
          }

          map.setBounds(bounds);
        });
      });
    };

    if (window.kakao && window.kakao.maps) {
      renderMap();
      return;
    }

    const existingScript = document.getElementById('kakao-map-script');
    if (!existingScript) {
      const script = document.createElement('script');
      script.id = 'kakao-map-script';
      script.src = `https://kakao.com{apiKey}&libraries=services&autoload=false`;
      script.async = true;
      script.onload = renderMap;
      script.onerror = () => {
        setStatusMsg('❌ 카카오맵 차단됨! 카카오 디벨로퍼스 [플랫폼 > Web 도메인]에 현재 Vercel URL을 등록해주세요.');
      };
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener('load', renderMap);
    }
  }, [places, destination]);

  return (
    <div className="w-full h-[360px] rounded-2xl overflow-hidden shadow-sm border border-slate-200 relative bg-slate-200 flex items-center justify-center">
      {statusMsg && (
        <p className="text-sm font-medium text-slate-700 bg-white/90 px-4 py-2 rounded-xl shadow-sm text-center z-10 mx-4">
          {statusMsg}
        </p>
      )}
      <div ref={mapContainerRef} className="w-full h-full absolute inset-0" />
    </div>
  );
}
