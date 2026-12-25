import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Copy,
  Database,
  ExternalLink,
  Globe,
  IdCard,
  MessageCircle,
  Mic,
  MicOff,
  Printer,
  RotateCcw,
  Send,
  Sparkles,
  UserCheck,
  Volume2,
} from 'lucide-react';
import type { AcademyDB, InstitutionLevel, UserAccount } from '../types/academy';
import {
  type AssistantClassReport,
  type AssistantStudentReport,
  buildAssistantCloudContext,
  buildOfflineVoiceSpokenSummary,
  calculateFeeSummary,
  formatMoney,
  getEducationLevelFeatures,
  getInstitutionAssistantLabel,
  getInstitutionDescriptor,
  getTeacherAllowedClasses,
  normalizeVoiceSessionError,
  queryLocalAssistant,
  visibleStudentsForUser,
} from '../utils/academyLogic';
import type { PrintPayload } from './PrintView';
import { SmartInput, SmartSelect, SmartTextarea } from './SmartFields';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface AssistantSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onOpenStudent360?: (studentId: string) => void;
  onPrintFeeCard?: (studentId: string) => void;
  onOpenWhatsAppFee?: (studentId: string) => void;
  onPrintAssistantReport?: (payload: Extract<PrintPayload, { kind: 'assistantReport' }>) => void;
}

type AssistantTab = 'cloud' | 'offline' | 'search' | 'voice';
type CloudLanguage = 'auto' | 'en' | 'rur' | 'ur';

interface GroundingSource {
  title: string;
  uri: string;
}

interface TranscriptEntry {
  id: number;
  speaker: 'you' | 'tutor' | 'system';
  text: string;
}

interface CloudChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  model?: string;
  linkedQuery?: string;
}

function float32ToBase64Pcm16(floatData: Float32Array): string {
  const pcm16 = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const s = Math.max(-1, Math.min(1, floatData[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const pcm16 = new Int16Array(bytes.buffer);
  const floats = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    floats[i] = pcm16[i] / 32768;
  }
  return floats;
}

function renderInlineBoldAndCode(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-slate-200/70 px-1 py-0.5 font-mono-num text-[11px] text-slate-900">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedCloudMarkdown({ text, rtl = false }: { text: string; rtl?: boolean }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const parseRow = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-2.5 py-1.5 font-bold">
                    {renderInlineBoldAndCode(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-slate-700">
                      {renderInlineBoldAndCode(r[cIdx] || '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (/^#{1,4}\s+/.test(trimmed)) {
      const clean = trimmed.replace(/^#{1,4}\s+/, '');
      blocks.push(
        <div key={`h-${i}`} className="pt-1.5 text-xs font-bold text-indigo-950">
          {renderInlineBoldAndCode(clean)}
        </div>
      );
      i++;
      continue;
    }

    // Bullets
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-xs leading-relaxed text-slate-800">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineBoldAndCode(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1 text-xs leading-relaxed text-slate-800">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineBoldAndCode(it)}</li>
          ))}
        </ol>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-xs leading-relaxed text-slate-800">
        {renderInlineBoldAndCode(trimmed)}
      </p>
    );
    i++;
  }

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} className="space-y-1.5">
      {blocks}
    </div>
  );
}

export const AssistantSection: React.FC<AssistantSectionProps> = ({
  db,
  user,
  institutionScope,
  initialPrompt,
  onClearInitialPrompt,
  onOpenStudent360,
  onPrintFeeCard,
  onOpenWhatsAppFee,
  onPrintAssistantReport,
}) => {
  const [activeTab, setActiveTab] = useState<AssistantTab>('offline');

  // Cloud AI Advisor state
  const [cloudLanguage, setCloudLanguage] = useState<CloudLanguage>('auto');
  const [deepReasoning, setDeepReasoning] = useState(false);
  const [cloudInput, setCloudInput] = useState('');
  const [cloudMessages, setCloudMessages] = useState<CloudChatMessage[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const cloudScrollRef = useRef<HTMLDivElement | null>(null);

  // Offline Records (School Assistant Pro) state
  const [question, setQuestion] = useState('');
  const [submitted, setSubmitted] = useState('');

  // Gemini Google Search grounding state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchAnswer, setSearchAnswer] = useState<string | null>(null);
  const [searchSources, setSearchSources] = useState<GroundingSource[]>([]);

  // Live Voice API state
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceName, setVoiceName] = useState<string>('');
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [voiceTextPrompt, setVoiceTextPrompt] = useState('');

  // Free Offline Browser Speech-to-Text + Text-to-Speech state
  const [offlineListening, setOfflineListening] = useState(false);
  const [offlineSpeaking, setOfflineSpeaking] = useState(false);
  const [offlineVoiceNotice, setOfflineVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const voiceLiveRef = useRef<boolean>(false);

  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const instDesc = getInstitutionDescriptor(academyName, db.securityConfig?.institutionLevel);
  const assistantTitle = getInstitutionAssistantLabel(academyName, db.securityConfig?.institutionLevel);

  // Handle deep-link prompt (e.g., clicking a class row in Dashboard or Command Palette)
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setActiveTab('offline');
      setQuestion(initialPrompt);
      setSubmitted(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    if (cloudScrollRef.current) {
      cloudScrollRef.current.scrollTop = cloudScrollRef.current.scrollHeight;
    }
  }, [cloudMessages, cloudLoading]);

  const stopVoiceSession = (nextState: 'idle' | 'error' = 'idle') => {
    voiceLiveRef.current = false;
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
    nextStartTimeRef.current = 0;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setVoiceState(nextState);
  };

  useEffect(() => {
    return () => {
      stopVoiceSession('idle');
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speakTextOffline = (textToSpeak: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setOfflineVoiceNotice('Spoken audio readout is unavailable in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    const clean = textToSpeak.trim();
    if (!clean) {
      setOfflineSpeaking(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(clean);
    utter.rate = 1;
    utter.onend = () => setOfflineSpeaking(false);
    utter.onerror = () => setOfflineSpeaking(false);
    setOfflineSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const startOfflineVoiceSearch = (speakResult = true) => {
    setOfflineVoiceNotice(null);
    if (offlineListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setOfflineListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecCtor) {
      setOfflineVoiceNotice(
        'Offline microphone dictation is supported on Chrome/Edge desktop (or HTTPS). You can type any name, class, or question below — 100% free and offline.'
      );
      return;
    }

    try {
      const rec = new RecCtor();
      recognitionRef.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setOfflineListening(true);

      rec.onresult = (ev) => {
        const spoken = String(ev.results?.[0]?.[0]?.transcript || '').trim();
        setOfflineListening(false);
        if (!spoken) return;
        setQuestion(spoken);
        setSubmitted(spoken);
        setActiveTab('offline');
        if (speakResult) {
          const res = queryLocalAssistant(db, user, spoken);
          speakTextOffline(buildOfflineVoiceSpokenSummary(res));
        }
      };

      rec.onerror = (ev) => {
        setOfflineListening(false);
        const errCode = ev?.error || '';
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setOfflineVoiceNotice(
            'Microphone permission was denied. Allow microphone access or type your query below.'
          );
        } else if (errCode === 'no-speech') {
          setOfflineVoiceNotice('No speech was heard. Tap Voice Search and speak clearly, or type below.');
        } else {
          setOfflineVoiceNotice(
            'Browser speech recognition could not connect right now. Offline typed record search works 100% without internet.'
          );
        }
      };

      rec.onend = () => {
        setOfflineListening(false);
      };

      rec.start();
    } catch {
      setOfflineListening(false);
      setOfflineVoiceNotice('Unable to start offline speech recognition in this browser. Type your query below.');
    }
  };

  const appendTranscript = (speaker: TranscriptEntry['speaker'], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.speaker === speaker) {
        return [...prev.slice(0, -1), { ...last, text: `${last.text} ${clean}`.trim() }];
      }
      return [...prev, { id: Date.now() + Math.random(), speaker, text: clean }].slice(-24);
    });
  };

  const play24kPcmChunk = (base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const floats = base64Pcm16ToFloat32(base64Audio);
    const buffer = ctx.createBuffer(1, floats.length, 24000);
    buffer.getChannelData(0).set(floats);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    if (nextStartTimeRef.current < now) {
      nextStartTimeRef.current = now;
    }
    src.start(nextStartTimeRef.current);
    nextStartTimeRef.current += buffer.duration;
    activeSourcesRef.current.push(src);
    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
    };
  };

  const startVoiceSession = async () => {
    if (voiceState === 'connecting' || voiceState === 'live') return;
    setVoiceError(null);
    setVoiceState('connecting');

    try {
      const apiBase =
        window.location.protocol.startsWith('file') || !window.location.host
          ? 'http://localhost:3000'
          : '';
      try {
        const healthRes = await fetch(`${apiBase}/api/health`, { cache: 'no-store' });
        if (healthRes.ok) {
          const health = (await healthRes.json()) as { geminiConfigured?: boolean };
          if (health.geminiConfigured === false) {
            setVoiceError(
              'Live Voice Tutor requires Internet and GEMINI_API_KEY configured on the server. Offline campus records search works 100% free on the Offline Records tab.'
            );
            setVoiceState('error');
            return;
          }
        }
      } catch {
        // Proceed cleanly and catch below if server unreachable
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceError(
          'Microphone capture requires HTTPS or localhost / Desktop app. On mobile HTTP hotspot links, use Offline Records text lookup (100% free & instant).'
        );
        setVoiceState('error');
        return;
      }

      const outputCtx = new AudioContext({ sampleRate: 24000 });
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputCtxRef.current = inputCtx;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const isFileProto = window.location.protocol.startsWith('file') || !window.location.host;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const targetHost = isFileProto ? 'localhost:3000' : window.location.host;
      const qs = new URLSearchParams({
        role: user.role,
        name: user.name,
        academy: academyName,
      });
      const ws = new WebSocket(`${protocol}//${targetHost}/live?${qs.toString()}`);
      wsRef.current = ws;
      let hadErrorMessage = false;
      let sessionOpenedReady = false;

      ws.onopen = () => {
        voiceLiveRef.current = true;
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);
        processor.onaudioprocess = (ev) => {
          if (!voiceLiveRef.current || ws.readyState !== WebSocket.OPEN) return;
          const b64 = float32ToBase64Pcm16(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: b64 }));
        };
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as {
          ready?: boolean;
          voice?: string;
          audio?: string;
          inputTranscript?: string;
          outputTranscript?: string;
          interrupted?: boolean;
          error?: string;
          closed?: boolean;
        };
        if (msg.ready) {
          sessionOpenedReady = true;
          setVoiceState('live');
          if (msg.voice) setVoiceName(msg.voice);
          appendTranscript('system', `Connected (${msg.voice || 'Zephyr'}) — speak freely!`);
        }
        if (msg.inputTranscript) appendTranscript('you', msg.inputTranscript);
        if (msg.outputTranscript) appendTranscript('tutor', msg.outputTranscript);
        if (msg.audio) play24kPcmChunk(msg.audio);
        if (msg.interrupted) {
          for (const src of activeSourcesRef.current) {
            try {
              src.stop();
            } catch {
              // ignore
            }
          }
          activeSourcesRef.current = [];
          if (outputCtxRef.current) {
            nextStartTimeRef.current = outputCtxRef.current.currentTime;
          }
        }
        if (msg.error) {
          hadErrorMessage = true;
          setVoiceError(normalizeVoiceSessionError(msg.error));
          stopVoiceSession('error');
        }
        if (msg.closed && !hadErrorMessage) {
          stopVoiceSession('idle');
        }
      };

      ws.onerror = () => {
        if (!hadErrorMessage) {
          hadErrorMessage = true;
          setVoiceError(
            normalizeVoiceSessionError('Live Voice WebSocket failed to connect. Verify Internet access and GEMINI_API_KEY on the server.')
          );
          stopVoiceSession('error');
        }
      };

      ws.onclose = () => {
        if (!hadErrorMessage && !sessionOpenedReady) {
          hadErrorMessage = true;
          setVoiceError(normalizeVoiceSessionError('Unexpected server response:'));
          stopVoiceSession('error');
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? normalizeVoiceSessionError(err.message)
          : 'Microphone permission or audio device unavailable.';
      setVoiceError(msg);
      stopVoiceSession('error');
    }
  };

  const sendCloudMessage = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || cloudLoading) return;

    const userMsg: CloudChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };
    const modelMsgId = `m-${Date.now() + 1}`;
    const prevHistory = cloudMessages.map((m) => ({ role: m.role, text: m.text }));
    setCloudMessages((prev) => [...prev, userMsg]);
    setCloudInput('');
    setCloudError(null);
    setCloudLoading(true);

    try {
      const apiBase =
        window.location.protocol.startsWith('file') || !window.location.host
          ? 'http://localhost:3000'
          : '';
      const contextSnapshot = buildAssistantCloudContext(db, user, clean);
      const payload = JSON.stringify({
        message: clean,
        history: prevHistory,
        role: user.role,
        userName: user.name,
        academyName,
        institutionLevel: db.securityConfig?.institutionLevel || 'all',
        language: cloudLanguage,
        deepReasoning,
        contextSnapshot,
      });

      const streamRes = await fetch(`${apiBase}/api/gemini/assistant/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });

      const contentType = streamRes.headers.get('content-type') || '';
      if (streamRes.ok && contentType.includes('text/event-stream') && streamRes.body) {
        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let activeModel = 'gemini-4-hydrogen';
        let insertedPlaceholder = false;

        const upsertStreamingBubble = (nextText: string, nextModel: string) => {
          if (!insertedPlaceholder) {
            insertedPlaceholder = true;
            setCloudMessages((prev) => [
              ...prev,
              {
                id: modelMsgId,
                role: 'model',
                text: nextText,
                model: nextModel,
                linkedQuery: clean,
              },
            ]);
          } else {
            setCloudMessages((prev) =>
              prev.map((m) => (m.id === modelMsgId ? { ...m, text: nextText, model: nextModel } : m))
            );
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const ev = JSON.parse(line.slice(6)) as {
                chunk?: string;
                model?: string;
                done?: boolean;
                error?: string;
              };
              if (ev.error) {
                setCloudError(ev.error);
              }
              if (ev.model) activeModel = ev.model;
              if (ev.chunk) {
                accumulated += ev.chunk;
                upsertStreamingBubble(accumulated, activeModel);
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
        return;
      }

      // Fallback to standard JSON endpoint if SSE is unavailable
      const res = streamRes.headers.get('content-type')?.includes('application/json')
        ? streamRes
        : await fetch(`${apiBase}/api/gemini/assistant`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
          });
      const data = (await res.json()) as { reply?: string; model?: string; error?: string };
      if (!res.ok) {
        setCloudError(data.error || 'Cloud AI Advisor is currently unavailable.');
      } else {
        setCloudMessages((prev) => [
          ...prev,
          {
            id: modelMsgId,
            role: 'model',
            text: data.reply || 'No response generated.',
            model: data.model || 'gemini-4-hydrogen',
            linkedQuery: clean,
          },
        ]);
      }
    } catch {
      setCloudError('Unable to reach Cloud AI server. Offline Records tab works 100% free without internet.');
    } finally {
      setCloudLoading(false);
    }
  };

  const runSearchQuery = async (qText: string) => {
    const clean = qText.trim();
    if (!clean) return;
    setSearchLoading(true);
    setSearchError(null);
    setSearchAnswer(null);
    setSearchSources([]);
    try {
      const apiBase =
        window.location.protocol.startsWith('file') || !window.location.host
          ? 'http://localhost:3000'
          : '';
      const res = await fetch(`${apiBase}/api/gemini/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: clean,
          role: user.role,
          userName: user.name,
          academyName,
        }),
      });
      const data = (await res.json()) as { answer?: string; sources?: GroundingSource[]; error?: string };
      if (!res.ok) {
        setSearchError(data.error || 'Unable to complete web search.');
      } else {
        setSearchAnswer(data.answer || '');
        setSearchSources(Array.isArray(data.sources) ? data.sources : []);
      }
    } catch {
      setSearchError('Network error while contacting /api/gemini/search.');
    } finally {
      setSearchLoading(false);
    }
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  // Dynamic role-scoped classes list for instant Class Report chips
  const authorizedClassChips = useMemo(() => {
    if (user.role === 'teacher') {
      return getTeacherAllowedClasses(db, user);
    }
    if (user.role === 'student') {
      return Array.from(new Set(visibleStudentsForUser(db, user).map((s) => s.className).filter(Boolean)));
    }
    return db.classes || [];
  }, [db, user]);

  const offlineTopicSuggestions =
    user.role === 'student'
      ? ['My profile & results', 'My attendance summary', 'My pending fee balance', 'aaj kitne hazir hain']
      : user.role === 'teacher'
      ? ['Today attendance', 'Exam results summary', 'List my students', 'aaj kitne hazir hain']
      : [
          'Pending fees overview',
          'Today attendance',
          'Exam results summary',
          'Admissions overview',
          'aaj kitne hazir hain',
          'kitni fee baqaya hai',
        ];

  const cloudSuggestions =
    user.role === 'student'
      ? [
          'Summarize my current attendance, fees, and exam performance',
          'Create a 7-day study routine for my upcoming exams',
          'Explain quadratic equations simply in Roman Urdu',
          'Give me board exam time-management tips',
        ]
      : user.role === 'teacher'
      ? [
          'Summarize today’s attendance across my assigned classes',
          'Identify students needing academic attention or revision',
          'Create a 40-minute interactive lesson plan for my next class',
          'Draft a polite Roman Urdu parent reminder for absent students',
        ]
      : [
          `Give an executive health summary of ${academyName} (fees, attendance, exams)`,
          'Which students have pending fees or low attendance needing action?',
          'Draft a polite Roman Urdu WhatsApp fee reminder for parents',
          'Analyze class-by-class performance and propose improvement steps',
        ];

  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const levelFeatures = getEducationLevelFeatures(effectiveLevel);

  const webSuggestions =
    user.role === 'student'
      ? !levelFeatures.showSwatBoardDmc
        ? ['Effective research & semester study techniques', 'HEC / university GPA calculation & exam tips', 'Latest STEM breakthroughs this year']
        : ['Explain Newton laws simply for Class 8', 'Practice algebra tips for board exams', 'Latest space discovery this year']
      : levelFeatures.showSwatBoardDmc
      ? ['BISE Swat annual exam schedule updates', 'Interactive classroom science projects', 'Modern school attendance best practices']
      : ['HEC university semester grading guidelines', 'Modern research lab teaching methods', 'Higher education student retention best practices'];

  const localResult = useMemo(
    () => (submitted ? queryLocalAssistant(db, user, submitted) : null),
    [db, user, submitted]
  );

  const openStudentProfileInline = (studentNameOrId: string) => {
    setActiveTab('offline');
    setQuestion(studentNameOrId);
    setSubmitted(studentNameOrId);
  };

  const printLocalReport = () => {
    if (!localResult || !onPrintAssistantReport) return;
    if (localResult.studentProfiles.length > 0) {
      const p = localResult.studentProfiles[0];
      onPrintAssistantReport({
        kind: 'assistantReport',
        title: `Student Profile Report — ${p.student.name}`,
        subtitle: `${p.student.className} · Roll No ${p.student.rollNo || '—'} · ID ${p.student.id}`,
        metrics: [
          { label: 'Guardian', value: p.student.guardian || '—' },
          { label: 'Attendance', value: `${p.attendance.pct} (${p.attendance.present}P/${p.attendance.absent}A)` },
          { label: 'Results Recorded', value: String(p.results.length) },
          { label: 'Fee Remaining', value: p.feeSummary ? formatMoney(p.feeSummary.due) : '—' },
        ],
        sections: [
          {
            heading: 'Profile Details',
            lines: [
              `Phone: ${p.student.phone || '—'} | Status: ${p.student.status} | Admission Date: ${p.student.date || '—'}`,
              `Class Teacher(s): ${p.classTeachers.join(', ') || 'Unassigned'} | Address: ${p.student.address || '—'}`,
            ],
          },
          ...(p.feeSummary
            ? [
                {
                  heading: `Fees Summary (Total ${formatMoney(p.feeSummary.total)} · Paid ${formatMoney(p.feeSummary.paid)} · Remaining ${formatMoney(p.feeSummary.due)})`,
                  table: {
                    headers: ['Receipt', 'Date', 'Type', 'Method', 'Amount'],
                    rows: p.payments.map((pay) => [pay.receiptNo, pay.date, pay.type, pay.method, formatMoney(pay.amount)]),
                  },
                },
              ]
            : []),
          {
            heading: 'Exam Results',
            table: {
              headers: ['Exam', 'Marks', '%', 'Grade'],
              rows: p.results.map((r) => [r.examName, `${r.marks}/${r.totalMarks}`, r.pct, r.grade]),
            },
          },
        ],
      });
      return;
    }

    if (localResult.classReport) {
      const cr = localResult.classReport;
      onPrintAssistantReport({
        kind: 'assistantReport',
        title: `Class Report — ${cr.className}`,
        subtitle: `${cr.totalStudents} Students (${cr.activeCount} Active) · Today Attendance (${cr.todayAttendance.date})`,
        metrics: [
          { label: 'Boys / Girls', value: `${cr.boysCount} / ${cr.girlsCount}` },
          { label: 'Present Today', value: String(cr.todayAttendance.presentCount) },
          { label: 'Absent / Leave', value: `${cr.todayAttendance.absentCount} / ${cr.todayAttendance.leaveCount}` },
          { label: 'Avg Result', value: cr.avgExamPct },
        ],
        sections: [
          ...(cr.todayAttendance.absentNames.length > 0
            ? [{ heading: 'Absent Students Today', lines: cr.todayAttendance.absentNames }]
            : []),
          {
            heading: `Students Roster (${cr.className})`,
            table: {
              headers: ['Roll', 'Name', 'Guardian', 'Attendance', ...(cr.feeTotals ? ['Fee Due'] : []), 'Status'],
              rows: cr.students.map((st) => [
                st.rollNo,
                st.name,
                st.guardian,
                st.attendancePct,
                ...(cr.feeTotals ? [st.due !== null ? formatMoney(st.due) : '—'] : []),
                st.status,
              ]),
            },
          },
        ],
      });
      return;
    }

    onPrintAssistantReport({
      kind: 'assistantReport',
      title: localResult.title,
      subtitle: `${assistantTitle} Offline Query`,
      bodyText: localResult.summary,
      metrics: localResult.highlights,
      sections: localResult.bullets.length > 0 ? [{ heading: 'Details', lines: localResult.bullets }] : undefined,
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-sm p-5 sm:p-6 shadow-sm">
        {/* Header & Mode Switcher */}
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">{assistantTitle}</h1>
              <p className="text-xs text-slate-500">
                Opens on <strong>Offline Records</strong> by default (100% free, zero internet needed), plus Cloud AI Advisor, ChatGPT, Claude AI, Web Search &amp; Live Voice Tutor.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap lg:flex-nowrap shrink-0 items-center gap-1 rounded-xl bg-slate-100 p-1">
            {(
              [
                { id: 'offline', label: 'Offline Records', icon: <Database className="h-3.5 w-3.5" /> },
                { id: 'cloud', label: 'Cloud AI Advisor', icon: <Sparkles className="h-3.5 w-3.5" /> },
                { id: 'search', label: 'Web Search', icon: <Globe className="h-3.5 w-3.5" /> },
                { id: 'voice', label: 'Voice Tutor', icon: <Volume2 className="h-3.5 w-3.5" /> },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`assistant-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* External AI Quick Launchers (ChatGPT & Claude AI) */}
        <div
          data-testid="external-ai-launchers"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <MessageCircle className="h-4 w-4 text-slate-500 shrink-0" />
            <span className="font-semibold text-slate-800">External AI Websites:</span>
            <span className="text-[11px] text-slate-500">
              Opens in a separate window/tab — close it to return directly to SmartCampus.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://chatgpt.com"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="open-chatgpt-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 transition-colors whitespace-nowrap"
            >
              <span>ChatGPT</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="https://claude.ai"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="open-claude-ai-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100 transition-colors whitespace-nowrap"
            >
              <span>Claude AI</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* TAB 1: Real Cloud AI Advisor (Multi-Turn Conversational Gemini 4 Grounded in Role-Scoped Records) */}
        {activeTab === 'cloud' && (
          <div className="mt-4 space-y-4">
            {/* Controls Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-indigo-950">Gemini 4 Campus AI</span>
                <span className="text-slate-400">·</span>
                <span className="text-[11px] font-medium text-indigo-800">
                  {user.role === 'student'
                    ? 'Private Student Scope (Self Data Only)'
                    : user.role === 'teacher'
                    ? 'Teacher Scope (Assigned Classes · Fees Hidden)'
                    : 'Director / Staff Scope (Verified Campus Snapshot)'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SmartSelect
                  aria-label="Cloud AI reply language"
                  value={cloudLanguage}
                  onChange={(e) => setCloudLanguage(e.target.value as CloudLanguage)}
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                >
                  <option value="auto">Language: Auto Match</option>
                  <option value="en">Language: English</option>
                  <option value="rur">Language: Roman Urdu</option>
                  <option value="ur">Language: اردو (Urdu)</option>
                </SmartSelect>

                <button
                  type="button"
                  onClick={() => setDeepReasoning((v) => !v)}
                  aria-pressed={deepReasoning}
                  data-testid="cloud-deep-reasoning-toggle"
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    deepReasoning
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Brain className="h-3.5 w-3.5" />
                  Deep Reasoning: {deepReasoning ? 'On' : 'Off'}
                </button>

                {cloudMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCloudMessages([]);
                      setCloudError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" /> New Chat
                  </button>
                )}
              </div>
            </div>

            {/* Quick AI Prompts */}
            <div className="flex flex-wrap gap-2">
              {cloudSuggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => {
                    void sendCloudMessage(sug);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 text-left"
                >
                  {sug}
                </button>
              ))}
            </div>

            {/* Conversation History */}
            <div
              ref={cloudScrollRef}
              data-testid="cloud-ai-transcript"
              className="min-h-[260px] max-h-[460px] overflow-y-auto space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              {cloudMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <div className="text-sm font-bold text-slate-900">
                    Ask {academyName} Cloud AI Anything
                  </div>
                  <p className="max-w-lg text-xs text-slate-500">
                    Grounded in your verified {instDesc.toLowerCase()} records with multi-turn memory, Roman Urdu &amp; اردو support, WhatsApp parent message drafting, and step-by-step study coaching.
                  </p>
                </div>
              ) : (
                cloudMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const localDetect = !isUser && msg.linkedQuery ? queryLocalAssistant(db, user, msg.linkedQuery) : null;
                  const hasLocalRecordHit =
                    localDetect && (localDetect.studentProfiles.length > 0 || Boolean(localDetect.classReport));
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[92%] rounded-2xl px-4 py-3 ${
                          isUser
                            ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white text-xs leading-relaxed shadow-xs'
                            : 'w-full border border-slate-200 bg-white text-slate-800 shadow-xs'
                        }`}
                      >
                        {isUser ? (
                          <div className="whitespace-pre-wrap">{msg.text}</div>
                        ) : (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                              <span className="text-[11px] font-bold text-indigo-700">
                                {academyName} AI Advisor · {msg.model || 'gemini-4-hydrogen'}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => copyText(msg.text, msg.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <Copy className="h-3 w-3" />
                                  {copiedId === msg.id ? 'Copied' : 'Copy'}
                                </button>
                                {onPrintAssistantReport && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPrintAssistantReport({
                                        kind: 'assistantReport',
                                        title: `${academyName} AI Advisor Summary`,
                                        subtitle: msg.linkedQuery ? `Query: ${msg.linkedQuery}` : 'Cloud AI Analysis',
                                        bodyText: msg.text,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    <Printer className="h-3 w-3" /> Print
                                  </button>
                                )}
                              </div>
                            </div>

                            <FormattedCloudMarkdown
                              text={msg.text}
                              rtl={cloudLanguage === 'ur'}
                            />

                            {hasLocalRecordHit && localDetect && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px]">
                                <span className="font-semibold text-blue-950">
                                  Matched Local Record: {localDetect.title}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openStudentProfileInline(msg.linkedQuery || '')}
                                  className="rounded-md bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700"
                                >
                                  Inspect Full Record Card →
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              {cloudLoading && (
                <div className="rounded-xl border border-indigo-200 bg-white px-4 py-3 text-xs text-indigo-800">
                  Analyzing verified {instDesc.toLowerCase()} data &amp; composing response...
                </div>
              )}
            </div>

            {cloudError && (
              <div
                data-testid="cloud-ai-error"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950"
              >
                <div>
                  <div className="font-bold">Cloud AI Unavailable</div>
                  <p className="mt-0.5">{cloudError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('offline')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  Use Free Offline Records
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendCloudMessage(cloudInput);
              }}
              className="space-y-2.5"
            >
              <SmartTextarea
                id="cloudAiInput"
                rows={2}
                value={cloudInput}
                onChange={(e) => setCloudInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendCloudMessage(cloudInput);
                  }
                }}
                placeholder="Ask in English, Roman Urdu, or اردو (Press Enter to send, Shift+Enter for new line)..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-600 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Cloud AI stays strictly within your authorized {user.role} permissions.
                </span>
                <button
                  type="submit"
                  disabled={cloudLoading || !cloudInput.trim()}
                  data-testid="cloud-ai-send-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  {cloudLoading ? 'Thinking...' : 'Ask Cloud AI'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 2: 100% Free Offline Records (Complete HTML School Assistant Pro Engine) */}
        {activeTab === 'offline' && (
          <div className="mt-4 space-y-4">
            {/* Topic Chips */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Quick Topics (English &amp; Roman Urdu)
              </div>
              <div className="flex flex-wrap gap-2">
                {offlineTopicSuggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => {
                      setQuestion(sug);
                      setSubmitted(sug);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Class / Course Chips */}
            {authorizedClassChips.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Instant Class &amp; Course Reports ({authorizedClassChips.length})
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {authorizedClassChips.slice(0, 18).map((cls) => (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => {
                        setQuestion(cls);
                        setSubmitted(cls);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        localResult?.classReport?.className.toLowerCase() === cls.toLowerCase()
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100'
                      }`}
                    >
                      {cls}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmitted(question);
              }}
              className="space-y-3"
            >
              <label htmlFor="assistantInput" className="block text-xs font-semibold text-slate-700">
                Search local {instDesc.toLowerCase()} records (100% Free &amp; Offline)
              </label>
              <SmartTextarea
                id="assistantInput"
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    setSubmitted(question);
                  }
                }}
                placeholder="Type a student name, 'Roll 1', class/course ('Class 5', 'DIT First Year'), 'kitni fee baqaya hai', or 'today attendance'..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  data-testid="offline-search-submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" /> Search Records
                </button>
                <button
                  type="button"
                  data-testid="offline-voice-query-btn"
                  onClick={() => startOfflineVoiceSearch(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                    offlineListening
                      ? 'border-red-500 bg-red-600 text-white'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  {offlineListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {offlineListening ? 'Stop Listening' : 'Voice Search (Free)'}
                </button>
                {localResult && localResult.mode !== 'idle' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (offlineSpeaking) {
                        window.speechSynthesis?.cancel();
                        setOfflineSpeaking(false);
                      } else {
                        speakTextOffline(buildOfflineVoiceSpokenSummary(localResult));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    {offlineSpeaking ? 'Stop Audio' : 'Read Aloud'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setQuestion('');
                    setSubmitted('');
                    setOfflineVoiceNotice(null);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Clear
                </button>
                {localResult && localResult.mode !== 'idle' && onPrintAssistantReport && (
                  <button
                    type="button"
                    onClick={printLocalReport}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5" /> Print Assistant Report
                  </button>
                )}
              </div>
              {offlineVoiceNotice && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {offlineVoiceNotice}
                </div>
              )}
            </form>

            {/* Offline Engine Rendered Cards */}
            {localResult && (
              <div className="space-y-4 pt-2" data-testid="offline-assistant-result">
                {/* Headline Banner */}
                <div className="rounded-xl border border-blue-200 bg-blue-50/45 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">{localResult.title}</h2>
                      <p className="mt-1 text-xs text-slate-700">{localResult.summary}</p>
                    </div>
                  </div>

                  {localResult.highlights.length > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {localResult.highlights.map((h) => (
                        <div key={h.label} className="rounded-lg border border-slate-200 bg-white p-2.5">
                          <div className="text-[10px] font-medium text-slate-500">{h.label}</div>
                          <div className="mt-0.5 font-mono-num text-xs font-bold text-slate-900">{h.value}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {localResult.note && (
                    <div className="text-[11px] font-medium text-slate-600">{localResult.note}</div>
                  )}
                </div>

                {/* Disambiguation Chips */}
                {localResult.disambiguation.length > 0 && (
                  <div className="rounded-xl border border-indigo-200 bg-white p-4 space-y-2.5">
                    <div className="text-xs font-bold text-slate-900">Select Exact Student Profile</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {localResult.disambiguation.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => openStudentProfileInline(d.id)}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs hover:border-blue-300 hover:bg-blue-50"
                        >
                          <span className="font-bold text-slate-900">{d.name}</span>
                          <span className="font-mono-num text-[11px] text-slate-600">
                            {d.className} · Roll {d.rollNo}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Complete Student Profile Cards (Ported 1:1 from HTML School Assistant) */}
                {localResult.studentProfiles.map((prof) => (
                  <StudentProfileAssistantCard
                    key={prof.student.id}
                    report={prof}
                    user={user}
                    onOpenStudent360={onOpenStudent360}
                    onPrintFeeCard={onPrintFeeCard}
                    onOpenWhatsAppFee={onOpenWhatsAppFee}
                  />
                ))}

                {/* Complete Class Report Card (Ported 1:1 from HTML School Assistant) */}
                {localResult.classReport && (
                  <ClassReportAssistantCard
                    report={localResult.classReport}
                    onSelectStudent={(idOrName) => openStudentProfileInline(idOrName)}
                  />
                )}

                {/* Summary Bullets + Clickable Student Rows */}
                {localResult.bullets.length > 0 && localResult.mode !== 'class-report' && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                    <div className="text-xs font-bold text-slate-900">Record Breakdown</div>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-5">
                      {localResult.bullets.map((b, idx) => (
                        <li key={idx} className="font-mono-num">{b}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {localResult.mode !== 'student-profile' &&
                  localResult.mode !== 'class-report' &&
                  localResult.mode !== 'disambiguation' &&
                  localResult.matchedStudents.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                      <div className="text-xs font-bold text-slate-900">
                        Matching Students (click any row to open full Profile Card)
                      </div>
                      <div className="space-y-2">
                        {localResult.matchedStudents.map((s) => {
                          const fs =
                            user.role === 'director' || user.role === 'operator' || user.role === 'student'
                              ? calculateFeeSummary(db, s.id)
                              : null;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => openStudentProfileInline(s.id)}
                              className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-left text-xs hover:border-blue-300 hover:bg-blue-50/60"
                            >
                              <div className="flex items-center gap-2.5">
                                {s.photo ? (
                                  <img
                                    src={s.photo}
                                    alt={s.name}
                                    className="h-9 w-9 rounded-lg border border-slate-200 object-cover"
                                  />
                                ) : (
                                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 font-bold text-blue-700">
                                    {s.name.charAt(0).toUpperCase()}
                                  </div>
                                )}
                                <div>
                                  <div className="font-bold text-slate-900">{s.name}</div>
                                  <div className="text-slate-500">
                                    {s.className} · Roll {s.rollNo || '—'} · Guardian: {s.guardian}
                                  </div>
                                </div>
                              </div>
                              {fs && (
                                <div className="text-right font-mono-num">
                                  <div className="text-[11px] text-slate-500">Fee Due</div>
                                  <div className={`font-bold ${fs.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                                    {formatMoney(fs.due)}
                                  </div>
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Up-to-date Google Search Grounding */}
        {activeTab === 'search' && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-2">
              {webSuggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => {
                    setSearchQuery(sug);
                    void runSearchQuery(sug);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  {sug}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearchQuery(searchQuery);
              }}
              className="space-y-3"
            >
              <label htmlFor="webSearchInput" className="block text-xs font-semibold text-slate-700">
                Ask any up-to-date question with Google Search citations
              </label>
              <SmartTextarea
                id="webSearchInput"
                rows={3}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={levelFeatures.assistantPlaceholder}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={searchLoading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Globe className="h-3.5 w-3.5" />
                {searchLoading ? 'Searching Web...' : 'Ask with Google Search'}
              </button>
            </form>

            {searchError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <div className="font-bold">Web Search Unavailable</div>
                <p className="mt-1">{searchError}</p>
              </div>
            )}

            {searchAnswer && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <span className="text-xs font-bold text-slate-900">Web Search Result</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText(searchAnswer, 'web-search')}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedId === 'web-search' ? 'Copied' : 'Copy'}
                    </button>
                    {onPrintAssistantReport && (
                      <button
                        type="button"
                        onClick={() =>
                          onPrintAssistantReport({
                            kind: 'assistantReport',
                            title: 'Web Search Grounding Summary',
                            subtitle: searchQuery,
                            bodyText: searchAnswer,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Printer className="h-3 w-3" /> Print
                      </button>
                    )}
                  </div>
                </div>
                <FormattedCloudMarkdown text={searchAnswer} />
                {searchSources.length > 0 && (
                  <div className="border-t border-slate-200 pt-3">
                    <div className="text-[11px] font-bold text-slate-600 mb-2">Verified Web Sources</div>
                    <div className="flex flex-wrap gap-2">
                      {searchSources.map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:border-blue-300 hover:underline"
                        >
                          <span className="truncate max-w-[220px]">{src.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Real-Time Live Voice Tutor */}
        {activeTab === 'voice' && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Real-Time Voice Conversation ({user.role === 'student' ? 'Kid Study Buddy' : 'Campus Voice Assistant'})
                </div>
                <p className="text-xs text-slate-600">
                  16kHz live microphone streaming with 24kHz audio playback tailored to your {user.role} profile.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="voice-tab-offline-btn"
                  onClick={() => {
                    setActiveTab('offline');
                    startOfflineVoiceSearch(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Offline Voice Query (Free)
                </button>
                {voiceState !== 'live' ? (
                  <button
                    type="button"
                    data-testid="start-live-voice-btn"
                    disabled={voiceState === 'connecting'}
                    onClick={startVoiceSession}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    {voiceState === 'connecting' ? 'Connecting...' : 'Start Live Voice'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => stopVoiceSession('idle')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                  >
                    <MicOff className="h-3.5 w-3.5" />
                    End Voice Session
                  </button>
                )}
              </div>
            </div>

            {voiceError && (
              <div
                data-testid="voice-session-notice"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
              >
                <div>
                  <div className="font-bold">Voice Session Notice</div>
                  <p className="mt-1">{voiceError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('offline')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  Open Offline Records
                </button>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Live Transcript {voiceName ? `· Voice: ${voiceName}` : ''}</span>
                <span className="font-semibold text-slate-700">
                  {voiceState === 'live' ? 'Session Active' : voiceState === 'connecting' ? 'Connecting...' : 'Standby'}
                </span>
              </div>

              <div className="min-h-[180px] max-h-[280px] overflow-y-auto space-y-2 rounded-lg bg-slate-50 p-3">
                {transcripts.length === 0 ? (
                  <p className="py-12 text-center text-xs text-slate-500">
                    Click &quot;Start Live Voice&quot; to begin speaking directly with your real-time academy assistant.
                  </p>
                ) : (
                  transcripts.map((entry) => (
                    <div
                      key={entry.id}
                      className={`rounded-lg px-3 py-2 text-xs ${
                        entry.speaker === 'you'
                          ? 'bg-blue-600 text-white ml-8'
                          : entry.speaker === 'tutor'
                          ? 'bg-white border border-slate-200 text-slate-800 mr-8'
                          : 'bg-slate-200/70 text-slate-600 text-center'
                      }`}
                    >
                      <span className="font-bold mr-1.5">
                        {entry.speaker === 'you' ? 'You:' : entry.speaker === 'tutor' ? 'Tutor:' : ''}
                      </span>
                      <span>{entry.text}</span>
                    </div>
                  ))
                )}
              </div>

              {voiceState === 'live' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!voiceTextPrompt.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
                    wsRef.current.send(JSON.stringify({ text: voiceTextPrompt.trim() }));
                    appendTranscript('you', voiceTextPrompt.trim());
                    setVoiceTextPrompt('');
                  }}
                  className="flex gap-2"
                >
                  <SmartInput
                    type="text"
                    value={voiceTextPrompt}
                    onChange={(e) => setVoiceTextPrompt(e.target.value)}
                    placeholder="Or type a message into the live voice session..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    Send
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ===== COMPLETE STUDENT PROFILE CARD (Ported 1:1 from HTML School Assistant) ===== */
const StudentProfileAssistantCard: React.FC<{
  report: AssistantStudentReport;
  user: UserAccount;
  onOpenStudent360?: (studentId: string) => void;
  onPrintFeeCard?: (studentId: string) => void;
  onOpenWhatsAppFee?: (studentId: string) => void;
}> = ({ report, user, onOpenStudent360, onPrintFeeCard, onOpenWhatsAppFee }) => {
  const { student: s, classTeachers, feeSummary, payments, attendance, admissions, results } = report;

  return (
    <div
      data-testid={`assistant-student-profile-${s.id}`}
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
    >
      {/* Profile Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3.5">
          {s.photo ? (
            <img src={s.photo} alt={s.name} className="h-14 w-14 rounded-xl border border-slate-200 object-cover" />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold text-white">
              {s.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">{s.name}</h3>
              <span className="font-mono-num text-xs font-semibold text-slate-500">
                · {s.id} · Roll {s.rollNo || '—'}
              </span>
            </div>
            <div className="text-xs text-slate-600">
              {s.className} · Status: <strong className={s.status === 'Active' ? 'text-emerald-700' : 'text-amber-700'}>{s.status}</strong> · Class Teacher: {classTeachers.join(', ') || 'Unassigned'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenStudent360 && user.role !== 'student' && (
            <button
              type="button"
              onClick={() => onOpenStudent360(s.id)}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <UserCheck className="h-3.5 w-3.5" /> 360° Dossier
            </button>
          )}
          {onPrintFeeCard && feeSummary && (
            <button
              type="button"
              onClick={() => onPrintFeeCard(s.id)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <IdCard className="h-3.5 w-3.5" /> Fee Card
            </button>
          )}
          {onOpenWhatsAppFee && user.role !== 'student' && user.role !== 'teacher' && (
            <button
              type="button"
              onClick={() => onOpenWhatsAppFee(s.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
            </button>
          )}
        </div>
      </div>

      {/* Info Details Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] text-slate-500">Father / Guardian</div>
          <div className="font-bold text-slate-900 truncate">{s.guardian || '—'}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] text-slate-500">Phone</div>
          <div className="font-mono-num font-bold text-slate-900">{s.phone || '—'}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] text-slate-500">Gender</div>
          <div className="font-bold text-slate-900">{s.gender || '—'}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] text-slate-500">Date of Birth</div>
          <div className="font-mono-num font-bold text-slate-900">{s.dob || '—'}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] text-slate-500">Admission Date</div>
          <div className="font-mono-num font-bold text-slate-900">{s.date || '—'}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] text-slate-500">Address</div>
          <div className="font-bold text-slate-900 truncate">{s.address || '—'}</div>
        </div>
      </div>

      {/* Fees + Attendance Grid */}
      <div className={`grid grid-cols-1 gap-4 ${feeSummary ? 'lg:grid-cols-2' : ''}`}>
        {feeSummary && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-900">Fees &amp; Receipts</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-500">Total Fee</div>
                <div className="font-mono-num text-sm font-bold text-slate-900">{formatMoney(feeSummary.total)}</div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white p-2.5">
                <div className="text-[10px] text-emerald-700">Paid</div>
                <div className="font-mono-num text-sm font-bold text-emerald-700">{formatMoney(feeSummary.paid)}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-500">Remaining</div>
                <div className={`font-mono-num text-sm font-bold ${feeSummary.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                  {formatMoney(feeSummary.due)}
                </div>
              </div>
            </div>

            {payments.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2 py-1.5 font-semibold">Receipt</th>
                      <th className="px-2 py-1.5 font-semibold">Date</th>
                      <th className="px-2 py-1.5 font-semibold">Type</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-2 py-1.5 font-mono-num">{p.receiptNo}</td>
                        <td className="px-2 py-1.5 font-mono-num text-slate-500">{p.date}</td>
                        <td className="px-2 py-1.5">{p.type}</td>
                        <td className="px-2 py-1.5 text-right font-mono-num font-semibold text-emerald-700">
                          {formatMoney(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">No fee payments recorded yet.</div>
            )}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">Attendance Breakdown</span>
            <span className="font-mono-num font-semibold text-slate-700">Today: {attendance.todayStatus}</span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10px] text-slate-500">Present</div>
              <div className="font-mono-num text-sm font-bold text-emerald-700">{attendance.present}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10px] text-slate-500">Absent</div>
              <div className="font-mono-num text-sm font-bold text-red-600">{attendance.absent}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10px] text-slate-500">Leave</div>
              <div className="font-mono-num text-sm font-bold text-amber-600">{attendance.leave}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10px] text-slate-500">Rate</div>
              <div className="font-mono-num text-sm font-bold text-slate-900">{attendance.pct}</div>
            </div>
          </div>

          {attendance.recent.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {attendance.recent.map((day, idx) => (
                <div key={idx} className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono-num text-[11px]">
                  <span className="text-slate-500">{day.date}</span> ·{' '}
                  <strong
                    className={
                      day.status === 'Present'
                        ? 'text-emerald-700'
                        : day.status === 'Absent'
                        ? 'text-red-600'
                        : 'text-amber-700'
                    }
                  >
                    {day.status}
                  </strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">No attendance marked yet.</div>
          )}
        </div>
      </div>

      {/* Admissions & Exam Results */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 text-xs font-bold text-slate-900">Admissions History ({admissions.length})</div>
          {admissions.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2 py-1.5 font-semibold">Class</th>
                    <th className="px-2 py-1.5 font-semibold">Year</th>
                    <th className="px-2 py-1.5 font-semibold">Date</th>
                    <th className="px-2 py-1.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {admissions.map((a) => (
                    <tr key={a.id}>
                      <td className="px-2 py-1.5 font-semibold text-slate-900">{a.className}</td>
                      <td className="px-2 py-1.5 font-mono-num">{a.year}</td>
                      <td className="px-2 py-1.5 font-mono-num text-slate-500">{a.date}</td>
                      <td className="px-2 py-1.5 font-semibold text-emerald-700">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">No admission records yet.</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 text-xs font-bold text-slate-900">Exam Results ({results.length})</div>
          {results.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2 py-1.5 font-semibold">Exam</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Marks</th>
                    <th className="px-2 py-1.5 text-right font-semibold">%</th>
                    <th className="px-2 py-1.5 font-semibold">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td className="px-2 py-1.5 font-medium text-slate-900">{r.examName}</td>
                      <td className="px-2 py-1.5 text-right font-mono-num">
                        {r.marks}/{r.totalMarks}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono-num">{r.pct}</td>
                      <td className={`px-2 py-1.5 font-bold ${r.grade === 'F' ? 'text-red-600' : 'text-emerald-700'}`}>
                        {r.grade}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">No exam results recorded yet.</div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ===== COMPLETE CLASS REPORT CARD (Ported 1:1 from HTML School Assistant) ===== */
const ClassReportAssistantCard: React.FC<{
  report: AssistantClassReport;
  onSelectStudent: (id: string) => void;
}> = ({ report, onSelectStudent }) => {
  return (
    <div
      data-testid={`assistant-class-report-${report.className}`}
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">{report.className} — Class Report</h3>
          <p className="text-xs text-slate-500">
            {report.examsCount} exam(s) scheduled · Click any student below to open their full Profile Card.
          </p>
        </div>
      </div>

      {/* Fee Summary + Saved Fee Structure Rates */}
      {report.feeTotals && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="text-xs font-bold text-slate-900">Class Fee Status</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-500">Total Fee</div>
                <div className="font-mono-num text-sm font-bold text-slate-900">
                  {formatMoney(report.feeTotals.total)}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white p-2.5">
                <div className="text-[10px] text-emerald-700">Collected</div>
                <div className="font-mono-num text-sm font-bold text-emerald-700">
                  {formatMoney(report.feeTotals.paid)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-500">Remaining</div>
                <div
                  className={`font-mono-num text-sm font-bold ${
                    report.feeTotals.due > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {formatMoney(report.feeTotals.due)}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="text-xs font-bold text-slate-900">Saved Fee Structure Rates</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {report.feeRates.map((rate) => (
                <div
                  key={rate.key}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                >
                  <span className="truncate text-slate-600 pr-2">{rate.label}</span>
                  <span className="font-mono-num font-bold text-slate-900">
                    {rate.amount !== null ? formatMoney(rate.amount) : '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Today's Attendance with Explicit Absent & Leave Name Lists */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-900">Today&apos;s Attendance ({report.todayAttendance.date})</span>
          <span className="font-mono-num text-slate-600">
            {report.todayAttendance.presentCount} Present · {report.todayAttendance.absentCount} Absent ·{' '}
            {report.todayAttendance.leaveCount} Leave · {report.todayAttendance.unmarkedCount} Unmarked
          </span>
        </div>
        {report.todayAttendance.absentNames.length > 0 && (
          <div className="text-xs text-red-700">
            <strong>Absent:</strong> {report.todayAttendance.absentNames.join(', ')}
          </div>
        )}
        {report.todayAttendance.leaveNames.length > 0 && (
          <div className="text-xs text-amber-800">
            <strong>On Leave:</strong> {report.todayAttendance.leaveNames.join(', ')}
          </div>
        )}
      </div>

      {/* Interactive Students Roster Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 font-semibold">Roll</th>
              <th className="px-3 py-2 font-semibold">Student</th>
              <th className="px-3 py-2 font-semibold">Guardian</th>
              <th className="px-3 py-2 text-right font-semibold">Attendance</th>
              {report.feeTotals && <th className="px-3 py-2 text-right font-semibold">Fee Due</th>}
              <th className="px-3 py-2 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.students.map((st) => (
              <tr
                key={st.id}
                onClick={() => onSelectStudent(st.id)}
                className="cursor-pointer hover:bg-blue-50/60"
              >
                <td className="px-3 py-2 font-mono-num text-slate-600">{st.rollNo}</td>
                <td className="px-3 py-2 font-bold text-blue-700 hover:underline">{st.name}</td>
                <td className="px-3 py-2 text-slate-600">{st.guardian}</td>
                <td className="px-3 py-2 text-right font-mono-num">{st.attendancePct}</td>
                {report.feeTotals && (
                  <td
                    className={`px-3 py-2 text-right font-mono-num font-semibold ${
                      (st.due || 0) > 0 ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {st.due !== null ? formatMoney(st.due) : '—'}
                  </td>
                )}
                <td className="px-3 py-2 font-medium text-slate-700">{st.status}</td>
              </tr>
            ))}
            {report.students.length === 0 && (
              <tr>
                <td colSpan={report.feeTotals ? 6 : 5} className="px-3 py-6 text-center text-slate-500">
                  No students enrolled in {report.className} yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
