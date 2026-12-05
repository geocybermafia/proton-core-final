import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Briefcase, ExternalLink, Loader2, MapPin, UserX } from 'lucide-react';
import type { PublicProfile } from '../../types';
import { extractPublicHandleFromPathname, validatePublicHandle } from '../../lib/publicProfile';
import { getPublicProfileByHandle } from '../../services/publicProfileService';

interface PublicProfileRouteShellProps {
  pathname: string;
  language: 'en' | 'ka';
  currentUid?: string | null;
  onNavigateHome: () => void;
  onOpenMarket: () => void;
}

type LoadState = 'loading' | 'invalid' | 'not_found' | 'error' | 'ready';

export const PublicProfileRouteShell: React.FC<PublicProfileRouteShellProps> = ({
  pathname,
  language,
  currentUid,
  onNavigateHome,
  onOpenMarket,
}) => {
  const isKa = language === 'ka';
  const rawHandle = useMemo(() => extractPublicHandleFromPathname(pathname), [pathname]);
  const validation = useMemo(
    () => (rawHandle ? validatePublicHandle(rawHandle) : null),
    [rawHandle]
  );

  const [state, setState] = useState<LoadState>('loading');
  const [profile, setProfile] = useState<PublicProfile | null>(null);

  useEffect(() => {
    let active = true;

    if (!rawHandle || !validation || !validation.valid) {
      setProfile(null);
      setState('invalid');
      return () => {
        active = false;
      };
    }

    setState('loading');
    setProfile(null);

    getPublicProfileByHandle(validation.normalized)
      .then((result) => {
        if (!active) return;
        if (!result) {
          setState('not_found');
          return;
        }
        setProfile(result);
        setState('ready');
      })
      .catch(() => {
        if (!active) return;
        setState('error');
      });

    return () => {
      active = false;
    };
  }, [rawHandle, validation]);

  return (
    <div className="min-h-[100dvh] w-full bg-zinc-950 text-zinc-100 flex flex-col">
      <header className="w-full border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-sm">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-xs font-mono tracking-widest uppercase text-zinc-300 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>PROTON</span>
          </button>
          <button
            type="button"
            onClick={onOpenMarket}
            className="text-xs text-zinc-400 hover:text-white transition-colors"
          >
            {isKa ? 'Market Hub' : 'Market Hub'}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-12 flex flex-col">
        {state === 'loading' && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
            <p className="text-sm">
              {isKa ? 'პროფილი იტვირთება...' : 'Loading profile...'}
            </p>
          </div>
        )}

        {(state === 'invalid' || state === 'not_found') && (
          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto gap-4">
            <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400">
              <UserX className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold text-white">
              {isKa ? 'პროფილი ვერ მოიძებნა' : 'Profile not found'}
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {state === 'invalid'
                ? isKa
                  ? 'მითითებული მისამართი არასწორია. username უნდა შეიცავდეს 3–30 სიმბოლოს (a-z, 0-9, _ ან -).'
                  : 'This profile link is invalid. Usernames must be 3–30 characters (a-z, 0-9, _ or -).'
                : isKa
                  ? 'ეს საჯარო პროფილი არ არსებობს ან ჯერ არ არის გამოქვეყნებული.'
                  : 'This public profile does not exist or is not published yet.'}
            </p>
            <button
              type="button"
              onClick={onNavigateHome}
              className="mt-2 px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-sm font-medium hover:bg-white transition-colors"
            >
              {isKa ? 'მთავარ გვერდზე დაბრუნება' : 'Back to PROTON'}
            </button>
          </div>
        )}

        {state === 'error' && (
          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto gap-4">
            <h1 className="text-lg font-semibold text-white">
              {isKa ? 'დროებითი შეფერხება' : 'Temporary error'}
            </h1>
            <p className="text-sm text-zinc-400">
              {isKa
                ? 'პროფილის ჩატვირთვა ვერ მოხერხდა. სცადეთ მოგვიანებით.'
                : 'Could not load this profile right now. Please try again later.'}
            </p>
            <button
              type="button"
              onClick={onNavigateHome}
              className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-100 text-sm hover:bg-zinc-700 transition-colors"
            >
              {isKa ? 'მთავარ გვერდზე დაბრუნება' : 'Back to PROTON'}
            </button>
          </div>
        )}

        {state === 'ready' && profile && (
          <article className="space-y-8">
            {!profile.isPublished && currentUid === profile.uid && (
              <div className="px-4 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs">
                {isKa
                  ? 'ეს პროფილი დაფარულია (Draft). მხოლოდ თქვენ ხედავთ.'
                  : 'This profile is currently unpublished (Draft). Only you can see it.'}
              </div>
            )}

            <section className="flex flex-col sm:flex-row sm:items-center gap-5">
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.displayName}
                  className="w-20 h-20 rounded-2xl object-cover border border-zinc-800 bg-zinc-900"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl border border-zinc-800 bg-zinc-900 flex items-center justify-center text-2xl font-semibold text-zinc-300">
                  {profile.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}

              <div className="space-y-1.5 min-w-0">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white break-words">
                  {profile.displayName}
                </h1>
                <p className="text-sm font-mono text-zinc-400">@{profile.handle}</p>
                {profile.headline && (
                  <p className="text-sm text-zinc-200">{profile.headline}</p>
                )}
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-zinc-400">
                  {profile.professionKey && (
                    <span className="inline-flex items-center gap-1.5 capitalize">
                      <Briefcase className="w-3.5 h-3.5" />
                      {profile.professionKey}
                    </span>
                  )}
                  {profile.location && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" />
                      {profile.location}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {profile.bio && (
              <section className="border-t border-zinc-800/80 pt-6">
                <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-3">
                  {isKa ? 'შესახებ' : 'About'}
                </h2>
                <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line">
                  {profile.bio}
                </p>
              </section>
            )}

            {profile.skills.length > 0 && (
              <section className="border-t border-zinc-800/80 pt-6">
                <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-3">
                  {isKa ? 'უნარები' : 'Skills'}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {profile.skills.map((skill) => (
                    <span
                      key={skill}
                      className="px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-xs text-zinc-200"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {profile.contacts?.website && (
              <section className="border-t border-zinc-800/80 pt-6">
                <a
                  href={profile.contacts.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm text-emerald-400 hover:text-emerald-300 transition-colors"
                >
                  <span>{profile.contacts.website}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </section>
            )}
          </article>
        )}
      </main>
    </div>
  );
};

export default PublicProfileRouteShell;
