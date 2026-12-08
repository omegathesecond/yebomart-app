import { useState, useRef, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  PaperAirplaneIcon,
  MicrophoneIcon,
  SparklesIcon,
  StopIcon,
  LightBulbIcon,
  BoltIcon,
  ExclamationTriangleIcon,
  SpeakerWaveIcon,
} from '@heroicons/react/24/outline';
import { Modal } from '@/components/ui/Modal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Toast } from '@/components/ui/Toast';
import { useToast } from '@/components/ui/useToast';
import { useAuthStore } from '@/stores/authStore';
import { useBillingStore } from '@/stores/billingStore';
import api, { INSUFFICIENT_CREDITS } from '@/api/client';
import { getSmartErrorResponse } from '@/utils/errorMessages';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  // True when this bubble represents a failure (server error, empty AI body,
  // network drop). Rendered as a visible error state — never as a normal reply
  // — so genuine failures are never mistaken for in-character answers.
  isError?: boolean;
  toolsUsed?: string[];
  reviewActions?: { label: string; to: string; state: unknown }[];
}

const QUICK_ACTIONS = [
  { label: 'What to restock', prompt: 'Check low stock and sales velocity. What should I restock for the next 7 days, in what quantities, and what will it cost?' },
  { label: 'Slow stock', prompt: 'Which inventory is tying up my cash? Check slow stock and tell me what to review.' },
  { label: 'Stock value', prompt: 'What is my inventory worth at cost and retail? Tell me if any costs are missing.' },
  { label: 'Supplier orders', prompt: 'What purchase orders are still waiting for stock to arrive? Check the received quantities.' },

  { label: 'Sales today', prompt: 'How are my sales doing today?' },
  { label: 'Low stock', prompt: 'Which products are running low on stock?' },
  { label: 'Tips', prompt: 'Give me some tips to improve my shop' },
  { label: 'Best sellers', prompt: 'What are my best selling products this week?' },
];

function QuestionExamples({onAsk,disabled}:{onAsk:(prompt:string)=>void;disabled:boolean}){
 return <div className="space-y-2">{QUICK_ACTIONS.map(action=><button type="button" key={action.label} disabled={disabled} onClick={()=>onAsk(action.prompt)} className="w-full min-h-12 border border-line-strong bg-cream hover:bg-wash text-left p-3 rounded-sharp transition-colors disabled:opacity-50 disabled:cursor-not-allowed"><span className="block text-sm font-semibold text-ink">{action.label}</span><span className="block text-sm text-body mt-1">{action.prompt}</span></button>)}</div>;
}

function ReplyText({ content }: { content: string }) {
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith('`') ? <span key={i} className="m">{part.slice(1, -1)}</span> : part);
  return <div className="space-y-2">{content.split('\n').map((line, i) =>
    /^#{1,6} /.test(line) ? <p className="font-semibold mt-3" key={i}>{inline(line.replace(/^#{1,6} /, ''))}</p> :
    line.trim() ? <p key={i}>{inline(line.replace(/^\* /, '• '))}</p> : null)}</div>;
}

export function AIChat() {
  const { shop } = useAuthStore();
  // Non-blocking feedback channel — replaces native alert() so the chat UI
  // never freezes. Failures stay loud (error toasts).
  const { toast, showToast, dismissToast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [searchParams] = useSearchParams();
  const [input, setInput] = useState(searchParams.get('ask') || '');
  const [tools, setTools] = useState<{ name: string; description: string }[]>([]);
  const [toolsError, setToolsError] = useState('');
  useEffect(() => {
    let active = true;
    api.request<{tools: {name: string; description: string}[]}>('/api/ai/tools').then(r => {
      if (!active) return;
      if (r.error || !r.data) setToolsError(r.error || 'Could not load business tools.');
      else setTools(r.data.tools);
    }).catch(() => { if (active) setToolsError('Could not load business tools.'); });
    return () => { active = false; };
  }, []);
  const [isLoading, setIsLoading] = useState(false);
  const [examplesOpen,setExamplesOpen]=useState(false);
  const [isListening, setIsListening] = useState(false);
  // Set when an AI call returns 402 INSUFFICIENT_CREDITS — surfaces an
  // actionable top-up CTA instead of a vague "something went wrong".
  const [outOfCredits, setOutOfCredits] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  useEffect(() => () => {
    recognitionRef.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);
  const readReply = (message: Message) => {
    if (!window.speechSynthesis) { showToast('Spoken replies are unavailable on this device.', 'error'); return; }
    window.speechSynthesis.cancel();
    if (speaking === message.id) { setSpeaking(null); return; }
    const utterance = new SpeechSynthesisUtterance(message.content.replace(/^#{1,6} /gm, '').replace(/\*\*|`/g, ''));
    utterance.lang = 'en-GB';
    utterance.onend = () => setSpeaking(null);
    utterance.onerror = (event) => {
      setSpeaking(null);
      if (event.error !== 'interrupted' && event.error !== 'canceled') showToast('Could not read this reply aloud. Check this device’s speech settings.', 'error');
    };
    setSpeaking(message.id);
    window.speechSynthesis.speak(utterance);
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Add welcome message on mount
  useEffect(() => {
    if (messages.length === 0 && shop) {
      setMessages([{
        id: 'welcome',
        role: 'assistant',
        content: `Hello! I'm ${shop.assistantName || 'Yebo'}, your shop assistant.\n\nI can help you with:\n• Checking sales and inventory\n• Restocking from recorded sales\n• Business insights\n• Product suggestions\n\nHow can I help you today?`,
        timestamp: new Date()
      }]);
    }
  }, [shop, messages.length]);

  const handleSend = async (text?: string) => {
    const messageText = text || input.trim();
    if (!messageText || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: messageText,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const { data, error, code, status } = await api.chat(messageText);

      let responseContent: string;
      const toolsUsed = data?.toolsUsed;
      let isError = false;
      if (error) {
        if (code === INSUFFICIENT_CREDITS || status === 402) {
          // Out of credits — flip the CTA on and refresh the shared balance so
          // the low-balance banner reflects reality too. Never silently fail.
          isError = true;
          setOutOfCredits(true);
          useBillingStore.getState().fetchBalance();
          responseContent =
            "You're out of credits, so I can't answer that just now. Top up your credits to keep chatting — tap “Top up credits” below.";
        } else {
          // Real backend/network failure: surface it honestly as an error
          // state. Never dress it up as a normal in-character reply.
          isError = true;
          responseContent = getSmartErrorResponse(error, {
            shopName: shop?.name,
            assistantName: shop?.assistantName
          });
        }
      } else if (data?.response || data?.message) {
        setOutOfCredits(false);
        responseContent = (data.response || data.message) as string;
      } else {
        // 2xx but no usable body — treat as a failure rather than fabricating
        // a fake "I understand…" reply that pretends the AI answered.
        isError = true;
        responseContent =
          "I didn't get a response from the AI service. Please try again in a moment.";
      }

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: responseContent,
        timestamp: new Date(),
        isError,
        toolsUsed,
        reviewActions: data?.reviewActions
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Network error';
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: getSmartErrorResponse(errorMessage, {
          shopName: shop?.name,
          assistantName: shop?.assistantName
        }),
        timestamp: new Date(),
        isError: true
      }]);
    } finally {
      setIsLoading(false);
      inputRef.current?.focus();
    }
  };

  const startVoiceInput = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      showToast('Voice input is not supported in your browser', 'error');
      return;
    }

    type Recognition = {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onstart: () => void;
      onend: () => void;
      onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: (event: { error: string }) => void;
      stop: () => void;
      abort: () => void;
      start: () => void;
    };
    const speechWindow = window as Window & {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    const recognition = new SpeechRecognition();
    recognitionRef.current?.abort();
    recognitionRef.current = recognition;
    
    recognition.lang = 'en-US';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setInput(transcript);
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error !== 'aborted') showToast(event.error === 'not-allowed' ? 'Microphone access was denied. Allow it in Chrome settings, then try again.' : 'Could not hear you. Check your microphone and connection, then try again.', 'error');
    };
    try { recognition.start(); }
    catch { setIsListening(false); showToast('Voice input could not start. Please try again.', 'error'); }
  };

  const formatTime = (date: Date) => {
    return new Intl.DateTimeFormat('en', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }).format(date);
  };

  return (
    <div className="h-[calc(100vh-140px)] md:h-[calc(100vh-100px)] flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        <div className="w-12 h-12 rounded-full bg-brand flex items-center justify-center">
          <SparklesIcon className="w-6 h-6 text-ink" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-ink">
            {shop?.assistantName || 'Yebo'} AI
          </h1>
          <p className="text-sm text-mute">Powered by Yebo AI · your business tools</p>
        </div>
        <Button type="button" variant="secondary" aria-label="Open example questions" aria-expanded={examplesOpen} aria-haspopup="dialog" className="shrink-0 xl:hidden" onClick={()=>setExamplesOpen(true)}><LightBulbIcon className="w-5 h-5"/>Examples</Button>
      </div>

      <details className="border border-line p-3 mb-3 shrink-0">
        <summary className="cursor-pointer text-sm font-medium min-h-8">{tools.length ? `${tools.length} YeboMart business tools` : 'Your business tools'} · inventory, sales & operations</summary>
        {toolsError && <p role="alert" className="text-bad text-sm mt-2">{toolsError}</p>}
        <p className="text-xs text-mute my-3">Tools read only this business and can prepare stock drafts for your review. Questions use your plan allowance first; Till includes 20 each month. Ask a question to choose the right records; stock changes, orders and payments stay in their existing review screens.</p>
        <div className="max-h-52 overflow-auto grid sm:grid-cols-2 gap-3">{tools.map(t => <div key={t.name}><p className="text-sm font-semibold capitalize">{t.name.replace('yebomart.', '').replaceAll('_', ' ')}</p><p className="text-xs text-mute mt-1">{t.description}</p></div>)}</div>
      </details>
      <div className="flex-1 min-h-0 grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      {/* Messages */}
      <Card className="flex-1 overflow-hidden flex flex-col">
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-sharp px-4 py-3 ${
                  message.role === 'user'
                    ? 'bg-brand text-ink'
                    : message.isError
                      ? 'bg-bad/10 border border-bad/30 text-bad'
                      : 'bg-shade/50 text-ink'
                }`}
              >
                {message.isError && (
                  <div className="flex items-center gap-1.5 mb-1 text-bad text-xs font-medium uppercase tracking-wide">
                    <ExclamationTriangleIcon className="w-4 h-4 shrink-0" />
                    <span>Couldn't get a reply</span>
                  </div>
                )}
                <ReplyText content={message.content} />
                {message.reviewActions?.map((action, n) => action.to === '/stock' && <Link key={n} className="btn btn-primary mt-3 min-h-11" to={action.to} state={action.state}>{action.label}</Link>)}
                {message.toolsUsed?.length ? <p className="text-xs text-mute mt-3">Checked: {message.toolsUsed.map(t => t.replace('yebomart.', '').replaceAll('_', ' ')).join(' · ')}</p> : null}
                {message.role === 'assistant' && message.id !== 'welcome' && !message.isError && <button type="button" className="flex items-center gap-2 text-xs underline min-h-11 mt-1" onClick={() => readReply(message)}>
                  <SpeakerWaveIcon className="w-4 h-4" />{speaking === message.id ? 'Stop reading' : 'Read aloud'}
                </button>}
                <p className={`text-xs mt-1 ${
                  message.role === 'user'
                    ? 'text-brick'
                    : message.isError
                      ? 'text-bad/70'
                      : 'text-mute'
                }`}>
                  {formatTime(message.timestamp)}
                </p>
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex justify-start">
              <div className="bg-shade/50 rounded-sharp px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 bg-brand rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <div className="w-2 h-2 bg-brand rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <div className="w-2 h-2 bg-brand rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Out-of-credits CTA — actionable deep link to billing, not a dead end */}
        {outOfCredits && (
          <div className="mx-4 mb-2 flex items-center gap-3 p-3 rounded-sharp bg-bad/10 border border-bad/30">
            <BoltIcon className="w-5 h-5 text-bad shrink-0" />
            <p className="text-sm text-bad flex-1">
              You’re out of credits. Top up to keep using your AI assistant.
            </p>
            <Link
              to="/billing"
              className="shrink-0 px-3 py-1.5 rounded-sharp bg-bad hover:bg-bad text-cream text-sm font-medium transition-colors"
            >
              Top up credits
            </Link>
          </div>
        )}

        {/* Input */}
        <div className="p-4 border-t border-line">
          <div className="flex items-center gap-2">
            <button
              aria-label={isListening ? 'Stop listening' : 'Ask by voice'}
              onClick={isListening ? () => recognitionRef.current?.stop() : startVoiceInput}
              className={`p-3 rounded-sharp transition-colors ${
                isListening 
                  ? 'bg-bad text-cream animate-pulse' 
                  : 'bg-shade hover:bg-shade text-body'
              }`}
            >
              {isListening ? (
                <StopIcon className="w-5 h-5" />
              ) : (
                <MicrophoneIcon className="w-5 h-5" />
              )}
            </button>
            
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Ask anything about your shop..."
              className="min-w-0 flex-1 px-4 py-3 bg-shade/50 border border-line-strong rounded-sharp text-ink placeholder-mist focus:outline-none focus:border-ink"
            />

            <Button
              aria-label="Send question"
              onClick={() => handleSend()}
              disabled={!input.trim() || isLoading}
              className="p-3"
            >
              <PaperAirplaneIcon className="w-5 h-5" />
            </Button>
          </div>
        </div>
      </Card>
      <aside aria-label="Example questions" className="hidden xl:flex min-h-0 flex-col border border-line bg-sand p-4 rounded-sharp"><h2 className="text-lg font-semibold text-ink mb-3">Example questions</h2><div className="min-h-0 overflow-y-auto overscroll-contain"><QuestionExamples disabled={isLoading} onAsk={prompt=>void handleSend(prompt)}/></div></aside>
      </div>
      <Modal isOpen={examplesOpen} onClose={()=>setExamplesOpen(false)} title="Example questions" placement="right" size="sm"><QuestionExamples disabled={isLoading} onAsk={prompt=>{setExamplesOpen(false);void handleSend(prompt);}}/></Modal>

      {/* Non-blocking feedback channel */}
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
