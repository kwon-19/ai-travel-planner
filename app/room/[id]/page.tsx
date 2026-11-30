'use client';

import { use, useEffect, useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import KakaoMap from '@/components/KakaoMap';
import { toPng } from 'html-to-image';
import {
  Send,
  Share2,
  Sparkles,
  Check,
  Map,
  Clock,
  Wallet,
  Loader2,
  Users,
  Download,
  Car,
  Bus,
  ImagePlus,
  Utensils,
} from 'lucide-react';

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
  recommended_menu?: string;
  parking_info?: string;
  transit_info?: string;
}

interface PlanData {
  transport_mode?: string;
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
  const [isSavingImg, setIsSavingImg] = useState(false);
  const [isAnalyzingImg, setIsAnalyzingImg] = useState(false);
  const [mobileTab, setMobileTab] = useState<'chat' | 'plan'>('chat');
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const summaryCardRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
        .maybeSingle();
      if (planData?.plan_data) setPlan(planData.plan_data);
    };

    fetchInitialData();

    const activeName = savedName || nickname;
    const channel = supabase.channel(`room_${roomId}`, {
      config: {
        presence: {
          key: activeName || 'guest',
        },
      },
    });

    channel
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
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const activeNames = Object.keys(state).filter((k) => k && k !== 'guest');
        setOnlineUsers(activeNames);
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        if (key && key !== 'guest' && key !== activeName) {
          setMessages((prev) => [
            ...prev,
            {
              id: `leave_${Date.now()}_${key}`,
              sender_name: 'SYSTEM',
              content: `${key}님이 대화를 나갔습니다.`,
              is_ai: true,
              created_at: new Date().toISOString(),
            },
          ]);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && activeName) {
          await channel.track({ user: activeName, online_at: new Date().toISOString() });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId, nickname]);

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

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.item(0);
    if (!file || !nickname || isAnalyzingImg) return;

    setIsAnalyzingImg(true);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new window.Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const MAX_W = 480;
            const scale = img.width > MAX_W ? MAX_W / img.width : 1;
            canvas.width = img.width * scale;
            canvas.height = img.height * scale;
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.65));
          };
          img.onerror = reject;
          img.src = ev.target?.result as string;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          destination: room?.destination || '',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || '장소 인식 실패');
      const { result } = data;

      await supabase.from('messages').insert([
        {
          room_id: roomId,
          sender_name: nickname,
          content: `📷 [사진 장소 추천] '${result.place_name}' (${result.category}) — ${result.description}\n👉 이 장소를 여행 일정에 꼭 넣어주세요!`,
          is_ai: false,
        },
      ]);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || '사진 속 장소를 인식하지 못했습니다.');
    } finally {
      setIsAnalyzingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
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

  const handleSaveSummaryImage = async () => {
    if (!summaryCardRef.current || isSavingImg) return;
    setIsSavingImg(true);
    try {
      const dataUrl = await toPng(summaryCardRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        pixelRatio: 2,
      });
      const link = document.createElement('a');
      link.download = `${room?.title || '여행일정'}_요약.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('이미지 저장 실패:', err);
      alert('요약 이미지 생성 중 오류가 발생했습니다.');
    } finally {
      setIsSavingImg(false);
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

  const participants = onlineUsers.length > 0 ? onlineUsers : [nickname];

  const currentDayPlaces = plan?.days.find((d) => d.day === selectedDay)?.places || [];
  const totalCostAllDays =
    plan?.days
      .flatMap((d) => d.places)
      .reduce((sum, p) => sum + (Number(p.estimated_cost) || 0), 0) || 0;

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
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <Users className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-xs font-medium text-slate-500">현재 접속자 ({participants.length}명):</span>
            {participants.map((p) => (
              <span
                key={p}
                className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                  p === nickname
                    ? 'bg-blue-600 text-white'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}
              >
                {p}{p === nickname ? ' (나)' : ''}
              </span>
            ))}
          </div>
        </div>

        <button
          onClick={handleCopyLink}
          className="flex items-center gap-1.5 text-xs md:text-sm bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer shrink-0"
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

          <form onSubmit={handleSendMessage} className="p-4 bg-white flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isAnalyzingImg}
              title="사진 첨부하여 장소 인식"
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 p-2.5 rounded-xl transition cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isAnalyzingImg ? (
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              ) : (
                <ImagePlus className="w-4 h-4" />
              )}
            </button>

            <input
              type="text"
              placeholder={isAnalyzingImg ? '사진 분석 중...' : '메시지 입력 또는 사진 첨부...'}
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              disabled={isAnalyzingImg}
              className="flex-1 px-3.5 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={isAnalyzingImg}
              className="bg-blue-600 hover:bg-blue-700 text-white p-2.5 rounded-xl transition cursor-pointer disabled:opacity-50 shrink-0"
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
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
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

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-2 text-slate-700 bg-slate-100 px-3 py-2 rounded-xl">
                    <Wallet className="w-4 h-4 text-blue-600" />
                    <span className="text-xs md:text-sm font-medium">Day {selectedDay}:</span>
                    <span className="text-xs md:text-sm font-extrabold text-blue-600">
                      {currentDayPlaces
                        .reduce((sum, p) => sum + (Number(p.estimated_cost) || 0), 0)
                        .toLocaleString()}
                      원
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-xs text-slate-500">
                      전체 {totalCostAllDays.toLocaleString()}원
                    </span>
                  </div>

                  <button
                    onClick={handleSaveSummaryImage}
                    disabled={isSavingImg}
                    className="flex items-center gap-1.5 bg-amber-400 hover:bg-amber-500 text-slate-900 font-bold text-xs md:text-sm px-3.5 py-2 rounded-xl shadow-sm transition cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isSavingImg ? '이미지 생성 중...' : '카톡 공유용 요약 저장'}</span>
                  </button>
                </div>
              </div>

              <KakaoMap places={currentDayPlaces} destination={room?.destination || ''} />

              <div
                ref={summaryCardRef}
                className="bg-white p-5 md:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4"
              >
                <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-blue-600 uppercase tracking-wider">
                      AI TRAVEL PLAN
                    </span>
                    <h2 className="text-lg md:text-xl font-extrabold text-slate-900 mt-0.5">
                      {room?.title} · Day {selectedDay} 일정표
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      함께하는 일행: {participants.join(', ')} | 총 예상 경비: {totalCostAllDays.toLocaleString()}원
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {currentDayPlaces.map((place) => (
                    <div
                      key={place.order}
                      className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 flex items-start gap-3.5"
                    >
                      <div className="w-7 h-7 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center shrink-0 text-xs">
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
                            <span className="text-xs bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-md">
                              {place.category}
                            </span>
                          </div>
                          <span className="text-xs font-semibold text-slate-600">
                            예상 {place.estimated_cost.toLocaleString()}원
                          </span>
                        </div>
                        <p className="text-xs md:text-sm text-slate-600 mt-1.5 leading-relaxed">
                          💡 {place.reason}
                        </p>

                        {place.recommended_menu && (
                          <div className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200/80 text-amber-950 px-3 py-2 rounded-lg text-xs">
                            <Utensils className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold">대표 메뉴 & 가격: </span>
                              <span>{place.recommended_menu}</span>
                            </div>
                          </div>
                        )}

                        {place.parking_info && (
                          <div className="mt-2 flex items-start gap-2 bg-emerald-50 border border-emerald-200/80 text-emerald-900 px-3 py-2 rounded-lg text-xs">
                            <Car className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold">추천 공영주차장: </span>
                              <span>{place.parking_info}</span>
                            </div>
                          </div>
                        )}

                        {place.transit_info && (
                          <div className="mt-2 flex items-start gap-2 bg-sky-50 border border-sky-200/80 text-sky-900 px-3 py-2 rounded-lg text-xs">
                            <Bus className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold">대중교통 경로: </span>
                              <span>{place.transit_info}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
