import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  signInWithPopup, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  sendPasswordResetEmail,
  GoogleAuthProvider
} from 'firebase/auth';
import { auth, googleProvider, db } from '../firebase';
import { translations } from '../translations';
import { motion } from 'framer-motion';
import { Zap, Loader2, ChevronLeft, Eye, EyeOff } from 'lucide-react';
import {
  trackLoginSuccess,
  trackRegistrationStarted,
  trackSignUpSuccess,
} from '../utils/analytics';
import { beginAuthVisitorLinkIntent, cancelAuthVisitorLinkIntent } from '../utils/marketAnalyticsClient';
import { acquireSignupGate, safeEnsureUserAcquisitionRecord } from '../lib/userAcquisition';

export const EMAIL_REGISTRATION_SUCCESS_DELAY_MS = 1000;

export function getEmailRegistrationSuccessMessage(language: 'en' | 'ka'): string {
  return language === 'ka'
    ? 'რეგისტრაცია წარმატებით დასრულდა!'
    : 'Registration completed successfully!';
}

export function localizeAuthError(err: any, language: 'en' | 'ka'): string {
  const code = typeof err?.code === 'string' ? err.code : '';
  const isKa = language === 'ka';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return isKa ? 'ელფოსტა ან პაროლი არასწორია.' : 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return isKa ? 'ეს ელფოსტა უკვე გამოყენებულია.' : 'This email address is already registered.';
    case 'auth/invalid-email':
      return isKa ? 'გთხოვთ მიუთითოთ სწორი ელფოსტის მისამართი.' : 'Please enter a valid email address.';
    case 'auth/weak-password':
      return isKa ? 'პაროლი ძალიან სუსტია (მინიმუმ 6 სიმბოლო).' : 'Password is too weak (minimum 6 characters).';
    case 'auth/too-many-requests':
      return isKa ? 'ძალიან ბევრი მცდელობაა. სცადეთ მოგვიანებით.' : 'Too many attempts. Please try again later.';
    case 'auth/network-request-failed':
      return isKa ? 'ქსელის შეცდომა. შეამოწმეთ ინტერნეტ-კავშირი.' : 'Network error. Please check your internet connection.';
    default:
      return isKa
        ? 'ავტორიზაციის შესრულება ვერ მოხერხდა. სცადეთ თავიდან.'
        : (typeof err?.message === 'string' && err.message.trim()
            ? err.message
            : 'Authentication failed. Please try again.');
  }
}

export function canSubmitAuthForm(loading: boolean, registrationSucceeded: boolean): boolean {
  return !loading && !registrationSucceeded;
}

export async function executeEmailSignup(params: {
  register: () => Promise<void>;
  language: 'en' | 'ka';
  onSuccess: (message: string) => void;
  onScheduleClose: (delayMs: number) => void;
  delayMs?: number;
}): Promise<boolean> {
  await params.register();
  params.onSuccess(getEmailRegistrationSuccessMessage(params.language));
  params.onScheduleClose(params.delayMs ?? EMAIL_REGISTRATION_SUCCESS_DELAY_MS);
  return true;
}

interface AuthFlowProps {
  onGoogleSignIn: () => void;
  onBack?: () => void;
  language: 'en' | 'ka';
  initialMode?: 'login' | 'signup';
}

export const AuthFlow = ({ onGoogleSignIn, onBack, language, initialMode = 'login' }: AuthFlowProps) => {
  const [isLogin, setIsLogin] = useState(initialMode !== 'signup');
  const [isResetting, setIsResetting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [subscribeNews, setSubscribeNews] = useState(false);
  const [loading, setLoading] = useState(false);
  const [registrationSucceeded, setRegistrationSucceeded] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onBackRef = useRef(onBack);
  const hasTrackedRegStartRef = useRef(false);

  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    setIsLogin(initialMode !== 'signup');
    setIsResetting(false);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError('');
    setSuccess('');
    hasTrackedRegStartRef.current = false;
  }, [initialMode]);

  useEffect(() => {
    if (!isLogin && !isResetting && !hasTrackedRegStartRef.current) {
      hasTrackedRegStartRef.current = true;
      trackRegistrationStarted(initialMode === 'signup' ? 'signup_modal' : 'signup_tab');
    } else if (isLogin) {
      hasTrackedRegStartRef.current = false;
    }
  }, [isLogin, isResetting, initialMode]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const handleCloseModal = () => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    onBackRef.current?.();
  };

  const handleModeSwitch = (nextIsLogin: boolean) => {
    if (!canSubmitAuthForm(loading, registrationSucceeded)) {
      return;
    }
    if (isLogin === nextIsLogin && !isResetting) {
      return;
    }
    setIsResetting(false);
    setIsLogin(nextIsLogin);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError('');
    setSuccess('');
  };
  
  const currentLang = (language === 'ka' || language === 'en') ? language : 'en';
  const t = translations[currentLang].auth;

  const passwordStrength = useMemo(() => {
    if (!password) return 0;
    let strength = 0;
    if (password.length >= 6) strength += 1;
    if (/[A-Z]/.test(password)) strength += 1;
    if (/[0-9]/.test(password)) strength += 1;
    if (/[^A-Za-z0-9]/.test(password)) strength += 1;
    return strength;
  }, [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitAuthForm(loading, registrationSucceeded)) {
      return;
    }
    setError('');
    setSuccess('');
    
    if (!email.includes('@')) {
      setError(t.invalid_email);
      return;
    }

    if (isResetting) {
      setLoading(true);
      try {
        await sendPasswordResetEmail(auth, email);
        setSuccess(t.reset_email_sent);
      } catch (err: any) {
        console.error("Reset Error:", err);
        setError(localizeAuthError(err, currentLang));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setError(t.password_too_short);
      return;
    }
    if (!isLogin && password !== confirmPassword) {
      setError(t.passwords_dont_match);
      return;
    }
    if (!isLogin && !agreeTerms) {
      setError(t.terms_error);
      return;
    }

    setLoading(true);
    const releaseSignupGate = acquireSignupGate();
    try {
      if (isLogin) {
        beginAuthVisitorLinkIntent('email_password', auth.currentUser?.uid);
        const credential = await signInWithEmailAndPassword(auth, email, password);
        await safeEnsureUserAcquisitionRecord({
          db,
          user: credential.user,
          signupMethod: 'email',
          isNewUser: false,
        });
        trackLoginSuccess('email', credential.user.uid);
        onBackRef.current?.();
      } else {
        await executeEmailSignup({
          register: async () => {
            beginAuthVisitorLinkIntent('email_signup', auth.currentUser?.uid);
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            await safeEnsureUserAcquisitionRecord({
              db,
              user: userCredential.user,
              signupMethod: 'email',
              isNewUser: true,
              additionalFields: {
                uid: userCredential.user.uid,
                email: userCredential.user.email,
                displayName: userCredential.user.email?.split('@')[0] || 'User',
                agreedToTerms: agreeTerms,
                subscribedToNews: subscribeNews,
                agreedToTermsAt: new Date().toISOString(),
                subscribedToNewsAt: subscribeNews ? new Date().toISOString() : null,
                language: language
              },
            });
            trackSignUpSuccess('email');
          },
          language: currentLang,
          onSuccess: (message) => {
            setShowPassword(false);
            setShowConfirmPassword(false);
            setRegistrationSucceeded(true);
            setSuccess(message);
          },
          onScheduleClose: (delayMs) => {
            if (closeTimerRef.current !== null) {
              clearTimeout(closeTimerRef.current);
            }
            closeTimerRef.current = setTimeout(() => {
              closeTimerRef.current = null;
              onBackRef.current?.();
            }, delayMs);
          },
        });
      }
    } catch (err: any) {
      cancelAuthVisitorLinkIntent();
      setRegistrationSucceeded(false);
      setSuccess('');
      setError(localizeAuthError(err, currentLang));
    } finally {
      releaseSignupGate();
      setLoading(false);
    }
  };

  return (
    <div className="w-full flex flex-col items-center justify-center relative">
      {onBack && (
        <button
          type="button"
          onClick={handleCloseModal}
          className="self-start mb-3 px-3 py-2 rounded-xl bg-proton-card border border-proton-border text-proton-muted hover:text-proton-text transition-all flex items-center gap-2 text-xs font-black uppercase tracking-widest cursor-pointer"
        >
          <ChevronLeft size={16} />
          {language === 'ka' ? 'უკან' : 'Back'}
        </button>
      )}
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-proton-card rounded-2xl shadow-xl border border-proton-border p-6 sm:p-8"
      >
        <div className="text-center mb-6">
          <div className="w-12 h-12 bg-proton-accent rounded-xl mx-auto flex items-center justify-center text-proton-on-accent mb-4">
            <Zap size={24} fill="currentColor" />
          </div>
          <h1 className="text-2xl font-bold text-proton-text">
            {isResetting ? t.reset_password : (isLogin ? t.login : t.signup)}
          </h1>
          <p className="text-sm text-proton-muted mt-2">
            {language === 'ka' ? 'თქვენი კრეატიული და ბიზნეს სამუშაო სივრცე' : 'Your creative & business workspace'}
          </p>
        </div>

        {!isResetting && (
          <div
            role="tablist"
            aria-label={isLogin ? t.login : t.signup}
            className="grid grid-cols-2 gap-1.5 p-1.5 mb-6 rounded-xl bg-proton-bg border border-proton-border"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isLogin}
              disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
              onClick={() => handleModeSwitch(true)}
              className={`min-h-[44px] w-full px-3 py-2 rounded-lg text-sm font-semibold transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed truncate ${
                isLogin
                  ? 'bg-proton-accent text-proton-on-accent shadow-sm'
                  : 'text-proton-muted hover:text-proton-text hover:bg-proton-card/60'
              }`}
            >
              {t.login}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isLogin}
              disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
              onClick={() => handleModeSwitch(false)}
              className={`min-h-[44px] w-full px-3 py-2 rounded-lg text-sm font-semibold transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed truncate ${
                !isLogin
                  ? 'bg-proton-accent text-proton-on-accent shadow-sm'
                  : 'text-proton-muted hover:text-proton-text hover:bg-proton-card/60'
              }`}
            >
              {t.signup}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-1">
            <label className="text-sm font-medium text-proton-text">
              {currentLang === 'ka' ? t.email : 'Email Address'}
            </label>
            <input
              type="email"
              name="email"
              id="email"
              required
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2 bg-proton-bg border border-proton-border rounded-lg outline-none focus:ring-2 focus:ring-proton-accent/20 transition-all text-proton-text text-base md:text-sm"
            />
          </div>

          {!isResetting && (
            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <label className="text-sm font-medium text-proton-text">{t.password}</label>
                {isLogin && (
                  <button 
                    type="button"
                    disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
                    onClick={() => {
                      if (!canSubmitAuthForm(loading, registrationSucceeded)) return;
                      setIsResetting(true);
                      setShowPassword(false);
                      setShowConfirmPassword(false);
                      setError('');
                      setSuccess('');
                    }}
                    className="text-xs text-proton-accent hover:underline disabled:opacity-50"
                  >
                    {t.forgot_password}
                  </button>
                )}
              </div>
              <div className="relative">
                <input 
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-4 pr-11 py-2 bg-proton-bg border border-proton-border rounded-lg outline-none focus:ring-2 focus:ring-proton-accent/20 transition-all text-proton-text text-base md:text-sm"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
                  onClick={() => {
                    if (!canSubmitAuthForm(loading, registrationSucceeded)) return;
                    setShowPassword((prev) => !prev);
                  }}
                  aria-pressed={showPassword}
                  aria-label={
                    showPassword
                      ? (currentLang === 'ka' ? 'პაროლის დამალვა' : 'Hide password')
                      : (currentLang === 'ka' ? 'პაროლის ჩვენება' : 'Show password')
                  }
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center rounded-md text-proton-muted hover:text-proton-text focus:outline-none focus:ring-2 focus:ring-proton-accent/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>
          )}

          {!isLogin && !isResetting && (
            <>
              <div className="space-y-1">
                <label className="text-sm font-medium text-proton-text">{t.confirm_password}</label>
                <div className="relative">
                  <input 
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full pl-4 pr-11 py-2 bg-proton-bg border border-proton-border rounded-lg outline-none focus:ring-2 focus:ring-proton-accent/20 transition-all text-proton-text text-base md:text-sm"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
                    onClick={() => {
                      if (!canSubmitAuthForm(loading, registrationSucceeded)) return;
                      setShowConfirmPassword((prev) => !prev);
                    }}
                    aria-pressed={showConfirmPassword}
                    aria-label={
                      showConfirmPassword
                        ? (currentLang === 'ka' ? 'დადასტურების პაროლის დამალვა' : 'Hide confirm password')
                        : (currentLang === 'ka' ? 'დადასტურების პაროლის ჩვენება' : 'Show confirm password')
                    }
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center rounded-md text-proton-muted hover:text-proton-text focus:outline-none focus:ring-2 focus:ring-proton-accent/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {showConfirmPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <label className="flex items-start gap-3 cursor-pointer group">
                  <input 
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-proton-border bg-proton-bg text-proton-accent focus:ring-proton-accent/20 transition-all cursor-pointer accent-proton-accent"
                  />
                  <span className="text-xs text-proton-muted group-hover:text-proton-text transition-colors leading-normal select-none">
                    {t.agree_terms}
                  </span>
                </label>

                <label className="flex items-start gap-3 cursor-pointer group">
                  <input 
                    type="checkbox"
                    checked={subscribeNews}
                    onChange={(e) => setSubscribeNews(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-proton-border bg-proton-bg text-proton-accent focus:ring-proton-accent/20 transition-all cursor-pointer accent-proton-accent"
                  />
                  <span className="text-xs text-proton-muted group-hover:text-proton-text transition-colors leading-normal select-none">
                    {t.subscribe_news}
                  </span>
                </label>
              </div>
            </>
          )}

          {error && <div className="p-3 bg-red-500/10 text-red-500 rounded-lg text-sm border border-red-500/20">{error}</div>}
          {success && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 bg-green-500/10 text-green-500 rounded-lg text-sm border border-green-500/20"
            >
              {success}
            </div>
          )}

          <button 
            type="submit"
            disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
            className="w-full py-2.5 bg-proton-accent text-proton-on-accent rounded-lg font-semibold hover:bg-proton-accent/90 transition-colors disabled:opacity-50"
          >
            {loading ? <Loader2 className="animate-spin mx-auto" size={20} /> : (isResetting ? t.send_reset_link : (isLogin ? t.login : t.signup))}
          </button>
        </form>

        {!isResetting && (
          <>
            <div className="relative my-6 text-center">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-proton-border"></div></div>
              <span className="relative px-3 bg-proton-card text-xs text-proton-muted">
                {currentLang === 'ka' ? 'ან' : 'OR'}
              </span>
            </div>

            <button 
              type="button"
              onClick={onGoogleSignIn}
              className="w-full flex items-center justify-center gap-3 px-4 py-2 bg-proton-bg border border-proton-border rounded-lg text-sm font-medium text-proton-text hover:bg-proton-muted/5 transition-colors shadow-sm"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.26v2.84C4.09 20.61 7.74 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.26C1.43 8.72 1 10.3 1 12s.43 3.28 1.26 4.93l3.58-2.84z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.74 1 4.09 3.39 2.26 7.07l3.58 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
              </svg>
              Google
            </button>
          </>
        )}

        {isResetting && (
          <div className="mt-8 text-center">
            <button 
              type="button"
              disabled={!canSubmitAuthForm(loading, registrationSucceeded)}
              onClick={() => {
                if (!canSubmitAuthForm(loading, registrationSucceeded)) return;
                setIsResetting(false);
                setShowPassword(false);
                setShowConfirmPassword(false);
                setError('');
                setSuccess('');
              }}
              className="min-h-[44px] px-4 py-2 text-sm text-proton-muted hover:text-proton-accent transition-colors disabled:opacity-50 cursor-pointer"
            >
              {t.back_to_login}
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );
};
