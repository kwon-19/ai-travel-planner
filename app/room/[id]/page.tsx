'use client';

import { use, useEffect, useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import KakaoMap from '@/components/KakaoMap';
import { Send, Share2, Sparkles, Check, Map, Clock, Wallet, Loader2 } from 'lucide-react';

interface Message {
  id: string;
  sender_name: string;
  content: string;
  is_ai: boolean;
  created_at: string;
}

interface Room {
  id: string;
  title: string;
  destination: string;
  days: number;
}

interface Place {
  order: number;
  time: string;
  place_name: string;
  search_keyword: string;
  category: string;
  reason: string;
  estimated_cost: number;
}

interface PlanData {
  mediation_summary: string;
  total_estimated_cost: number;
  days: {
    day: number;
    places: Place[];
  }[];
}

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: roomId } = use(params);

  const [room, setRoom] = useState<Room | null>(null);
  const [nickname, setNickname] = useState<string>('');
  const [tempNickname, setTempNickname] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const [plan, setPlan] = useState<PlanData | null>(null);
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [mobileTab, setMobileTab] = useState<'chat' | 'plan'>('chat');

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (!roomId) return;

    const savedName = localStorage.getItem(`nickname_${roomId}`);
    if (savedName) setNickname(savedName);

    const fetchInitialData = async () => {
      const { data: roomData } = await supabase
        .from('rooms')
        .select('*')
        .eq('id', roomId)
        .single();
      if (roomData) setRoom(roomData);

      const { data: msgData } = await supabase
        .from('messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: true });
      if (msgData) setMessages(msgData);

      const { data: planData } = await supabase
        .from('itineraries')
        .select('plan_data')
        .eq('room_id', roomId)
        .single();
      if (planData?.plan_data) setPlan(planData.plan_data);
    };

    fetchInitialData();

    const channel = supabase
      .channel(`room_${roomId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const addedMsg = payload.new as Message;
          setMessages((prev) => {
            if (prev.some((m) => m.id === addedMsg.id)) return prev;
            return [...prev, addedMsg];
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'itineraries',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const updated = payload.new as { plan_data: PlanData };
          if (updated?.plan_data) {
            setPlan(updated.plan_data);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId]);

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tempNickname.trim()) return;
    localStorage.setItem(`nickname_${roomId}`, tempNickname.trim());
    setNickname(tempNickname.trim());

    await supabase.from('messages').insert([
      {
        room_id: roomId,
        sender_name: 'SYSTEM',
        content: `${tempNickname.trim()}님이 대화에 참여했습니다.`,
        is_ai: true,
      },
    ]);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !nickname) return;

    const text = newMessage.trim();
    setNewMessage('');

    await supabase.from('messages').insert([
      {
        room_id: roomId,
        sender_name: nickname,
        content: text,
        is_ai: false,
      },
    ]);
  };

  const handleGeneratePlan = async () => {
    if (isGenerating) return;
    setIsGenerating(true);

    try {
      const res = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId }),
      });

      if (!res.ok) throw new Error('API 호출 실패');
      setMobileTab('plan');
    } catch (err) {
      console.error(err);
      alert('AI 일정 생성 중 오류가 발생했습니다.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyLink = async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = url;
        textArea.style.position = 'fixed';
        textArea.style.left = '-9999px';
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('복사 실패:', err);
      alert(`링크를 직접 복사해주세요: ${url}`);
    }
  };
  if (!nickname) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <form onSubmit={handleJoinRoom} className="bg-white p-8 rounded-2xl shadow-md max-w-sm w-full">
          <h2 className="text-xl font-bold text-slate-900 mb-2">
            {room ? `'${room.title}' 초대장` : '여행 방 입장하기'}
          </h2>
          <p className="text-sm text-slate-500 mb-4">대화방에서 사용할 닉네임을 입력해주세요.</p>
          <input
            type="text"
            required
            placeholder="예: 지연"
            value={tempNickname}
            onChange={(e) => setTempNickname(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg mb-4 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            className="w-full bg-blue-600 text-white font-semibold py-2.5 rounded-lg hover:bg-blue-700 cursor-pointer"
          >
            입장하기
          </button>
        </form>
      </div>
    );
  }

  const currentDayPlaces = plan?.days.find((d) => d.day === selectedDay)?.places || [];

  return (
    <div className="h-screen flex flex-col bg-slate-100">
      <header className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex items-center justify-between shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-bold text-base md:text-lg text-slate-900">{room?.title || '로딩 중...'}</h1>
            <span className="text-xs bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
              {room?.destination} · {room?.days === 1 ? '당일치기' : `${(room?.days || 1) - 1}박 ${room?.days}일`}
            </span>
          </div>
          <p className="text-xs text-slate-500">내 닉네임: {nickname}</p>
        </div>

        <button
          onClick={handleCopyLink}
          className="flex items-center gap-1.5 text-xs md:text-sm bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-green-600" /> : <Share2 className="w-4 h-4" />}
          <span>{copied ? '링크 복사됨!' : '일행 초대하기'}</span>
        </button>
      </header>

      <div className="flex md:hidden bg-white border-b border-slate-200 shrink-0">
        <button
          onClick={() => setMobileTab('chat')}
          className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition cursor-pointer ${
            mobileTab === 'chat'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500'
          }`}
        >
          💬 실시간 채팅
        </button>
        <button
          onClick={() => setMobileTab('plan')}
          className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition cursor-pointer ${
            mobileTab === 'plan'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500'
          }`}
        >
          🗺️ 일정 & 지도 {plan ? `(${plan.days.length}일)` : ''}
        </button>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <section
          className={`${
            mobileTab === 'chat' ? 'flex' : 'hidden'
          } md:flex w-full md:w-[420px] bg-white border-r border-slate-200 flex-col shrink-0`}
        >
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((msg) => {
              const isMe = msg.sender_name === nickname && !msg.is_ai;
              const isSystem = msg.sender_name === 'SYSTEM';

              if (isSystem) {
                return (
                  <div key={msg.id} className="text-center my-2">
                    <span className="text-xs bg-slate-100 text-slate-500 px-3 py-1 rounded-full">
                      {msg.content}
                    </span>
                  </div>
                );
              }

              return (
                <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                  <span className="text-xs text-slate-500 mb-1 px-1">
                    {msg.is_ai ? '🤖 AI 플래너' : msg.sender_name}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                      msg.is_ai
                        ? 'bg-indigo-50 text-indigo-950 border border-indigo-100'
                        : isMe
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          <div className="px-4 pt-2 bg-white border-t border-slate-100">
            <button
              onClick={handleGeneratePlan}
              disabled={isGenerating}
              className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white font-semibold py-2.5 rounded-xl shadow-sm transition cursor-pointer text-sm disabled:opacity-60"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>일행 취향 분석 및 동선 짜는 중...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{plan ? '대화 내용 반영해 일정 업데이트' : '대화 내용으로 AI 일정 생성하기'}</span>
                </>
              )}
            </button>
          </div>

          <form onSubmit={handleSendMessage} className="p-4 bg-white flex gap-2">
            <input
              type="text"
              placeholder="예: 난 맛집 위주, 걷는 건 최소화해줘!"
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              className="flex-1 px-3.5 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              className="bg-blue-600 hover:bg-blue-700 text-white p-2.5 rounded-xl transition cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
        <section
          className={`${
            mobileTab === 'plan' ? 'flex' : 'hidden'
          } md:flex flex-1 flex-col bg-slate-50 overflow-y-auto`}
        >
          {!plan ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
              <Map className="w-16 h-16 mb-3 text-slate-300" />
              <p className="font-medium text-slate-600">아직 생성된 여행 일정이 없습니다</p>
              <p className="text-sm mt-1">채팅 탭에서 원하는 조건을 입력하고 AI 일정 생성 버튼을 눌러보세요!</p>
            </div>
          ) : (
            <div className="p-4 md:p-6 max-w-4xl mx-auto w-full space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
                <div className="flex gap-2">
                  {plan.days.map((d) => (
                    <button
                      key={d.day}
                      onClick={() => setSelectedDay(d.day)}
                      className={`px-4 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                        selectedDay === d.day
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Day {d.day}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-slate-700 bg-slate-100 px-4 py-2 rounded-xl">
                  <Wallet className="w-4 h-4 text-blue-600" />
                  <span className="text-sm font-medium">Day {selectedDay} 경비:</span>
                  <span className="text-sm font-extrabold text-blue-600">
                    {currentDayPlaces
                      .reduce((sum, p) => sum + (Number(p.estimated_cost) || 0), 0)
                      .toLocaleString()}
                    원
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-xs text-slate-500">
                    전체{' '}
                    {plan.days
                      .flatMap((d) => d.places)
                      .reduce((sum, p) => sum + (Number(p.estimated_cost) || 0), 0)
                      .toLocaleString()}
                    원
                  </span>
                </div>
              </div>

              <KakaoMap places={currentDayPlaces} destination={room?.destination || ''} />

              <div className="space-y-3">
                {currentDayPlaces.map((place) => (
                  <div
                    key={place.order}
                    className="bg-white p-4 md:p-5 rounded-2xl shadow-sm border border-slate-200 flex items-start gap-4"
                  >
                    <div className="w-8 h-8 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center shrink-0 text-sm">
                      {place.order}
                    </div>
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-blue-600 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {place.time}
                          </span>
                          <span className="font-bold text-base text-slate-900">{place.place_name}</span>
                          <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                            {place.category}
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-slate-500">
                          예상 {place.estimated_cost.toLocaleString()}원
                        </span>
                      </div>
                      <p className="text-sm text-slate-600 bg-slate-50 p-2.5 rounded-lg mt-2">
                        💡 {place.reason}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
