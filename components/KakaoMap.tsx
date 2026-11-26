'use client';

import { useEffect, useRef } from 'react';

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

  useEffect(() => {
    const apiKey = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY;
    if (!apiKey) {
      console.error('NEXT_PUBLIC_KAKAO_MAP_KEY가 설정되지 않았습니다.');
      return;
    }

    const renderMap = () => {
      if (!window.kakao || !window.kakao.maps || !mapContainerRef.current) return;

      window.kakao.maps.load(() => {
        const kakao = window.kakao;
        const map = new kakao.maps.Map(mapContainerRef.current, {
          center: new kakao.maps.LatLng(37.5258, 126.9284),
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

          if (validResults.length > 0) {
            map.setBounds(bounds);
          }
        });
      });
    };

    // 이미 카카오 스크립트가 로드된 경우 즉시 지도 렌더링
    if (window.kakao && window.kakao.maps) {
      renderMap();
      return;
    }

    // 스크립트가 없으면 동적으로 삽입 후 로드 완료 시 렌더링
    const existingScript = document.getElementById('kakao-map-script');
    if (!existingScript) {
      const script = document.createElement('script');
      script.id = 'kakao-map-script';
      script.src = `https://kakao.com{apiKey}&libraries=services&autoload=false`;
      script.async = true;
      script.onload = renderMap;
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener('load', renderMap);
    }
  }, [places, destination]);

  return (
    <div className="w-full h-[360px] rounded-2xl overflow-hidden shadow-sm border border-slate-200 relative bg-slate-200">
      <div ref={mapContainerRef} className="w-full h-full" />
    </div>
  );
}
