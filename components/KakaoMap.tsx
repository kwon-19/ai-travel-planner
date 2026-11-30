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
  lat?: number;
  lng?: number;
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
    let isMounted = true;

    const initMap = async () => {
      try {
        const res = await fetch('/api/map-config');
        const { kakaoKey } = await res.json();

        if (!kakaoKey) {
          if (isMounted) setStatusMsg('❌ Vercel 환경변수에 KAKAO_MAP_KEY가 설정되지 않았습니다.');
          return;
        }

        const renderMap = () => {
          if (!window.kakao || !window.kakao.maps || !mapContainerRef.current) {
            if (isMounted) setStatusMsg('❌ 카카오맵 SDK 로드 실패');
            return;
          }

          window.kakao.maps.load(async () => {
            if (isMounted) setStatusMsg('');
            const kakao = window.kakao;
            const map = new kakao.maps.Map(mapContainerRef.current, {
              center: new kakao.maps.LatLng(37.5665, 126.978),
              level: 7,
            });

            if (!places || places.length === 0) return;

            const ps = new kakao.maps.services.Places();
            const bounds = new kakao.maps.LatLngBounds();
            const coreDest = destination.replace(/(시|군|구|도|특별시|광역시)$/g, '').trim();

            const searchPlaceWithFallback = (queries: string[]): Promise<any | null> => {
              return new Promise((resolve) => {
                const tryNext = (index: number) => {
                  if (index >= queries.length) {
                    resolve(null);
                    return;
                  }
                  const q = queries[index]?.trim();
                  if (!q) {
                    tryNext(index + 1);
                    return;
                  }
                  ps.keywordSearch(q, (data: any[], status: any) => {
                    if (status === kakao.maps.services.Status.OK && data && data.length > 0) {
                      const localMatch = coreDest
                        ? data.find(
                            (d) =>
                              d.address_name?.includes(coreDest) ||
                              d.road_address_name?.includes(coreDest)
                          )
                        : data.at(0);
                      const target = localMatch || data.at(0);
                      if (target) {
                        resolve(new kakao.maps.LatLng(target.y, target.x));
                        return;
                      }
                    }
                    tryNext(index + 1);
                  });
                };
                tryNext(0);
              });
            };

            const searchPromises = places.map(async (place) => {
              if (typeof place.lat === 'number' && typeof place.lng === 'number') {
                return {
                  place,
                  coords: new kakao.maps.LatLng(place.lat, place.lng),
                };
              }

              const compactName = place.place_name.replace(/\s+/g, '');
              const coreName = place.place_name.replace(/(둘레길|산책로|코스|거리|일대|주변)/g, '').trim();

              const coords = await searchPlaceWithFallback([
                place.place_name,
                `${destination} ${place.place_name}`,
                place.search_keyword,
                `${destination} ${compactName}`,
                `${destination} ${coreName}`,
                coreName,
              ]);

              return coords ? { place, coords } : null;
            });

            Promise.all(searchPromises).then((results) => {
              const validResults = results.filter((r): r is { place: Place; coords: any } => r !== null);
              const linePath: any[] = [];

              if (validResults.length === 0) {
                if (isMounted) setStatusMsg('⚠️ 카카오맵은 국내 여행지만 지도 동선을 지원합니다.');
                return;
              }

              validResults.forEach(({ place, coords }) => {
                linePath.push(coords);
                bounds.extend(coords);

                const content = `
                  <div style="display:flex; flex-direction:column; align-items:center;">
                    <div style="background:#2563eb; color:white; font-weight:bold; font-size:11px; padding:3px 8px; border-radius:20px; border:2px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.3); white-space:nowrap;">
                      ${place.order}. ${place.place_name}
                    </div>
                    <div style="width:8px; height:8px; background:#ef4444; border:2px solid white; border-radius:50%; margin-top:2px; box-shadow:0 1px 3px rgba(0,0,0,0.4);"></div>
                  </div>
                `;

                new kakao.maps.CustomOverlay({
                  position: coords,
                  content,
                  yAnchor: 1.0,
                  zIndex: 200 - place.order,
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

              map.setBounds(bounds, 80, 60, 80, 60);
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
          const host = ['dapi', 'kakao', 'com'].join('.');
          const mapUrl = new URL(`https://${host}`);
          mapUrl.pathname = ['v2', 'maps', 'sdk.js'].join('/');
          mapUrl.searchParams.set('appkey', kakaoKey);
          mapUrl.searchParams.set('libraries', 'services');
          mapUrl.searchParams.set('autoload', 'false');
          script.src = mapUrl.toString();
          script.async = true;
          script.onload = renderMap;
          script.onerror = () => {
            if (isMounted) {
              setStatusMsg('❌ 카카오맵 차단됨! 카카오 디벨로퍼스 [플랫폼 > Web 도메인]에 현재 Vercel URL을 등록해주세요.');
            }
          };
          document.head.appendChild(script);
        } else {
          existingScript.addEventListener('load', renderMap);
        }
      } catch (err) {
        console.error(err);
      }
    };

    void initMap();
    return () => {
      isMounted = false;
    };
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
