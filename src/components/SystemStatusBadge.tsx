import React, { useState, useRef, useEffect } from 'react';
import { SystemHealthStatus } from '../hooks/useSystemHealth';
import { WifiOff, AlertTriangle, CheckCircle2, Clock, Zap, Activity } from 'lucide-react';
import { cn } from '../lib/utils';

export interface SystemStatusBadgeProps {
  status: SystemHealthStatus;
  latency?: number | null;
  lastChecked?: number | null;
  language?: 'en' | 'ka';
  onClick?: () => void;
  className?: string;
}

export const SystemStatusBadge: React.FC<SystemStatusBadgeProps> = ({
  status,
  latency,
  lastChecked,
  language = 'en',
  onClick,
  className
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsOpen(!isOpen);
    if (onClick) onClick();
  };

  const formattedTime = lastChecked 
    ? new Date(lastChecked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : null;

  return (
    <div className={cn("relative inline-flex items-center", className)} ref={popoverRef}>
      <button
        type="button"
        onClick={handleToggle}
        className={cn(
          "inline-flex items-center gap-1.5 px-2 py-1 rounded-full transition-all duration-200 cursor-pointer text-xs font-medium",
          status === 'optimal' && "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20",
          status === 'degraded' && "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30",
          status === 'offline' && "bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30"
        )}
        aria-label={language === 'ka' ? 'კავშირის სტატუსი' : 'Connection Status'}
      >
        {status === 'optimal' && (
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
        )}
        {status === 'degraded' && (
          <>
            <AlertTriangle size={12} className="shrink-0 text-amber-400" />
            <span className="text-[11px] font-bold tracking-tight">
              {language === 'ka' ? 'შეფერხება' : 'Slow'}
            </span>
          </>
        )}
        {status === 'offline' && (
          <>
            <WifiOff size={12} className="shrink-0 text-rose-400" />
            <span className="text-[11px] font-bold tracking-tight">
              {language === 'ka' ? 'ოფლაინ' : 'Offline'}
            </span>
          </>
        )}
      </button>

      {/* Details Popover */}
      {isOpen && (
        <div className="absolute left-0 lg:left-auto lg:right-0 top-full mt-2 w-72 max-w-[90vw] bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl p-4 z-50 text-left space-y-3 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-2 border-b border-white/10">
            <span className="text-xs font-extrabold uppercase tracking-widest text-white flex items-center gap-1.5">
              <Activity size={13} className="text-purple-400" />
              {language === 'ka' ? 'კავშირის მონიტორინგი' : 'Connection Health'}
            </span>
            <span className={cn(
              "text-[10px] font-mono font-bold px-2 py-0.5 rounded-full uppercase",
              status === 'optimal' && "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30",
              status === 'degraded' && "bg-amber-500/20 text-amber-300 border border-amber-500/30",
              status === 'offline' && "bg-rose-500/20 text-rose-400 border border-rose-500/30"
            )}>
              {status === 'optimal' ? (language === 'ka' ? 'ოპტიმალური' : 'Optimal') : status === 'degraded' ? (language === 'ka' ? 'შეფერხება' : 'Degraded') : (language === 'ka' ? 'ოფლაინ' : 'Offline')}
            </span>
          </div>

          <div className="space-y-2 text-xs font-mono text-gray-300">
            <div className="flex justify-between items-center bg-white/5 p-2 rounded-xl border border-white/5">
              <span className="text-proton-muted flex items-center gap-1.5 font-sans">
                <Zap size={12} className="text-amber-400" />
                {language === 'ka' ? 'სერვერის პასუხის დრო:' : 'Server Response Time:'}
              </span>
              <span className="font-bold text-white">
                {latency !== null && latency !== undefined ? `${latency} ms` : (language === 'ka' ? 'არ იზომება' : 'N/A')}
              </span>
            </div>

            {formattedTime && (
              <div className="flex justify-between items-center bg-white/5 p-2 rounded-xl border border-white/5">
                <span className="text-proton-muted flex items-center gap-1.5 font-sans">
                  <Clock size={12} className="text-purple-400" />
                  {language === 'ka' ? 'ბოლო შემოწმება:' : 'Last Checked:'}
                </span>
                <span className="font-bold text-gray-200">
                  {formattedTime}
                </span>
              </div>
            )}
          </div>

          <p className="text-[10px] text-proton-muted leading-relaxed font-sans bg-black/40 p-2.5 rounded-xl border border-white/5">
            {language === 'ka'
              ? 'ℹ️ ინდიკატორი ზომავს ღრუბლოვან სერვერთან კავშირისა და პასუხის დროს და არა ინტერნეტის საერთო სიჩქარეს.'
              : 'ℹ️ Measures cloud server roundtrip response time, not general internet bandwidth.'}
          </p>
        </div>
      )}
    </div>
  );
};
