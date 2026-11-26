'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { MapPin, Calendar, User, Sparkles } from 'lucide-react';

export default function Home() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [days, setDays] = useState(1);
  const [nickname, setNickname] = useState('');
  const [loading, setLoading] = useState(false);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !destination || !nickname) return;

    setLoading(true);
    try {
      // 1. Supabase rooms 테이블에 새 방 생성
      const { data, error } = await supabase
        .from('rooms')
        .insert([{ title, destination, days }])
        .select()
        .single();

      if (error) throw error;

      // 2. 방장 입장 시스템 메시지 추가
      await supabase.from('messages').insert([
        {
          room_id: data.id,
          sender_name: 'SYSTEM',
          content: `${nickname}님이 '${title}' 여행 방을 만들었습니다. 초대 링크를 공유해 일행을 불러보세요!`,
          is_ai: true,
        },
      ]);

      // 3. 내 닉네임을 브라우저 로컬스토리지에 저장 후 방으로 이동
      localStorage.setItem(`nickname_${data.id}`, nickname);
      router.push(`/room/${data.id}`);
    } catch (err) {
      console.error(err);
      alert('방 생성 중 오류가 발생했습니다. Supabase 설정을 확인해주세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-lg p-8 border border-slate-100">
        <div className="flex items-center gap-2 text-blue-600 font-bold text-sm mb-2">
          <Sparkles className="w-4 h-4" />
          <span>MULTIPLAYER AI TRAVEL PLANNER</span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 mb-2">
          함께 짜는 AI 여행 플래너
        </h1>
        <p className="text-slate-500 text-sm mb-6">
          일행과 실시간으로 대화하며 각자의 취향을 조율한 최적의 여행 동선을 만들어보세요.
        </p>

        <form onSubmit={handleCreateRoom} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">내 닉네임</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                required
                placeholder="예: 민수"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">여행 방 이름</label>
            <input
              type="text"
              required
              placeholder="예: 우정 제주도 먹방 여행"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">여행지</label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  placeholder="예: 제주도, 강릉"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">일정</label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <select
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  className="w-full pl-9 pr-2 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 bg-white"
                >
                  {[1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>
                      {d === 1 ? '당일치기' : `${d - 1}박 ${d}일`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-lg transition mt-2 disabled:opacity-50 cursor-pointer"
          >
            {loading ? '방 만드는 중...' : '여행 방 만들고 초대하기'}
          </button>
        </form>
      </div>
    </main>
  );
}