import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Zap,
  ArrowRight,
  HelpCircle,
  Sparkles,
  ShoppingBag,
  UserCheck,
  ChevronDown,
  Video,
  Calendar,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { translations } from '../translations';

interface LandingPageProps {
  onGetStarted: () => void;
  onLogin: () => void;
  onExploreMarket?: () => void;
  onExploreClips?: () => void;
  language: 'en' | 'ka';
  onLanguageChange: (lang: 'en' | 'ka') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onGetStarted,
  onLogin,
  onExploreMarket,
  onExploreClips,
  language,
  onLanguageChange,
}) => {
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const currentLang = language;

  React.useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 15);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // @ts-ignore
  const t = translations[currentLang].landing;

  const localContent = {
    en: {
      hero_note:
        "Browse Market Hub and Clips freely as a guest. PROTON connects buyers and sellers via direct peer-to-peer communication — PROTON does not hold funds or provide escrow.",
      platform_title: "Explore Features",
      platform_subtitle:
        "PROTON Digital Hub brings together live marketplace discovery, creator clips, AI creative tools, and personal workspace organization.",

      modules: [
        {
          title: "AI Assistants & Creative Studio",
          desc: "Chat with specialized AI assistants, generate images, draft copywriting, and translate content between languages from your workspace.",
          icon: Sparkles,
          color: "text-amber-400 border-amber-500/20 bg-amber-500/5",
          actionLabel: null as string | null,
          onAction: undefined as (() => void) | undefined,
        },
        {
          title: "Market Hub (Direct P2P)",
          desc: "Browse or list products, services, and digital projects across categories. Connect directly with buyers and sellers via in-app chat, with seller reviews and 0% platform commission.",
          icon: ShoppingBag,
          color: "text-emerald-400 border-emerald-500/20 bg-emerald-500/5",
          actionLabel: t.cta_explore_market,
          onAction: onExploreMarket,
        },
        {
          title: "PROTON Clips",
          desc: "Watch short vertical videos featuring products, creative demos, and services — linked directly to Market Hub listings so you can explore before reaching out.",
          icon: Video,
          color: "text-cyan-400 border-cyan-500/20 bg-cyan-500/5",
          actionLabel: t.cta_explore_clips,
          onAction: onExploreClips,
        },
        {
          title: "Personal Cabinet & Organizer",
          desc: "Manage your active listings, incoming orders, daily tasks, projects, and listing statistics from one unified dashboard.",
          icon: UserCheck,
          color: "text-purple-400 border-purple-500/20 bg-purple-500/5",
          actionLabel: null as string | null,
          onAction: undefined as (() => void) | undefined,
        },
      ],

      how_it_works_title: "How PROTON Works",
      how_it_works_subtitle:
        "Explore public listings and clips immediately as a guest, or create a free account to publish and collaborate.",
      steps: [
        {
          num: "01",
          title: "Explore as a Guest or Sign Up",
          desc: "Browse Market Hub listings and watch Clips without signing in. Create a free account whenever you are ready to publish listings, send messages, or save your workspace.",
        },
        {
          num: "02",
          title: "Use Workspace & AI Tools",
          desc: "Organize tasks and projects in Workspace Organizer, and use built-in AI assistants, copywriting, translation, and image tools.",
        },
        {
          num: "03",
          title: "Connect Directly Peer-to-Peer",
          desc: "Communicate directly with buyers or sellers in chat to agree on payment and delivery terms yourselves — with 0% platform commission and no intermediary.",
        },
      ],

      faqs_title: "Frequently Asked Questions",
      faqs_subtitle: "Clear, honest answers about what PROTON offers today.",
      faqs: [
        {
          q: "What is PROTON Digital Hub?",
          a: "PROTON Digital Hub combines a peer-to-peer marketplace (Market Hub), short product and creator videos (Clips), AI creative and assistant tools, and a personal workspace organizer in one web app.",
        },
        {
          q: "Do I need an account to browse Market Hub or watch Clips?",
          a: "No. Guests can freely explore Market Hub listings, search categories, and watch Clips. You only need a free account when you want to post a listing, upload a clip, place an order inquiry, or message a seller.",
        },
        {
          q: "Who is PROTON built for?",
          a: "It is built for independent creators, freelancers, sellers, buyers, and small teams worldwide looking for an accessible marketplace paired with practical AI and task tools.",
        },
        {
          q: "How do Marketplace payments and transactions work?",
          a: "PROTON currently connects buyers and sellers through direct peer-to-peer communication. Payment and delivery terms are agreed upon directly between both parties. PROTON does not hold user funds and does not provide escrow services.",
        },
        {
          q: "Which devices and languages are supported?",
          a: "PROTON runs in modern desktop and mobile web browsers and currently supports instant switching between English (EN) and Georgian (KA).",
        },
      ],

      cta_bottom_title: "Ready to explore or launch in one hub?",
      cta_bottom_desc:
        "Create a free account to open your workspace and publish listings, or jump straight into Market Hub and Clips as a guest.",
      cta_bottom_btn: t.cta_start,
    },
    ka: {
      hero_note:
        "დაათვალიერეთ Market Hub და კლიპები რეგისტრაციის გარეშე. PROTON ამჟამად აკავშირებს მყიდველებსა და გამყიდველებს პირდაპირი peer-to-peer კომუნიკაციით — PROTON არ ფლობს თანხებს და არ უზრუნველყოფს Escrow მომსახურებას.",
      platform_title: "აღმოაჩინე ძირითადი შესაძლებლობები",
      platform_subtitle:
        "PROTON Digital Hub აერთიანებს მარკეტს, მოკლე ვიდეო კლიპებს, AI კრეატიულ ინსტრუმენტებსა და სამუშაო ორგანიზატორს.",

      modules: [
        {
          title: "AI ასისტენტები და კრეატიული სტუდია",
          desc: "ესაუბრეთ AI ასისტენტებს, შექმენით სურათები, მოამზადეთ ტექსტები და თარგმნეთ მასალა პირდაპირ სამუშაო სივრციდან.",
          icon: Sparkles,
          color: "text-amber-400 border-amber-500/20 bg-amber-500/5",
          actionLabel: null as string | null,
          onAction: undefined as (() => void) | undefined,
        },
        {
          title: "Market Hub (პირდაპირი P2P)",
          desc: "განათავსეთ ან აღმოაჩინეთ პროდუქტები, სერვისები და ციფრული პროექტები. დაუკავშირდით მხარეებს პირდაპირი ჩატით, შეფასებებით და 0% პლატფორმის საკომისიოთი.",
          icon: ShoppingBag,
          color: "text-emerald-400 border-emerald-500/20 bg-emerald-500/5",
          actionLabel: t.cta_explore_market,
          onAction: onExploreMarket,
        },
        {
          title: "PROTON კლიპები",
          desc: "უყურეთ პროდუქტების, სერვისებისა და ნამუშევრების მოკლე ვიდეო კლიპებს, რომლებიც პირდაპირ უკავშირდება Market Hub-ის განცხადებებს.",
          icon: Video,
          color: "text-cyan-400 border-cyan-500/20 bg-cyan-500/5",
          actionLabel: t.cta_explore_clips,
          onAction: onExploreClips,
        },
        {
          title: "პირადი კაბინეტი და ორგანიზატორი",
          desc: "მართეთ თქვენი აქტიური განცხადებები, შემოსული შეკვეთები, დავალებები, პროექტები და სტატისტიკა ერთიანი მართვის დაფიდან.",
          icon: UserCheck,
          color: "text-purple-400 border-purple-500/20 bg-purple-500/5",
          actionLabel: null as string | null,
          onAction: undefined as (() => void) | undefined,
        },
      ],

      how_it_works_title: "როგორ მუშაობს PROTON",
      how_it_works_subtitle:
        "დაათვალიერეთ საჯარო კატალოგი და კლიპები სტუმრის რეჟიმში, ან შექმენით უფასო ანგარიში განცხადებებისა და სამუშაო სივრცისთვის.",
      steps: [
        {
          num: "01",
          title: "დაათვალიერე სტუმრად ან დარეგისტრირდი",
          desc: "გახსენით Market Hub და კლიპები ავტორიზაციის გარეშე. შექმენით უფასო ანგარიში მაშინ, როცა მოგინდებათ განცხადების დამატება, მიწერა ან სივრცის შენახვა.",
        },
        {
          num: "02",
          title: "გამოიყენე ორგანიზატორი და AI",
          desc: "დაგეგმეთ დავალებები სამუშაო ორგანიზატორში და გამოიყენეთ ჩაშენებული AI ასისტენტები, კოპირაიტინგი, თარჯიმანი და სურათების სტუდია.",
        },
        {
          num: "03",
          title: "დაუკავშირდი პირდაპირ Peer-to-Peer",
          desc: "შეათანხმეთ გადახდისა და მიწოდების პირობები უშუალოდ მყიდველთან ან გამყიდველთან ჩატში — 0% პლატფორმის საკომისიოთი და შუამავლის გარეშე.",
        },
      ],

      faqs_title: "ხშირად დასმული კითხვები",
      faqs_subtitle: "ზუსტი და გამჭვირვალე პასუხები PROTON-ის რეალურ შესაძლებლობებზე.",
      faqs: [
        {
          q: "რა არის PROTON Digital Hub?",
          a: "PROTON Digital Hub აერთიანებს peer-to-peer მარკეტს (Market Hub), მოკლე ვიდეო კლიპებს (Clips), AI ასისტენტებსა და სამუშაო სივრცის ორგანიზატორს ერთ ვებ-აპლიკაციაში.",
        },
        {
          q: "მჭირდება თუ არა რეგისტრაცია Market Hub-ის ან კლიპების სანახავად?",
          a: "არა. სტუმრებს შეუძლიათ თავისუფლად დაათვალიერონ განცხადებები და უყურონ კლიპებს. ანგარიში მხოლოდ მაშინ გჭირდებათ, როცა გსურთ განცხადების გამოქვეყნება, კლიპის ატვირთვა, შეკვეთის გაგზავნა ან გამყიდველთან მიწერა.",
        },
        {
          q: "ვისთვის არის შექმნილი პლატფორმა?",
          a: "პლატფორმა განკუთვნილია დამოუკიდებელი შემქმნელებისთვის, ფრილანსერებისთვის, გამყიდველებისთვის, მყიდველებისთვისა და მცირე გუნდებისთვის მთელი მსოფლიოდან.",
        },
        {
          q: "როგორ მუშაობს შეკვეთები და გადახდები მარკეტში?",
          a: "PROTON ამჟამად აკავშირებს მყიდველებსა და გამყიდველებს პირდაპირი peer-to-peer კომუნიკაციით. გადახდისა და მიწოდების პირობებზე მხარეები თავად თანხმდებიან. PROTON არ ფლობს მომხმარებლების თანხებს და არ უზრუნველყოფს Escrow მომსახურებას.",
        },
        {
          q: "რა მოწყობილობებსა და ენებზე მუშაობს PROTON?",
          a: "PROTON მუშაობს როგორც მობილურ, ისე დესკტოპ ბრაუზერებში და უზრუნველყოფს ინგლისურ (EN) და ქართულ (KA) ენებს შორის სწრაფ გადართვას.",
        },
      ],

      cta_bottom_title: "მზად ხარ დაიწყო ან დაათვალიერო?",
      cta_bottom_desc:
        "შექმენი უფასო ანგარიში სამუშაო სივრცის გასახსნელად, ან პირდაპირ გადადი Market Hub-სა და კლიპებზე სტუმრის რეჟიმში.",
      cta_bottom_btn: t.cta_start,
    },
  };

  const currentLocalContent = localContent[currentLang] || localContent.en;

  return (
    <div id="landing-container" className="min-h-screen bg-proton-bg text-proton-text font-sans overflow-x-hidden selection:bg-proton-accent selection:text-proton-bg">
      {/* Navigation with dynamic scrolled styles */}
      <nav
        id="landing-navbar"
        className={cn(
          "fixed top-0 w-full z-[100] transition-all duration-300",
          scrolled
            ? "border-b border-proton-border/80 bg-proton-bg/95 backdrop-blur-xl h-16 shadow-[0_10px_30px_rgba(0,0,0,0.4)]"
            : "border-b border-transparent bg-transparent h-20 sm:h-24"
        )}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-full flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-proton-accent flex items-center justify-center text-proton-bg shadow-lg shadow-proton-accent/20 shrink-0">
              <Zap size={18} className="sm:w-5 sm:h-5" fill="currentColor" />
            </div>
            <span className="text-sm sm:text-xl font-black tracking-tighter uppercase whitespace-nowrap">
              PROTON <span className="hidden sm:inline">Digital Hub</span>
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-6">
            {onExploreMarket && (
              <button
                id="nav-market-btn"
                onClick={onExploreMarket}
                className="text-xs font-bold uppercase tracking-widest text-proton-muted hover:text-proton-text transition-colors cursor-pointer whitespace-nowrap"
              >
                {t.cta_explore_market}
              </button>
            )}
            {onExploreClips && (
              <button
                id="nav-clips-btn"
                onClick={onExploreClips}
                className="text-xs font-bold uppercase tracking-widest text-proton-muted hover:text-proton-text transition-colors cursor-pointer whitespace-nowrap"
              >
                {t.cta_explore_clips}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-4 shrink-0">
            {/* Language Switcher */}
            <div id="lang-switcher-row" className="flex bg-proton-card/60 rounded-lg p-0.5 border border-proton-border/80 backdrop-blur-sm">
              <button
                id="btn-lang-en"
                onClick={() => onLanguageChange('en')}
                className={cn(
                  "px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-xs font-black rounded-md transition-all cursor-pointer h-7 sm:h-8 min-w-[28px] sm:min-w-[36px] flex items-center justify-center uppercase tracking-wider",
                  language === 'en' ? "bg-proton-accent text-proton-bg shadow-sm" : "text-proton-muted hover:text-proton-text"
                )}
              >
                EN
              </button>
              <button
                id="btn-lang-ka"
                onClick={() => onLanguageChange('ka')}
                className={cn(
                  "px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-xs font-black rounded-md transition-all cursor-pointer h-7 sm:h-8 min-w-[28px] sm:min-w-[36px] flex items-center justify-center uppercase tracking-wider",
                  language === 'ka' ? "bg-proton-accent text-proton-bg shadow-sm" : "text-proton-muted hover:text-proton-text"
                )}
              >
                KA
              </button>
            </div>

            <button
              id="nav-login-btn"
              onClick={onLogin}
              className="text-[11px] sm:text-sm font-bold uppercase tracking-wider sm:tracking-widest text-proton-muted hover:text-proton-text transition-colors cursor-pointer whitespace-nowrap px-1.5 py-1.5"
            >
              {t.cta_login}
            </button>
            <button
              id="nav-start-btn"
              onClick={onGetStarted}
              className="px-2.5 py-2 sm:px-5 sm:py-2.5 bg-proton-accent text-proton-bg rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest hover:scale-105 active:scale-95 transition-all cursor-pointer shadow-lg shadow-proton-accent/20 whitespace-nowrap"
            >
              <span className="sm:hidden">{currentLang === 'ka' ? 'რეგისტრაცია' : 'Sign Up'}</span>
              <span className="hidden sm:inline">{t.cta_start}</span>
            </button>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section id="hero-section" className="relative pt-36 sm:pt-44 md:pt-48 pb-20 sm:pb-24 px-4 sm:px-6 overflow-hidden">
        {/* Animated Background Gradients & Grids Container */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <motion.div
            animate={{
              scale: [1, 1.15, 1],
              x: [0, 30, 0],
              y: [0, -30, 0],
            }}
            transition={{
              duration: 18,
              repeat: Infinity,
              repeatType: 'mirror',
              ease: "easeInOut"
            }}
            className="absolute top-0 right-0 w-[320px] h-[320px] sm:w-[800px] sm:h-[800px] bg-proton-accent/5 rounded-full blur-[50px] sm:blur-[160px] -mr-40 -mt-40 pointer-events-none"
            style={{ willChange: "transform", transform: "translateZ(0)" }}
          />
          <motion.div
            animate={{
              scale: [1, 1.2, 1],
              x: [0, -40, 0],
              y: [0, 40, 0],
            }}
            transition={{
              duration: 22,
              repeat: Infinity,
              repeatType: 'mirror',
              ease: "easeInOut"
            }}
            className="absolute bottom-0 left-0 w-[240px] h-[240px] sm:w-[600px] sm:h-[600px] bg-emerald-500/5 rounded-full blur-[40px] sm:blur-[140px] -ml-40 -mb-40 pointer-events-none"
            style={{ willChange: "transform", transform: "translateZ(0)" }}
          />

          {/* Abstract Glowing Grid Background */}
          <div className="absolute inset-x-0 top-0 h-[600px] bg-[linear-gradient(225deg,rgba(0,242,255,0.03)_0%,transparent_70%)] pointer-events-none" />
        </div>

        <div className="max-w-7xl mx-auto relative z-10 text-center flex flex-col items-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 40 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-4xl"
          >
            <motion.div
              whileHover={{ scale: 1.05 }}
              transition={{ type: "spring", stiffness: 400, damping: 15 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-proton-accent/10 border border-proton-accent/20 text-proton-accent mb-8 shadow-inner shadow-proton-accent/5 backdrop-blur-md cursor-default select-none"
            >
              <Sparkles size={13} className="animate-pulse text-proton-accent" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] sm:tracking-[0.25em]">
                {t.badge_text}
              </span>
            </motion.div>

            <h1 className="text-4xl sm:text-5xl md:text-8xl font-black tracking-tighter leading-[0.95] md:leading-[0.9] mb-8 uppercase text-proton-text bg-gradient-to-br from-proton-text via-proton-text to-proton-accent/70 bg-clip-text text-transparent drop-shadow-sm select-none">
              {t.hero_title}
            </h1>

            <p className="text-base sm:text-lg md:text-2xl text-proton-muted mb-10 sm:mb-12 leading-relaxed max-w-3xl mx-auto font-medium">
              {t.hero_subtitle}
            </p>

            <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-4">
              <motion.button
                id="hero-cta-btn"
                onClick={onGetStarted}
                whileHover={{
                  scale: 1.05,
                  boxShadow: "0 20px 40px rgba(0, 242, 255, 0.25)",
                  borderColor: "rgba(0, 242, 255, 0.5)"
                }}
                whileTap={{ scale: 0.98 }}
                className="w-full sm:w-auto px-8 py-4 sm:py-5 bg-proton-accent text-proton-bg rounded-2xl font-black uppercase tracking-widest text-xs sm:text-sm flex items-center justify-center gap-3 cursor-pointer shadow-2xl shadow-proton-accent/30 group border border-proton-accent transition-all duration-300"
              >
                <span>{t.cta_start}</span>
                <ArrowRight size={18} className="group-hover:translate-x-1.5 transition-transform" />
              </motion.button>

              {onExploreMarket && (
                <motion.button
                  id="hero-market-cta-btn"
                  onClick={onExploreMarket}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.98 }}
                  className="w-full sm:w-auto px-7 py-4 sm:py-5 bg-proton-card/70 hover:bg-proton-card text-proton-text rounded-2xl font-black uppercase tracking-widest text-xs sm:text-sm flex items-center justify-center gap-2.5 cursor-pointer border border-proton-border hover:border-proton-accent/50 transition-all duration-300 backdrop-blur-md"
                >
                  <ShoppingBag size={18} className="text-proton-accent" />
                  <span>{t.cta_explore_market}</span>
                </motion.button>
              )}

              {onExploreClips && (
                <motion.button
                  id="hero-clips-cta-btn"
                  onClick={onExploreClips}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.98 }}
                  className="w-full sm:w-auto px-7 py-4 sm:py-5 bg-transparent hover:bg-proton-card/50 text-proton-text rounded-2xl font-black uppercase tracking-widest text-xs sm:text-sm flex items-center justify-center gap-2.5 cursor-pointer border border-proton-border/80 hover:border-proton-accent/40 transition-all duration-300"
                >
                  <Video size={18} className="text-proton-accent" />
                  <span>{t.cta_explore_clips}</span>
                </motion.button>
              )}
            </div>

            <p className="mt-6 text-xs sm:text-sm text-proton-muted/85 max-w-2xl mx-auto leading-relaxed">
              {currentLocalContent.hero_note}
            </p>
          </motion.div>
        </div>
      </section>

      {/* SYSTEM HIGHLIGHTS GRID */}
      <section id="ecosystem-highlights-section" className="py-24 px-6 relative bg-proton-bg-secondary/40 border-t border-proton-border/50">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-5xl font-black uppercase tracking-tight text-proton-text mb-4">
              {currentLocalContent.platform_title}
            </h2>
            <div className="w-24 h-1 bg-proton-accent mx-auto mb-6 rounded-full" />
            <p className="text-proton-muted max-w-2xl mx-auto text-base md:text-lg">
              {currentLocalContent.platform_subtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {currentLocalContent.modules.map((m, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1], delay: idx * 0.08 }}
                whileHover={{
                  y: -6,
                  scale: 1.015,
                  boxShadow: "0 25px 50px -12px rgba(0,0,0,0.5)"
                }}
                className={cn(
                  "p-8 rounded-[32px] border flex flex-col justify-between relative group overflow-hidden transition-all duration-500",
                  m.color
                )}
              >
                {/* Visual Accent Glow Backdrop on Hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-proton-accent/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none" />

                <div className="relative z-10">
                  <motion.div
                    whileHover={{ rotate: [0, -10, 10, 0] }}
                    transition={{ duration: 0.5 }}
                    className="w-14 h-14 rounded-2xl flex items-center justify-center bg-proton-bg/60 mb-6 border border-proton-border/80 group-hover:border-proton-accent/30 group-hover:shadow-[0_0_20px_rgba(0,242,255,0.05)] transition-all duration-300"
                  >
                    <m.icon className="w-7 h-7 text-proton-text group-hover:text-proton-accent transition-colors duration-300" />
                  </motion.div>
                  <h3 className="text-2xl font-black uppercase tracking-tight text-proton-text mb-4 group-hover:text-proton-accent transition-colors duration-300">
                    {m.title}
                  </h3>
                  <p className="text-sm font-medium leading-relaxed text-proton-muted group-hover:text-proton-text/90 transition-colors duration-500">
                    {m.desc}
                  </p>
                </div>

                {m.actionLabel && m.onAction && (
                  <div className="relative z-10 mt-6 pt-4 border-t border-proton-border/40">
                    <button
                      onClick={m.onAction}
                      className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-proton-accent hover:underline cursor-pointer"
                    >
                      <span>{m.actionLabel}</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS SECTION */}
      <section id="how-it-works-section" className="py-24 px-6 border-t border-proton-border/50">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-proton-accent/5 border border-proton-accent/15 text-[10px] font-black uppercase tracking-widest text-proton-accent mb-4">
              <Zap size={10} className="text-proton-accent animate-pulse" />
              {language === 'ka' ? 'როგორ მუშაობს' : 'Platform Walkthrough'}
            </div>
            <h2 className="text-3xl md:text-5xl font-black uppercase tracking-tight text-proton-text mb-4">
              {currentLocalContent.how_it_works_title}
            </h2>
            <p className="text-proton-muted max-w-xl mx-auto text-base font-medium">
              {currentLocalContent.how_it_works_subtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-stretch relative">
            {/* Visual connector lines for desktop */}
            <div className="hidden md:block absolute top-[60px] left-[15%] right-[15%] h-0.5 bg-gradient-to-r from-proton-accent/10 via-proton-accent/30 to-proton-accent/10 z-0 pointer-events-none" />

            {currentLocalContent.steps.map((step, idx) => {
              const StepIcon = idx === 0 ? UserCheck : idx === 1 ? Calendar : ShoppingBag;

              return (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-100px" }}
                  transition={{ duration: 0.5, delay: idx * 0.15 }}
                  whileHover={{
                    y: -6,
                    boxShadow: "0 20px 40px -15px rgba(0,0,0,0.5)"
                  }}
                  className="bg-proton-card/20 border border-proton-border/50 hover:border-proton-accent/30 rounded-[32px] p-8 relative overflow-hidden group transition-all duration-300 flex flex-col justify-between z-10"
                >
                  <div className="absolute inset-0 bg-gradient-to-b from-proton-accent/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />

                  <div>
                    <div className="flex items-center justify-between mb-8">
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-proton-bg/80 border border-proton-border group-hover:border-proton-accent/40 group-hover:text-proton-accent transition-all duration-300">
                        <StepIcon className="w-5 h-5 text-proton-text group-hover:text-proton-accent transition-colors duration-300" />
                      </div>
                      <span className="text-4xl font-black font-mono text-proton-muted/20 group-hover:text-proton-accent/20 tracking-tighter transition-colors duration-300">
                        {step.num}
                      </span>
                    </div>

                    <h3 className="text-xl font-black uppercase tracking-wider text-proton-text mb-3 group-hover:text-proton-accent transition-colors duration-300">
                      {step.title}
                    </h3>
                    <p className="text-sm text-proton-muted/90 font-medium leading-relaxed group-hover:text-proton-text transition-colors duration-300">
                      {step.desc}
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* EXPANDABLE FAQ SECTION */}
      <section id="faqs-section" className="py-24 px-6 border-t border-proton-border/50 bg-proton-card/20 select-none">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-proton-accent/10 text-proton-accent mb-4 border border-proton-accent/20">
              <HelpCircle size={22} />
            </div>
            <h2 className="text-3xl md:text-5xl font-black uppercase tracking-tight text-proton-text mb-4">
              {currentLocalContent.faqs_title}
            </h2>
            <p className="text-proton-muted font-medium text-sm md:text-base">
              {currentLocalContent.faqs_subtitle}
            </p>
          </div>

          <div className="space-y-4">
            {currentLocalContent.faqs.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={idx}
                  className="rounded-2xl border border-proton-border bg-proton-card overflow-hidden transition-all duration-300"
                >
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full text-left px-6 py-5 flex items-center justify-between gap-4 cursor-pointer hover:bg-proton-bg/20 transition-colors"
                  >
                    <span className="text-base font-bold text-proton-text uppercase tracking-tight leading-snug">
                      {faq.q}
                    </span>
                    <div className={cn("p-1.5 rounded-lg border border-proton-border text-proton-muted transition-transform duration-300", isOpen && "rotate-180 bg-proton-accent/10 border-proton-accent/30 text-proton-accent")}>
                      <ChevronDown size={18} />
                    </div>
                  </button>

                  <motion.div
                    initial={false}
                    animate={{
                      height: isOpen ? "auto" : 0,
                      opacity: isOpen ? 1 : 0
                    }}
                    transition={{ duration: 0.3, ease: [0.25, 1, 0.5, 1] }}
                    className="overflow-hidden bg-proton-bg/40 border-proton-border"
                  >
                    <div className="px-6 py-5 border-t border-proton-border/70">
                      <p className="text-sm font-medium leading-relaxed text-proton-muted">
                        {faq.a}
                      </p>
                    </div>
                  </motion.div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* CTA FOOTER BANNER */}
      <section id="bottom-cta-banner" className="py-24 px-6 relative overflow-hidden border-t border-proton-border/50">
        <div
          className="absolute inset-0 bg-proton-accent/5 opacity-40 blur-[40px] md:blur-[120px] pointer-events-none"
          style={{ willChange: "transform", transform: "translateZ(0)" }}
        />
        <div className="max-w-4xl mx-auto text-center relative z-10">
          <h2 className="text-3xl md:text-6xl font-black uppercase tracking-tighter text-proton-text mb-6">
            {currentLocalContent.cta_bottom_title}
          </h2>
          <p className="text-base md:text-lg text-proton-muted max-w-2xl mx-auto mb-10 leading-relaxed">
            {currentLocalContent.cta_bottom_desc}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <motion.button
              id="bottom-cta-btn"
              onClick={onGetStarted}
              whileHover={{
                scale: 1.05,
                boxShadow: "0 20px 40px rgba(0, 242, 255, 0.25)",
                borderColor: "rgba(0, 242, 255, 0.5)"
              }}
              whileTap={{ scale: 0.98 }}
              className="w-full sm:w-auto px-10 py-5 bg-proton-accent text-proton-bg rounded-2xl font-black uppercase tracking-widest text-sm cursor-pointer shadow-xl shadow-proton-accent/20 border border-proton-accent transition-all duration-300"
            >
              {currentLocalContent.cta_bottom_btn}
            </motion.button>

            {onExploreMarket && (
              <motion.button
                id="bottom-market-cta-btn"
                onClick={onExploreMarket}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.98 }}
                className="w-full sm:w-auto px-8 py-5 bg-proton-card/70 hover:bg-proton-card text-proton-text rounded-2xl font-black uppercase tracking-widest text-sm cursor-pointer border border-proton-border hover:border-proton-accent/50 transition-all duration-300"
              >
                {t.cta_explore_market}
              </motion.button>
            )}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer id="landing-footer" className="py-12 border-t border-proton-border/30 text-center px-6 bg-proton-bg-secondary/40">
        <div className="max-w-7xl mx-auto flex flex-col items-center gap-6">
          <div className="flex items-center gap-3 opacity-60">
            <div className="w-8 h-8 rounded-lg bg-proton-accent flex items-center justify-center text-proton-bg">
              <Zap size={18} fill="currentColor" />
            </div>
            <span className="text-sm font-black tracking-tighter uppercase whitespace-nowrap">PROTON Digital Hub</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6 text-xs font-bold uppercase tracking-widest text-proton-muted">
            {onExploreMarket && (
              <button onClick={onExploreMarket} className="hover:text-proton-text transition-colors cursor-pointer">
                {t.cta_explore_market}
              </button>
            )}
            {onExploreClips && (
              <button onClick={onExploreClips} className="hover:text-proton-text transition-colors cursor-pointer">
                {t.cta_explore_clips}
              </button>
            )}
            <button onClick={onLogin} className="hover:text-proton-text transition-colors cursor-pointer">
              {t.cta_login}
            </button>
            <button onClick={onGetStarted} className="hover:text-proton-accent transition-colors cursor-pointer">
              {t.cta_start}
            </button>
          </div>

          <p className="text-xs text-proton-muted font-mono uppercase tracking-[0.2em]">
            {t.footer_text}
          </p>
        </div>
      </footer>
    </div>
  );
};

