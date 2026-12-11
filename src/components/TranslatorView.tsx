import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Mic, 
  MicOff, 
  Volume2, 
  RotateCcw, 
  Settings, 
  ChevronDown, 
  Globe, 
  Wifi, 
  WifiOff,
  History,
  Languages,
  Info,
  ArrowLeft,
  Zap,
  Keyboard,
  Send
} from 'lucide-react';
import { translateText, generateSpeech } from '../lib/gemini';
import { cn } from '../lib/utils';
import { useToast } from './Toast';

// --- Creative Glossary ---
const CREATIVE_GLOSSARY = {
  ka: [
    { term: "კაკლის ხე", en: "Walnut wood", desc: "High-quality wood used for traditional carving" },
    { term: "მოჭიქვა", en: "Glazing", desc: "The process of applying a glass-like coating to ceramics" },
    { term: "ჭედვა", en: "Chasing/Repoussé", desc: "Metalworking technique for creating relief designs" },
    { term: "გამოწვა", en: "Firing", desc: "The process of heating clay in a kiln to harden it" },
    { term: "თიხა", en: "Clay", desc: "The raw material for pottery" },
    { term: "ნაქარგობა", en: "Embroidery", desc: "Traditional Georgian needlework" },
    { term: "ფერწერა", en: "Painting", desc: "Artistic painting" },
    { term: "ხარჩო", en: "Kharcho", desc: "Traditional Georgian soup (often discussed in workshops)" },
    { term: "მარანი", en: "Wine cellar", desc: "Place where qvevri are kept" },
    { term: "ქვევრი", en: "Qvevri", desc: "Large clay vessel for wine" },
    { term: "ჩუქურთმა", en: "Ornamental carving", desc: "Traditional Georgian decorative pattern" },
    { term: "ჭიქა", en: "Glass/Cup", desc: "Drinking vessel" },
    { term: "დაზგა", en: "Looms/Workbench", desc: "Creative workspace or tool" },
    { term: "ხელით ნაკეთი", en: "Handmade", desc: "Indicates skilled local production" }
  ]
};

const SYSTEM_INSTRUCTION = `
You are a high-performance translation engine specialized for face-to-face communication between local creative professionals and visitors. 
Your goal is to provide seamless, culturally accurate translations.

Grounded Creative Glossary:
${CREATIVE_GLOSSARY.ka.map(i => `- ${i.term} (${i.en}): ${i.desc}`).join('\n')}

Guidelines:
1. Detect the language and context (Visitor vs. Local).
2. If Source is Local (Georgian), translate to English.
3. If Source is Visitor (English), translate to Georgian.
4. Use the glossary terms whenever contextually appropriate.
5. Keep translations concise and conversational.
6. If the input is ambiguous, provide the most likely cultural interpretation.
7. CRITICAL: Return ONLY the translated text. Do not provide any explanations, meta-talk, or original text.
`;

interface LanguageOption {
  name: string;
  nativeName: string;
  bcp47: string;
  ttsLangCode: string;
}

export const SUPPORTED_LANGUAGES: { [key: string]: LanguageOption } = {
  'English': { name: 'English', nativeName: 'English', bcp47: 'en-US', ttsLangCode: 'en' },
  'Georgian': { name: 'Georgian', nativeName: 'ქართული', bcp47: 'ka-GE', ttsLangCode: 'ka' },
  'German': { name: 'German', nativeName: 'Deutsch', bcp47: 'de-DE', ttsLangCode: 'de' },
  'Spanish': { name: 'Spanish', nativeName: 'Español', bcp47: 'es-ES', ttsLangCode: 'es' },
  'French': { name: 'French', nativeName: 'Français', bcp47: 'fr-FR', ttsLangCode: 'fr' },
  'Italian': { name: 'Italian', nativeName: 'Italiano', bcp47: 'it-IT', ttsLangCode: 'it' },
  'Chinese': { name: 'Chinese', nativeName: '中文', bcp47: 'zh-CN', ttsLangCode: 'zh' },
  'Japanese': { name: 'Japanese', nativeName: '日本語', bcp47: 'ja-JP', ttsLangCode: 'ja' },
  'Turkish': { name: 'Turkish', nativeName: 'Türkçe', bcp47: 'tr-TR', ttsLangCode: 'tr' },
  'Ukrainian': { name: 'Ukrainian', nativeName: 'Українська', bcp47: 'uk-UA', ttsLangCode: 'uk' }
};

interface Message {
  id: string;
  text: string;
  translatedText: string;
  sender: 'top' | 'bottom'; // top is usually the tourist, bottom is the artisan
  timestamp: Date;
}

export interface TranslatorViewProps {
  onBack?: () => void;
  language?: 'en' | 'ka';
}

export const TranslatorView: React.FC<TranslatorViewProps> = ({ onBack, language }) => {
  let showToast: (msg: string, type?: any, duration?: number) => void;
  try {
    const toastContext = useToast();
    showToast = toastContext.showToast;
  } catch {
    showToast = (msg: string) => console.log('Toast:', msg);
  }

  const [activeSide, setActiveSide] = useState<'top' | 'bottom' | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(window.innerWidth > 1024);
  const [faceToFace, setFaceToFace] = useState(false); // Default to normal for individual use
  const [interimTranscript, setInterimTranscript] = useState('');
  
  // Speech synthesis state sync
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);

  // Robust state management
  const [status, setStatus] = useState<'idle' | 'starting' | 'recording' | 'stopping' | 'processing'>('idle');
  
  // Settings
  const [topLang, setTopLang] = useState('English');
  const [bottomLang, setBottomLang] = useState('Georgian');
  const [showTopDropdown, setShowTopDropdown] = useState(false);
  const [showBottomDropdown, setShowBottomDropdown] = useState(false);
  const [topInputText, setTopInputText] = useState('');
  const [bottomInputText, setBottomInputText] = useState('');
  const [showTopKeyboard, setShowTopKeyboard] = useState(false);
  const [showBottomKeyboard, setShowBottomKeyboard] = useState(false);
  
  const recognition = useRef<any>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const lastTranscript = useRef('');

  // Refs to avoid memory leaks / event listener rebuilds on status changes
  const statusRef = useRef(status);
  const startRecordingRef = useRef<any>(null);
  const stopRecordingRef = useRef<any>(null);
  const handleFinalTranscriptRef = useRef<any>(null);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    startRecordingRef.current = startRecording;
  });

  useEffect(() => {
    stopRecordingRef.current = stopRecording;
  });

  useEffect(() => {
    handleFinalTranscriptRef.current = handleFinalTranscript;
  });

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 1024);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    
    window.addEventListener('resize', handleResize);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Keyboard support for Desktop
    const handleKeyDown = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLInputElement || 
                      e.target instanceof HTMLTextAreaElement || 
                      (e.target instanceof HTMLElement && e.target.isContentEditable);
      if (isInput) return;

      if (e.code === 'Space' && statusRef.current === 'idle') {
        e.preventDefault();
        if (startRecordingRef.current) {
          startRecordingRef.current('bottom');
        }
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLInputElement || 
                      e.target instanceof HTMLTextAreaElement || 
                      (e.target instanceof HTMLElement && e.target.isContentEditable);
      if (isInput) return;

      if (e.code === 'Space') {
        if (stopRecordingRef.current) {
          stopRecordingRef.current();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  useEffect(() => {
    // Initialize Speech Recognition
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      recognition.current = new SpeechRecognition();
      recognition.current.continuous = true;
      recognition.current.interimResults = true;
      
      recognition.current.onstart = () => {
        setStatus('recording');
      };

      recognition.current.onresult = (event: any) => {
        const transcript = Array.from(event.results)
          .map((result: any) => result[0])
          .map((result: any) => result.transcript)
          .join('');
        
        lastTranscript.current = transcript;
        setInterimTranscript(transcript);
          
        if (event.results[0].isFinal) {
          // We don't call handleFinalTranscript here if continuous is true 
          // because we want to wait for manual stop for accuracy in translations
        }
      };

      recognition.current.onend = () => {
        if (lastTranscript.current.trim()) {
          if (handleFinalTranscriptRef.current) {
            handleFinalTranscriptRef.current(lastTranscript.current);
          }
        } else {
          setStatus('idle');
        }
        setInterimTranscript('');
      };

      recognition.current.onerror = (event: any) => {
        console.warn('Speech recognition warning:', event.error);
        if (event.error === 'not-allowed') {
          setPermissionError('Microphone access is blocked. This is common when running inside an iframe. Try opening the app in a new browser tab (via the icon at the top right) to grant microphone permission.');
        }
        setStatus('idle');
        setInterimTranscript('');
      };
    }

    return () => {
      if (recognition.current) {
        recognition.current.stop();
      }
      if (audioContext.current) {
        audioContext.current.close().catch(() => {});
        audioContext.current = null;
      }
    };
  }, []);

  const handleFinalTranscript = async (text: string) => {
    if (!text.trim() || !activeSide) {
      setStatus('idle');
      return;
    }
    
    const textToTranslate = text;
    lastTranscript.current = '';

    setStatus('processing');
    try {
      const sourceLangName = activeSide === 'top' ? topLang : bottomLang;
      const targetLangName = activeSide === 'top' ? bottomLang : topLang;
      const targetTtsCode = SUPPORTED_LANGUAGES[targetLangName]?.ttsLangCode || (activeSide === 'top' ? 'ka' : 'en');
      const sourceRole = activeSide === 'top' ? 'Visitor' : 'Creative';
      
      const dynamicInstruction = `
You are a high-performance translation engine specialized for face-to-face communication.
Your goal is to provide seamless, culturally accurate translations between ${topLang} and ${bottomLang}.

Grounded Creative Glossary (use terms when translating to/from Georgian/English as appropriate):
${CREATIVE_GLOSSARY.ka.map(i => `- ${i.term} (${i.en}): ${i.desc}`).join('\n')}

Guidelines:
1. Detect which language is being spoken (either ${topLang} or ${bottomLang}).
2. If the input is in ${sourceLangName}, translate it accurately to ${targetLangName}.
3. Keep translations concise, natural, and highly conversational.
4. If the input contains creative or artisanal terms (like woodworking, pottery, glazing, qvevri, carvings), translate them with high professional and cultural fidelity.
5. CRITICAL: Return ONLY the translated text. Do NOT provide any explanations, meta-talk, notes, or original text.
`;

      const translated = await translateText(textToTranslate, sourceRole, targetLangName, dynamicInstruction);
      
      const newMessage: Message = {
        id: Math.random().toString(36).substr(2, 9),
        text: textToTranslate,
        translatedText: translated,
        sender: activeSide,
        timestamp: new Date()
      };

      setMessages(prev => [newMessage, ...prev]);
      
      // Auto TTS
      playTTS(translated, targetTtsCode);
    } catch (error) {
      console.error('Translation error:', error);
    } finally {
      setStatus('idle');
      setActiveSide(null);
    }
  };

  const stopRecording = () => {
    if (status === 'starting' || status === 'recording') {
      setStatus('stopping');
      recognition.current?.stop();
      if (navigator.vibrate) navigator.vibrate(5);
    }
  };

  const startRecording = (side: 'top' | 'bottom') => {
    if (status !== 'idle') return;
    
    setPermissionError(null);
    setInterimTranscript('');
    lastTranscript.current = '';

    setActiveSide(side);
    setStatus('starting');
    
    if (recognition.current) {
      const activeLangKey = side === 'top' ? topLang : bottomLang;
      const bcpCode = SUPPORTED_LANGUAGES[activeLangKey]?.bcp47 || (side === 'top' ? 'en-US' : 'ka-GE');
      recognition.current.lang = bcpCode;
      try {
        recognition.current.start();
        if (navigator.vibrate) navigator.vibrate(10);
      } catch (e) {
        console.warn('Recognition start state notice:', e);
        setStatus('idle');
      }
    }
  };

  const stopSpeech = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.stop();
      } catch {}
      currentSourceRef.current = null;
    }
    setIsSpeaking(false);
    setSpeakingId(null);
  };

  const handleSpeechTrigger = (text: string, lang: string, messageId?: string) => {
    const targetId = messageId || 'active';
    if (isSpeaking && speakingId === targetId) {
      stopSpeech();
      return;
    }
    stopSpeech();
    playTTS(text, lang, targetId);
  };

  const playTTS = async (text: string, lang: string, messageId?: string) => {
    const targetId = messageId || 'active';
    const isKa = language === 'ka' || bottomLang === 'Georgian';

    const speakWithBrowserTTS = () => {
      // Step One: Browser Capability & Support Pre-check
      const isSpeechSynthesisSupported = 
        typeof window !== 'undefined' && 
        'speechSynthesis' in window && 
        'SpeechSynthesisUtterance' in window;

      if (!isSpeechSynthesisSupported) {
        setIsSpeaking(false);
        setSpeakingId(null);
        showToast(
          isKa 
            ? 'თქვენს ბრაუზერს ხმოვანი სინთეზის (Speech Synthesis) მხარდაჭერა არ აქვს.'
            : 'Speech synthesis is not supported by your browser.',
          'warning',
          5000
        );
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        const bcp = Object.values(SUPPORTED_LANGUAGES).find(l => l.ttsLangCode === lang)?.bcp47 || 'en-US';
        utterance.lang = bcp;

        // Step Three: Active Playback State Sync
        utterance.onstart = () => {
          setIsSpeaking(true);
          setSpeakingId(targetId);
        };

        utterance.onend = () => {
          setIsSpeaking(false);
          setSpeakingId(null);
        };

        // Step Two: Permission & Error Listener Handling
        utterance.onerror = (event: any) => {
          console.warn('SpeechSynthesisUtterance error:', event);
          setIsSpeaking(false);
          setSpeakingId(null);

          // Step Four: Fallback Toast Notification
          showToast(
            isKa 
              ? 'ხმოვანი სიგნალის დაკვრა დაბლოკილია. გთხოვთ შეამოწმოთ ბრაუზერის აუდიო ნებართვები.'
              : 'Audio playback was blocked or failed. Please check your browser speech & audio permissions.',
            'warning',
            5000
          );
        };

        (utterance as any).onblocked = () => {
          setIsSpeaking(false);
          setSpeakingId(null);
          showToast(
            isKa
              ? 'ხმოვანი სინთეზი დაბლოკილია ბრაუზერის მიერ.'
              : 'Speech synthesis is blocked by browser policies.',
            'warning',
            5000
          );
        };

        window.speechSynthesis.speak(utterance);
      } catch (err) {
        console.error('Browser TTS error:', err);
        setIsSpeaking(false);
        setSpeakingId(null);
        showToast(
          isKa 
            ? 'ხმოვანი სიგნალის დაკვრა დაბლოკილია. გთხოვთ შეამოწმოთ ბრაუზერის აუდიო ნებართვები.'
            : 'Audio playback was blocked or failed. Please check your browser speech & audio permissions.',
          'warning',
          5000
        );
      }
    };

    try {
      setIsSpeaking(true);
      setSpeakingId(targetId);

      const langName = Object.values(SUPPORTED_LANGUAGES).find(l => l.ttsLangCode === lang)?.name || 'English';
      const prompt = `Say in ${langName}: ${text}`;
      const voiceName = lang === 'ka' ? 'Kore' : 'Zephyr';

      const base64Audio = await generateSpeech(prompt, voiceName);
      if (base64Audio) {
        const binaryString = atob(base64Audio);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        if (!audioContext.current) {
          const AudioContextClass = (window as any).AudioContext || (window as any).webkitAudioContext;
          audioContext.current = new AudioContextClass({ sampleRate: 24000 });
        }

        const context = audioContext.current;
        if (context) {
          if (context.state === 'suspended') {
            await context.resume();
          }

          const length = Math.floor(bytes.byteLength / 2);
          const float32Data = new Float32Array(length);
          const dataView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          for (let i = 0; i < length; i++) {
            const int16Val = dataView.getInt16(i * 2, true);
            float32Data[i] = int16Val / 32768.0;
          }

          const audioBuffer = context.createBuffer(1, float32Data.length, 24000);
          audioBuffer.getChannelData(0).set(float32Data);

          const source = context.createBufferSource();
          currentSourceRef.current = source;
          source.buffer = audioBuffer;
          source.connect(context.destination);

          source.onended = () => {
            currentSourceRef.current = null;
            setIsSpeaking(false);
            setSpeakingId(null);
            if (audioContext.current && audioContext.current.state === 'running') {
              audioContext.current.suspend().catch(() => {});
            }
          };

          source.start();
          return;
        }
      }
      speakWithBrowserTTS();
    } catch (error) {
      console.warn('Gemini TTS error/unavailable, falling back to browser Speech Synthesis:', error);
      speakWithBrowserTTS();
    }
  };

  return (
    <div className="fixed inset-0 bg-proton-bg text-proton-text flex flex-col lg:flex-row font-sans overflow-hidden">
      {/* Global Back Button */}
      {onBack && (
        <button 
          onClick={onBack}
          className="fixed top-6 left-6 z-[100] p-3 rounded-2xl bg-black/40 border border-white/10 text-white/70 hover:bg-white/10 hover:text-white transition-all backdrop-blur-md shadow-2xl"
        >
          <ArrowLeft size={20} />
        </button>
      )}

      {/* Top Section - Tourist */}
      <motion.div 
        className={cn(
          "flex-1 relative flex flex-col p-6 lg:p-12 transition-all duration-500",
          activeSide === 'top' ? "bg-blue-600/10 shadow-[inset_0_0_100px_rgba(37,99,235,0.1)]" : "bg-transparent",
          !isDesktop && faceToFace && "rotate-180"
        )}
      >
        <div className="flex justify-between items-center mb-4 lg:mb-8">
          <div className={cn("flex items-center gap-3 transition-all duration-300", onBack && "pl-14 lg:pl-16")}>
            <div className="relative">
              <button 
                onClick={() => {
                  setShowTopDropdown(!showTopDropdown);
                  setShowBottomDropdown(false);
                }}
                className="px-4 py-1.5 rounded-full bg-blue-500/20 hover:bg-blue-500/30 flex items-center gap-2 border border-blue-500/30 text-blue-400 transition-all cursor-pointer"
              >
                <Globe size={14} />
                <span className="text-[10px] font-black uppercase tracking-[0.2em]">{topLang}</span>
                <ChevronDown size={10} className={cn("transition-transform duration-200", showTopDropdown && "rotate-180")} />
              </button>
              
              <AnimatePresence>
                {showTopDropdown && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowTopDropdown(false)} />
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute left-0 mt-2 w-48 bg-zinc-950 border border-zinc-900 rounded-2xl p-2 shadow-2xl z-50 max-h-64 overflow-y-auto scrollbar-none text-left"
                    >
                      {Object.keys(SUPPORTED_LANGUAGES).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setTopLang(key);
                            setShowTopDropdown(false);
                          }}
                          className={cn(
                            "w-full text-left px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all block",
                            topLang === key 
                              ? "bg-blue-500 text-black" 
                              : "text-zinc-400 hover:bg-white/5 hover:text-white"
                          )}
                        >
                          <span className="block text-[10px]">{key}</span>
                          <span className="block text-[8px] opacity-70 font-medium normal-case">{SUPPORTED_LANGUAGES[key].nativeName}</span>
                        </button>
                      ))}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!isDesktop && (
              <button 
                onClick={() => setFaceToFace(!faceToFace)}
                className={cn(
                  "px-3 py-2 rounded-xl border transition-all flex items-center gap-2",
                  faceToFace ? "bg-blue-500/20 border-blue-500/30 text-blue-400" : "bg-white/5 border-white/10 text-white/30"
                )}
              >
                <RotateCcw size={16} className={cn(faceToFace && "rotate-180")} />
                <span className="text-[9px] font-black uppercase tracking-widest hidden xs:inline">
                  {faceToFace ? "Face-to-Face" : "Selfie mode"}
                </span>
              </button>
            )}
            <button className="w-10 h-10 rounded-full border border-white/10 text-white/40 hover:bg-white/5 transition-all flex items-center justify-center">
              <Settings size={18} />
            </button>
          </div>
        </div>

          <div className="flex-1 flex flex-col items-center justify-center text-center space-y-6 lg:space-y-10 max-w-2xl mx-auto">
            <AnimatePresence mode="wait">
              {(status === 'recording' || status === 'starting') && activeSide === 'top' && interimTranscript ? (
                <motion.div 
                  key="interim-top"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="space-y-4"
                >
                  <p className="text-2xl md:text-4xl font-bold text-blue-400/60 animate-pulse italic">
                    "{interimTranscript}..."
                  </p>
                </motion.div>
              ) : messages.length > 0 && messages[0].sender === 'bottom' ? (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="space-y-6 flex flex-col items-center"
                >
                  <p className="text-3xl md:text-5xl lg:text-7xl font-black tracking-tighter leading-[1.1] text-blue-50">
                    {messages[0].translatedText}
                  </p>
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-px w-12 bg-blue-500/30" />
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <p className="text-sm md:text-base text-white/40 font-medium font-mono uppercase tracking-widest leading-relaxed">
                        {messages[0].text}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const ttsCode = SUPPORTED_LANGUAGES[topLang]?.ttsLangCode || 'en';
                          handleSpeechTrigger(messages[0].translatedText, ttsCode, messages[0].id);
                        }}
                        className={cn(
                          "px-3 py-1.5 rounded-full border transition-all cursor-pointer flex items-center gap-2 text-xs font-bold",
                          isSpeaking && speakingId === messages[0].id
                            ? "bg-blue-500 border-blue-400 text-white animate-pulse shadow-[0_0_15px_rgba(59,130,246,0.5)] scale-105"
                            : "bg-blue-500/10 border-blue-500/20 text-blue-400 hover:bg-blue-500/20"
                        )}
                        title={language === 'ka' ? 'თარგმანის გახმოვანება (ხმოვანი სინთეზი)' : 'Read translation aloud (Speech Synthesis)'}
                        aria-label={language === 'ka' ? 'აუდიო თარგმანის მოსმენა' : 'Play audio translation'}
                      >
                        <Volume2 size={15} className={cn(isSpeaking && speakingId === messages[0].id && "animate-bounce")} />
                        <span className="text-[10px] font-black uppercase tracking-wider">
                          {isSpeaking && speakingId === messages[0].id ? 'Playing...' : 'Listen'}
                        </span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.3 }}
                  className="flex flex-col items-center gap-4"
                >
                  <p className="text-xl lg:text-3xl font-black uppercase tracking-[0.3em] font-mono">
                    {status === 'processing' ? 'Thinking...' : 'Ready for Input'}
                  </p>
                  <div className="flex gap-1">
                    {[1, 2, 3].map(i => (
                      <div 
                        key={i} 
                        className={cn(
                          "w-1.5 h-1.5 rounded-full animate-pulse",
                          status === 'processing' ? "bg-amber-500" : "bg-blue-500"
                        )} 
                        style={{ animationDelay: `${i * 0.2}s` }} 
                      />
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="mt-8 lg:mt-auto flex flex-col items-center gap-4 pb-4 lg:pb-12 w-full max-w-md mx-auto">
            <div className="flex items-center gap-4">
              <button 
                onPointerDown={(e) => {
                  e.preventDefault();
                  startRecording('top');
                }}
                onPointerUp={(e) => {
                  e.preventDefault();
                  stopRecording();
                }}
                onPointerCancel={(e) => {
                  e.preventDefault();
                  stopRecording();
                }}
                disabled={status === 'processing'}
                style={{ touchAction: 'none' }}
                className={cn(
                  "w-20 h-20 lg:w-24 lg:h-24 rounded-[30px] flex items-center justify-center transition-all duration-700 relative group border-[3px]",
                  activeSide === 'top' && (status === 'recording' || status === 'starting') 
                    ? "bg-red-500 border-red-500/40 scale-110 shadow-[0_0_60px_rgba(239,68,68,0.4)]" 
                    : "bg-blue-600 border-blue-600/30 hover:bg-blue-500 hover:rotate-12 active:scale-90"
                )}
              >
                <AnimatePresence mode="wait">
                  {activeSide === 'top' && (status === 'starting' || status === 'recording') ? (
                    <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
                      <MicOff size={isDesktop ? 36 : 28} />
                    </motion.div>
                  ) : (
                    <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
                      <Mic size={isDesktop ? 36 : 28} />
                    </motion.div>
                  )}
                </AnimatePresence>
                {activeSide === 'top' && (status === 'recording' || status === 'starting') && (
                  <>
                    <div className="absolute inset-[-12px] border-2 border-red-500 rounded-[38px] animate-ping opacity-40" />
                    <div className="absolute inset-[-24px] border border-red-500/30 rounded-[44px] animate-pulse opacity-20" />
                  </>
                )}
              </button>
              
              <button
                type="button"
                onClick={() => setShowTopKeyboard(!showTopKeyboard)}
                className={cn(
                  "w-12 h-12 rounded-2xl border flex items-center justify-center transition-all cursor-pointer",
                  showTopKeyboard ? "bg-blue-500/20 border-blue-500/40 text-blue-400" : "bg-white/5 border-white/10 text-white/40 hover:bg-white/10"
                )}
                title={language === 'ka' ? 'ტექსტის აკრეფა' : 'Type instead'}
              >
                <Keyboard size={18} />
              </button>
            </div>

            <AnimatePresence>
              {showTopKeyboard && (
                <motion.form 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (topInputText.trim()) {
                      setActiveSide('top');
                      handleFinalTranscript(topInputText);
                      setTopInputText('');
                    }
                  }}
                  className="w-full flex gap-2 px-4"
                >
                  <input
                    type="text"
                    value={topInputText}
                    onChange={(e) => setTopInputText(e.target.value)}
                    placeholder={language === 'ka' ? 'ჩაწერეთ ტექსტი...' : `Type in ${topLang}...`}
                    className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-all placeholder-white/30"
                  />
                  <button
                    type="submit"
                    disabled={!topInputText.trim() || status === 'processing'}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    <Send size={14} />
                  </button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
      </motion.div>

      {/* Center Divider / Controls */}
      <div className={cn(
        "relative z-20 flex items-center justify-center",
        isDesktop ? "w-px h-full" : "h-px w-full"
      )}>
        <div className={cn(
          "bg-white/10",
          isDesktop ? "w-full h-3/4" : "h-full w-3/4"
        )} />
        
        <div className={cn(
          "absolute flex gap-4",
          isDesktop ? "flex-col" : "flex-row"
        )}>
          <div className={cn(
            "px-5 py-2 rounded-2xl text-[9px] font-black uppercase tracking-[0.25em] flex items-center gap-3 border bg-proton-card shadow-2xl transition-all",
            isOnline ? "text-cyan-400 border-cyan-500/30" : "text-amber-400 border-amber-500/30"
          )}>
            {isOnline ? <Zap size={14} className="fill-current animate-pulse text-cyan-400" /> : <WifiOff size={14} />}
            <span className={isDesktop ? "hidden" : "inline text-center"}>{isOnline ? "io.net GPU CLUSTER L-V3" : "Offline Mode"}</span>
          </div>
          
          {status === 'processing' && (
             <div className="px-5 py-2 rounded-2xl text-[9px] font-black uppercase tracking-[0.25em] flex items-center gap-3 border bg-blue-600/20 text-blue-400 border-blue-500/30 shadow-2xl">
               <RotateCcw size={14} className="animate-spin" />
               <span className={isDesktop ? "hidden" : "inline text-center"}>Processing</span>
             </div>
          )}
        </div>
      </div>

      {/* Bottom Section - Local/Creative */}
      <motion.div 
        className={cn(
          "flex-1 relative flex flex-col p-6 lg:p-12 transition-all duration-500",
          activeSide === 'bottom' ? "bg-amber-600/10 shadow-[inset_0_0_100px_rgba(217,119,6,0.1)]" : "bg-transparent"
        )}
      >
        <div className="flex justify-between items-center mb-4 lg:mb-8">
          <div className="flex items-center gap-3">
            <div className="relative">
              <button 
                onClick={() => {
                  setShowBottomDropdown(!showBottomDropdown);
                  setShowTopDropdown(false);
                }}
                className="px-4 py-1.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 flex items-center gap-2 border border-amber-500/30 text-amber-400 transition-all cursor-pointer"
              >
                <Languages size={14} />
                <span className="text-[10px] font-black uppercase tracking-[0.2em]">{bottomLang}</span>
                <ChevronDown size={10} className={cn("transition-transform duration-200", showBottomDropdown && "rotate-180")} />
              </button>
              
              <AnimatePresence>
                {showBottomDropdown && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowBottomDropdown(false)} />
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute left-0 mt-2 w-48 bg-zinc-950 border border-zinc-900 rounded-2xl p-2 shadow-2xl z-50 max-h-64 overflow-y-auto scrollbar-none text-left"
                    >
                      {Object.keys(SUPPORTED_LANGUAGES).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setBottomLang(key);
                            setShowBottomDropdown(false);
                          }}
                          className={cn(
                            "w-full text-left px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all block",
                            bottomLang === key 
                              ? "bg-amber-500 text-black" 
                              : "text-zinc-400 hover:bg-white/5 hover:text-white"
                          )}
                        >
                          <span className="block text-[10px]">{key}</span>
                          <span className="block text-[8px] opacity-70 font-medium normal-case">{SUPPORTED_LANGUAGES[key].nativeName}</span>
                        </button>
                      ))}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
          <button 
            onClick={() => setShowHistory(true)}
            className="w-10 h-10 rounded-full border border-white/10 text-white/40 hover:bg-white/5 transition-all flex items-center justify-center cursor-pointer"
            title={language === 'ka' ? 'თარგმანების ისტორია' : 'Translation History'}
          >
             <History size={18} />
          </button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-6 lg:space-y-10 max-w-2xl mx-auto">
           <AnimatePresence mode="wait">
            {(status === 'recording' || status === 'starting') && activeSide === 'bottom' && interimTranscript ? (
              <motion.div 
                key="interim-bottom"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="space-y-4"
              >
                <p className="text-2xl md:text-4xl font-bold text-amber-400/60 animate-pulse italic">
                   "{interimTranscript}..."
                </p>
              </motion.div>
            ) : messages.length > 0 && messages[0].sender === 'top' ? (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="space-y-6 flex flex-col items-center"
              >
                <p className="text-3xl md:text-5xl lg:text-7xl font-black tracking-tighter leading-[1.1] text-amber-50">
                  {messages[0].translatedText}
                </p>
                <div className="flex flex-col items-center gap-3">
                   <div className="h-px w-12 bg-amber-500/30" />
                   <div className="flex flex-wrap items-center justify-center gap-3">
                     <p className="text-sm md:text-base text-white/40 font-medium font-mono uppercase tracking-widest leading-relaxed">
                      {messages[0].text}
                     </p>
                     <button
                        type="button"
                        onClick={() => {
                          const ttsCode = SUPPORTED_LANGUAGES[bottomLang]?.ttsLangCode || 'ka';
                          handleSpeechTrigger(messages[0].translatedText, ttsCode, messages[0].id);
                        }}
                        className={cn(
                          "px-3 py-1.5 rounded-full border transition-all cursor-pointer flex items-center gap-2 text-xs font-bold",
                          isSpeaking && speakingId === messages[0].id
                            ? "bg-amber-500 border-amber-400 text-black font-bold animate-pulse shadow-[0_0_15px_rgba(245,158,11,0.5)] scale-105"
                            : "bg-amber-500/10 border-amber-500/20 text-amber-400 hover:bg-amber-500/20"
                        )}
                        title={language === 'ka' ? 'თარგმანის გახმოვანება (ხმოვანი სინთეზი)' : 'Read translation aloud (Speech Synthesis)'}
                        aria-label={language === 'ka' ? 'აუდიო თარგმანის მოსმენა' : 'Play audio translation'}
                      >
                        <Volume2 size={15} className={cn(isSpeaking && speakingId === messages[0].id && "animate-bounce")} />
                        <span className="text-[10px] font-black uppercase tracking-wider">
                          {isSpeaking && speakingId === messages[0].id ? 'მოსმენა...' : 'მოსმენა'}
                        </span>
                      </button>
                   </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.3 }}
                className="flex flex-col items-center gap-4"
              >
                <p className="text-xl lg:text-3xl font-black uppercase tracking-[0.3em] font-sans">
                  {status === 'processing' ? 'მუშავდება...' : 'მზად არის'}
                </p>
                <div className="flex gap-1">
                   {[1, 2, 3].map(i => <div key={i} className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" style={{ animationDelay: `${i * 0.2}s` }} />)}
                </div>
              </motion.div>
            )}
           </AnimatePresence>
        </div>

        <div className="mt-8 lg:mt-auto flex flex-col items-center justify-center pb-4 lg:pb-12 space-y-4 w-full max-w-md mx-auto">
          <div className="flex items-center gap-4">
            <button 
              onPointerDown={(e) => {
                e.preventDefault();
                startRecording('bottom');
              }}
              onPointerUp={(e) => {
                e.preventDefault();
                stopRecording();
              }}
              onPointerCancel={(e) => {
                e.preventDefault();
                stopRecording();
              }}
              disabled={status === 'processing'}
              style={{ touchAction: 'none' }}
              className={cn(
                "w-20 h-20 lg:w-24 lg:h-24 rounded-[30px] flex items-center justify-center transition-all duration-700 relative group border-[3px]",
                activeSide === 'bottom' && (status === 'recording' || status === 'starting') 
                  ? "bg-red-500 border-red-500/40 scale-110 shadow-[0_0_60px_rgba(239,68,68,0.4)]" 
                  : "bg-amber-600 border-amber-600/30 hover:bg-amber-500 hover:-rotate-12 active:scale-90"
              )}
            >
              <AnimatePresence mode="wait">
                {activeSide === 'bottom' && (status === 'starting' || status === 'recording') ? (
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
                    <MicOff size={isDesktop ? 36 : 28} />
                  </motion.div>
                ) : (
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
                    <Mic size={isDesktop ? 36 : 28} />
                  </motion.div>
                )}
              </AnimatePresence>
              {activeSide === 'bottom' && (status === 'recording' || status === 'starting') && (
                <>
                  <div className="absolute inset-[-12px] border-2 border-red-500 rounded-[38px] animate-ping opacity-40" />
                  <div className="absolute inset-[-24px] border border-red-500/30 rounded-[44px] animate-pulse opacity-20" />
                </>
              )}
            </button>
            
            <button
              type="button"
              onClick={() => setShowBottomKeyboard(!showBottomKeyboard)}
              className={cn(
                "w-12 h-12 rounded-2xl border flex items-center justify-center transition-all cursor-pointer",
                showBottomKeyboard ? "bg-amber-500/20 border-amber-500/40 text-amber-400" : "bg-white/5 border-white/10 text-white/40 hover:bg-white/10"
              )}
              title={language === 'ka' ? 'ტექსტის აკრეფა' : 'Type instead'}
            >
              <Keyboard size={18} />
            </button>
          </div>

          <AnimatePresence>
            {showBottomKeyboard && (
              <motion.form 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (bottomInputText.trim()) {
                    setActiveSide('bottom');
                    handleFinalTranscript(bottomInputText);
                    setBottomInputText('');
                  }
                }}
                className="w-full flex gap-2 px-4"
              >
                <input
                  type="text"
                  value={bottomInputText}
                  onChange={(e) => setBottomInputText(e.target.value)}
                  placeholder={language === 'ka' ? 'ჩაწერეთ ტექსტი...' : `Type in ${bottomLang}...`}
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-amber-500/50 transition-all placeholder-white/30"
                />
                <button
                  type="submit"
                  disabled={!bottomInputText.trim() || status === 'processing'}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                >
                  <Send size={14} />
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {isDesktop && status === 'idle' && !showBottomKeyboard && (
            <div className="text-[10px] font-bold text-white/30 uppercase tracking-widest flex items-center gap-2">
               <span className="px-2 py-0.5 rounded border border-white/10 bg-white/5">SPACE</span>
               {language === 'ka' ? 'სასაუბროდ' : 'to Speak'}
            </div>
          )}
        </div>
      </motion.div>

      {/* Global Overlays */}
      <AnimatePresence>
        {permissionError && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-10 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm px-6"
          >
            <div className="bg-red-500 border border-white/20 p-4 rounded-3xl flex items-start gap-4 shadow-[0_20px_50px_rgba(239,68,68,0.3)] backdrop-blur-xl">
               <div className="bg-white/20 p-2 rounded-xl">
                 <Info size={20} className="text-white" />
               </div>
               <div className="flex-1">
                  <p className="text-[11px] font-black uppercase tracking-widest mb-1">{language === 'ka' ? 'წვდომა უარყოფილია' : 'Access Denied'}</p>
                  <p className="text-xs font-medium text-white/90 leading-relaxed">{permissionError}</p>
               </div>
            </div>
          </motion.div>
        )}

        {showHistory && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-lg bg-zinc-950 border border-zinc-800 rounded-3xl p-6 space-y-4 max-h-[80vh] flex flex-col shadow-2xl"
            >
              <div className="flex justify-between items-center border-b border-zinc-800 pb-4">
                <div className="flex items-center gap-2 text-amber-400 font-bold">
                  <History size={20} />
                  <h3 className="text-lg font-extrabold uppercase tracking-wide">
                    {language === 'ka' ? 'თარგმანების ისტორია' : 'Translation History'}
                  </h3>
                </div>
                <button
                  onClick={() => setShowHistory(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 font-bold text-sm cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                {messages.length === 0 ? (
                  <div className="text-center py-10 text-zinc-500 font-mono text-sm">
                    {language === 'ka' ? 'ისტორია ცარიელია' : 'No translation history yet.'}
                  </div>
                ) : (
                  messages.map((msg) => {
                    const targetLangName = msg.sender === 'top' ? bottomLang : topLang;
                    const targetTtsCode = SUPPORTED_LANGUAGES[targetLangName]?.ttsLangCode || 'en';
                    const isItemSpeaking = isSpeaking && speakingId === msg.id;

                    return (
                      <div
                        key={msg.id}
                        className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-2 relative group"
                      >
                        <div className="flex justify-between items-center text-[10px] font-mono text-zinc-400">
                          <span className="uppercase font-bold tracking-wider text-amber-400">
                            {msg.sender === 'top' ? topLang : bottomLang} → {targetLangName}
                          </span>
                          <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>

                        <p className="text-xs text-zinc-400 italic">"{msg.text}"</p>
                        
                        <div className="flex items-center justify-between gap-3 pt-1 border-t border-zinc-800/60">
                          <p className="text-sm font-bold text-white leading-relaxed">
                            {msg.translatedText}
                          </p>
                          <button
                            type="button"
                            onClick={() => handleSpeechTrigger(msg.translatedText, targetTtsCode, msg.id)}
                            className={cn(
                              "p-2 rounded-xl border transition-all shrink-0 flex items-center gap-1.5 cursor-pointer",
                              isItemSpeaking
                                ? "bg-amber-500 text-black border-amber-400 animate-pulse font-bold"
                                : "bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white"
                            )}
                            title={language === 'ka' ? 'ხმამაღლა წაკითხვა' : 'Read aloud'}
                          >
                            <Volume2 size={16} className={cn(isItemSpeaking && "animate-bounce")} />
                            <span className="text-[10px] uppercase font-mono">
                              {isItemSpeaking ? (language === 'ka' ? 'გაჩერება' : 'Stop') : (language === 'ka' ? 'მოსმენა' : 'Play')}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="fixed bottom-6 right-6 z-30 flex flex-col gap-4">
        <button className="w-12 h-12 rounded-2xl bg-proton-card border border-white/10 flex items-center justify-center hover:bg-white/10 transition-all group shadow-2xl">
          <Info size={22} className="text-white/40 group-hover:text-white" />
        </button>
      </div>
    </div>
  );
};

export default TranslatorView;
