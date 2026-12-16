export type LandingLanguage = 'en' | 'ka';

export interface CapabilityItem {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  description: string;
  actionLabel?: string;
  actionTarget?: 'market' | 'clips' | 'signup';
  layout: 'wide' | 'standard' | 'tall' | 'band';
}

export interface AudienceColumn {
  role: string;
  summary: string;
  bullets: string[];
  actionLabel: string;
  actionTarget: 'market' | 'clips' | 'signup';
}

export interface PlatformSurface {
  id: 'market' | 'clips' | 'chat';
  tabLabel: string;
  title: string;
  description: string;
  highlights: string[];
  actionLabel: string;
  actionTarget: 'market' | 'clips' | 'signup';
}

export interface ProcessStep {
  number: string;
  title: string;
  description: string;
}

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface LandingCopy {
  nav: {
    brand: string;
    explore: string;
    capabilities: string;
    howItWorks: string;
    faq: string;
    signIn: string;
    joinFree: string;
    menuOpen: string;
    menuClose: string;
  };
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    tertiaryCta: string;
    note: string;
  };
  capabilitiesSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: CapabilityItem[];
  };
  audiencesSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    columns: AudienceColumn[];
  };
  exploreSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    surfaces: PlatformSurface[];
  };
  howItWorksSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    steps: ProcessStep[];
    disclosureTitle: string;
    disclosureText: string;
  };
  faqSection: {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: FaqEntry[];
  };
  finalCta: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
  };
  footer: {
    brand: string;
    tagline: string;
    explore: string;
    marketHub: string;
    clips: string;
    signIn: string;
    joinFree: string;
    privacy: string;
    terms: string;
    copyright: string;
  };
  preview: {
    caption: string;
    tabMarket: string;
    tabClips: string;
    tabChat: string;
    marketHeading: string;
    marketFilterAll: string;
    marketFilterDigital: string;
    marketFilterServices: string;
    marketSampleItems: Array<{
      category: string;
      title: string;
      meta: string;
      priceLabel: string;
    }>;
    marketAction: string;
    clipsHeading: string;
    clipsBadge: string;
    clipsSampleTitle: string;
    clipsSampleMeta: string;
    clipsLinkedLabel: string;
    clipsAction: string;
    chatHeading: string;
    chatMeta: string;
    chatMessages: Array<{
      sender: 'buyer' | 'seller';
      label: string;
      text: string;
    }>;
    chatNotice: string;
    chatAction: string;
  };
}

export const LANDING_CONTENT: Record<LandingLanguage, LandingCopy> = {
  en: {
    nav: {
      brand: 'PROTON Digital Hub',
      explore: 'Explore',
      capabilities: 'Capabilities',
      howItWorks: 'How It Works',
      faq: 'FAQ',
      signIn: 'Sign In',
      joinFree: 'Join Free',
      menuOpen: 'Open menu',
      menuClose: 'Close menu',
    },
    hero: {
      eyebrow: 'Global Peer-to-Peer Digital Hub',
      title: 'One open hub to create, discover, and trade.',
      subtitle:
        'PROTON brings together digital products, freelance services, collaborative projects, short video clips, and direct communication in a single workspace.',
      primaryCta: 'Create Free Account',
      secondaryCta: 'Explore Market Hub',
      tertiaryCta: 'Explore Clips',
      note: 'Open guest browsing across Market Hub and Clips. Direct peer-to-peer communication with 0% platform commission.',
    },
    capabilitiesSection: {
      eyebrow: 'What You Can Do With PROTON',
      title: 'Six connected workflows built around real exchange.',
      subtitle:
        'Publish offerings, demonstrate work visually through clips, and negotiate terms directly with buyers or collaborators worldwide.',
      items: [
        {
          id: 'digital-products',
          index: '01',
          title: 'Digital Products & Assets',
          subtitle: 'Templates, codebases, creative kits',
          description:
            'List downloadable UI systems, software utilities, documentation packs, or media assets so buyers can inspect details and reach out directly.',
          actionLabel: 'Browse Market Hub',
          actionTarget: 'market',
          layout: 'wide',
        },
        {
          id: 'services-freelance',
          index: '02',
          title: 'Services & Freelance',
          subtitle: 'Design, engineering, consulting',
          description:
            'Present specialized skills with clear scope descriptions and let clients initiate project conversations without intermediary fees.',
          actionLabel: 'View Services',
          actionTarget: 'market',
          layout: 'standard',
        },
        {
          id: 'projects-collaboration',
          index: '03',
          title: 'Projects & Collaboration',
          subtitle: 'Co-building & shared initiatives',
          description:
            'Publish active product concepts or technical initiatives to find contributors, organize milestones, and coordinate in one hub.',
          actionLabel: 'Start a Project',
          actionTarget: 'signup',
          layout: 'standard',
        },
        {
          id: 'physical-goods-rentals',
          index: '04',
          title: 'Physical Goods & Rentals',
          subtitle: 'Hardware, gear, equipment',
          description:
            'Offer physical equipment for sale or rental with category filters, location context, and direct buyer-to-owner coordination.',
          actionLabel: 'Explore Listings',
          actionTarget: 'market',
          layout: 'standard',
        },
        {
          id: 'short-video-clips',
          index: '05',
          title: 'Short Video Clips',
          subtitle: 'Product demos & creator reels',
          description:
            'Share concise vertical videos showing real prototypes, creative processes, or product walkthroughs linked straight to Market Hub listings.',
          actionLabel: 'Explore Clips',
          actionTarget: 'clips',
          layout: 'tall',
        },
        {
          id: 'direct-communication',
          index: '06',
          title: 'Direct Communication',
          subtitle: 'Order inquiries & real-time chat',
          description:
            'Message sellers, creators, and specialists directly inside PROTON to clarify requirements, agree on delivery, and manage order discussions.',
          actionLabel: 'Create Free Account',
          actionTarget: 'signup',
          layout: 'band',
        },
      ],
    },
    audiencesSection: {
      eyebrow: 'Built for Different People',
      title: 'Structured around how independent makers and buyers actually work.',
      subtitle:
        'Whether you publish digital assets, deliver client services, or source talent and tools, PROTON keeps the path direct.',
      columns: [
        {
          role: 'Creators & Digital Makers',
          summary: 'Turn finished work and creative demos into discoverable listings.',
          bullets: [
            'Showcase digital work across clear product categories.',
            'Share creative content through linked short video clips.',
            'Reach potential buyers without platform commission cuts.',
          ],
          actionLabel: 'Start Publishing',
          actionTarget: 'signup',
        },
        {
          role: 'Freelancers & Specialists',
          summary: 'Present your expertise clearly and speak with clients one-to-one.',
          bullets: [
            'Present services with structured scope and pricing notes.',
            'Connect with potential clients through direct chat.',
            'Discuss projects directly before agreeing on deliverables.',
          ],
          actionLabel: 'Offer a Service',
          actionTarget: 'signup',
        },
        {
          role: 'Buyers & Collaborators',
          summary: 'Browse openly as a guest before creating an account.',
          bullets: [
            'Discover products and services across digital and physical categories.',
            'Explore creators through real product previews and clips.',
            'Communicate directly with sellers to confirm terms.',
          ],
          actionLabel: 'Explore Market Hub',
          actionTarget: 'market',
        },
      ],
    },
    exploreSection: {
      eyebrow: 'Explore the Platform',
      title: 'Three core surfaces working together.',
      subtitle:
        'Switch between discovery, short-form product video, and direct messaging to see how listings move from browsing to conversation.',
      surfaces: [
        {
          id: 'market',
          tabLabel: 'Market Hub',
          title: 'Market Hub',
          description:
            'Filter digital products, services, collaborative projects, and physical rentals in an open catalog accessible even before signing in.',
          highlights: [
            'Category separation for Products, Services, Projects, and Rentals',
            'Search, price filtering, and map/grid browsing views',
            'Public seller profiles and direct order inquiry actions',
          ],
          actionLabel: 'Explore Market Hub',
          actionTarget: 'market',
        },
        {
          id: 'clips',
          tabLabel: 'PROTON Clips',
          title: 'PROTON Clips',
          description:
            'Discover short vertical videos showcasing software demos, physical products, and creative work — connected directly to the underlying listing.',
          highlights: [
            'Open guest playback feed with creator attribution',
            'Direct links from video clips to Market Hub listings',
            'Simple clip publishing flow for registered accounts',
          ],
          actionLabel: 'Explore Clips',
          actionTarget: 'clips',
        },
        {
          id: 'chat',
          tabLabel: 'Direct Communication',
          title: 'Direct Communication',
          description:
            'Every inquiry connects buyer and seller directly inside PROTON chat and order threads — keeping negotiation transparent and personal.',
          highlights: [
            'Real-time direct messaging tied to listings and inquiries',
            'Order status tracking between both parties',
            'Direct agreement on payment method and delivery terms',
          ],
          actionLabel: 'Create Free Account',
          actionTarget: 'signup',
        },
      ],
    },
    howItWorksSection: {
      eyebrow: 'How It Works',
      title: 'From first visit to direct agreement in four clear steps.',
      subtitle:
        'No gated catalog and no middleman markups. Browse openly and step into conversation whenever you are ready.',
      steps: [
        {
          number: '01',
          title: 'Join PROTON.',
          description:
            'Browse Market Hub and Clips right away as a guest, or create a free account with email or Google when you want to publish or message.',
        },
        {
          number: '02',
          title: 'Explore or Publish.',
          description:
            'Search products, services, projects, and rentals — or list your own offerings and upload short clips linked to them.',
        },
        {
          number: '03',
          title: 'Connect Directly.',
          description:
            'Open an inquiry or direct chat thread to ask questions, verify files or availability, and align on expectations.',
        },
        {
          number: '04',
          title: 'Discuss and Complete Your Transaction.',
          description:
            'Both parties agree directly on payment and delivery methods suited to them, with 0% platform commission.',
        },
      ],
      disclosureTitle: 'Direct Peer-to-Peer Model',
      disclosureText:
        'PROTON connects buyers and sellers via direct peer-to-peer communication. At this stage, PROTON does not process in-app card payments, does not hold user funds, and does not provide escrow services — payment and delivery terms are agreed upon directly between both parties.',
    },
    faqSection: {
      eyebrow: 'FAQ',
      title: 'Straight answers about how PROTON works today.',
      subtitle: 'Clear details based directly on what is live in the platform.',
      items: [
        {
          question: 'What is PROTON Digital Hub?',
          answer:
            'PROTON Digital Hub is a web platform combining a peer-to-peer marketplace (Market Hub), short product and creator videos (PROTON Clips), direct user-to-user chat, and personal workspace tools including task organization and AI assistants.',
        },
        {
          question: 'What can I discover on PROTON?',
          answer:
            'You can browse digital products and assets, freelance services, collaborative projects, physical goods and rentals, and short video clips demonstrating products or creator work.',
        },
        {
          question: 'Can I publish my own products or services?',
          answer:
            'Yes. Once you create a free account and sign in, you can publish Market Hub listings across Products, Services, Projects, or Rentals and upload short clips linked to your offerings.',
        },
        {
          question: 'Is PROTON free to join?',
          answer:
            'Yes. Creating an account, browsing Market Hub and Clips, and publishing listings carry 0% platform commission.',
        },
        {
          question: 'How do transactions work?',
          answer:
            'Buyers and sellers connect through direct peer-to-peer communication inside PROTON to discuss scope, pricing, delivery format, and payment terms directly with each other.',
        },
        {
          question: 'Does PROTON process payments?',
          answer:
            'No. PROTON does not currently process in-app card payments, does not hold user funds, and does not provide escrow services. Both parties agree on payment and delivery methods directly.',
        },
        {
          question: 'Can I browse without creating an account?',
          answer:
            'Yes. Market Hub and PROTON Clips are accessible in guest mode without signing in. An account is only required when you want to publish a listing, upload a clip, place an order inquiry, or message another user.',
        },
      ],
    },
    finalCta: {
      eyebrow: 'Get Started',
      title: 'Your next connection starts here.',
      subtitle:
        'Join PROTON to publish listings, share clips, and collaborate directly — or browse Market Hub openly first.',
      primaryCta: 'Join PROTON',
      secondaryCta: 'Explore Market Hub',
    },
    footer: {
      brand: 'PROTON Digital Hub',
      tagline: 'Open peer-to-peer digital products, services, clips, and direct collaboration.',
      explore: 'Explore',
      marketHub: 'Market Hub',
      clips: 'Clips',
      signIn: 'Sign In',
      joinFree: 'Join Free',
      privacy: 'Privacy Policy',
      terms: 'Terms of Service',
      copyright: '© 2026 PROTON Digital Hub. All rights reserved.',
    },
    preview: {
      caption: 'Conceptual product preview illustrating PROTON catalog, clip, and chat flows.',
      tabMarket: 'Market Hub',
      tabClips: 'Clips',
      tabChat: 'Direct Chat',
      marketHeading: 'Catalog & Categories',
      marketFilterAll: 'All',
      marketFilterDigital: 'Digital',
      marketFilterServices: 'Services',
      marketSampleItems: [
        {
          category: 'Digital Asset',
          title: 'Modular UI Component Library',
          meta: 'Design files · Instant download link',
          priceLabel: 'Direct P2P',
        },
        {
          category: 'Service',
          title: 'Full-Stack API Architecture Audit',
          meta: 'Technical review · Fixed scope',
          priceLabel: 'Custom quote',
        },
        {
          category: 'Project',
          title: 'Open Audio Plugin Collaboration',
          meta: 'Co-build · Seeking UI partner',
          priceLabel: 'Open brief',
        },
      ],
      marketAction: 'Open Market Hub',
      clipsHeading: 'Short Product Walkthroughs',
      clipsBadge: '9:16 Clip Preview',
      clipsSampleTitle: 'Component Token Workflow Demo',
      clipsSampleMeta: 'Creator demo · Linked to Market Hub listing',
      clipsLinkedLabel: 'Linked listing: Modular UI Component Library',
      clipsAction: 'Open Clips',
      chatHeading: 'Direct Inquiry Thread',
      chatMeta: 'Peer-to-peer conversation · 0% platform commission',
      chatMessages: [
        {
          sender: 'buyer',
          label: 'Buyer inquiry',
          text: 'Hi, does the component pack include Figma variables and TypeScript tokens?',
        },
        {
          sender: 'seller',
          label: 'Creator reply',
          text: 'Yes — both are included. Let us confirm delivery format and payment method directly here.',
        },
      ],
      chatNotice: 'Terms agreed directly between parties',
      chatAction: 'Create Free Account',
    },
  },
  ka: {
    nav: {
      brand: 'PROTON Digital Hub',
      explore: 'აღმოჩენა',
      capabilities: 'შესაძლებლობები',
      howItWorks: 'როგორ მუშაობს',
      faq: 'კითხვები',
      signIn: 'შესვლა',
      joinFree: 'უფასო რეგისტრაცია',
      menuOpen: 'მენიუს გახსნა',
      menuClose: 'მენიუს დახურვა',
    },
    hero: {
      eyebrow: 'გლობალური Peer-to-Peer ციფრული ჰაბი',
      title: 'ერთი ღია სივრცე შექმნისთვის, აღმოჩენისა და გაცვლისთვის.',
      subtitle:
        'PROTON ერთ სივრცეში აერთიანებს ციფრულ პროდუქტებს, ფრილანს სერვისებს, ერთობლივ პროექტებს, მოკლე ვიდეო კლიპებსა და პირდაპირ კომუნიკაციას.',
      primaryCta: 'შექმენი უფასო ანგარიში',
      secondaryCta: 'მარკეტის დათვალიერება',
      tertiaryCta: 'კლიპების ნახვა',
      note: 'Market Hub და კლიპები ღიაა სტუმრის რეჟიმში. პირდაპირი peer-to-peer კომუნიკაცია 0% პლატფორმის საკომისიოთი.',
    },
    capabilitiesSection: {
      eyebrow: 'რისი გაკეთება შეგიძლია PROTON-ში',
      title: 'ექვსი ურთიერთდაკავშირებული მიმართულება რეალური გაცვლისთვის.',
      subtitle:
        'განათავსე პროდუქტები და სერვისები, აჩვენე ნამუშევარი ვიდეო კლიპით და შეათანხმე პირობები უშუალოდ მყიდველთან ან პარტნიორთან.',
      items: [
        {
          id: 'digital-products',
          index: '01',
          title: 'ციფრული პროდუქტები და აქტივები',
          subtitle: 'შაბლონები, კოდი, კრეატიული ნაკრებები',
          description:
            'განათავსე UI სისტემები, პროგრამული ხელსაწყოები, დოკუმენტაცია ან მედია აქტივები მკაფიო აღწერით და პირდაპირი კავშირის შესაძლებლობით.',
          actionLabel: 'მარკეტის დათვალიერება',
          actionTarget: 'market',
          layout: 'wide',
        },
        {
          id: 'services-freelance',
          index: '02',
          title: 'სერვისები და ფრილანსი',
          subtitle: 'დიზაინი, ინჟინერია, კონსულტაცია',
          description:
            'წარადგინე პროფესიული სერვისები მკაფიო სამუშაო ჩარჩოთი და დაუკავშირდი დამკვეთებს შუამავალი საკომისიოების გარეშე.',
          actionLabel: 'სერვისების ნახვა',
          actionTarget: 'market',
          layout: 'standard',
        },
        {
          id: 'projects-collaboration',
          index: '03',
          title: 'პროექტები და კოლაბორაცია',
          subtitle: 'ერთობლივი შექმნა და ინიციატივები',
          description:
            'გააზიარე აქტიური პროექტები და ტექნიკური იდეები პარტნიორების საპოვნელად და სამუშაოს ერთ სივრცეში კოორდინაციისთვის.',
          actionLabel: 'პროექტის დაწყება',
          actionTarget: 'signup',
          layout: 'standard',
        },
        {
          id: 'physical-goods-rentals',
          index: '04',
          title: 'ფიზიკური ნივთები და ქირავნობა',
          subtitle: 'აპარატურა, ტექნიკა, აღჭურვილობა',
          description:
            'შესთავაზე ფიზიკური ნივთები ან ტექნიკის გაქირავება კატეგორიების ფილტრით და მფლობელთან პირდაპირი შეთანხმებით.',
          actionLabel: 'განცხადებების ნახვა',
          actionTarget: 'market',
          layout: 'standard',
        },
        {
          id: 'short-video-clips',
          index: '05',
          title: 'მოკლე ვიდეო კლიპები',
          subtitle: 'დემო ვიდეოები და შემოქმედებითი კლიპები',
          description:
            'გააზიარე ვერტიკალური ვიდეო კლიპები პროდუქტის დემონსტრაციისთვის, რომლებიც პირდაპირ უკავშირდება Market Hub-ის განცხადებებს.',
          actionLabel: 'კლიპების ნახვა',
          actionTarget: 'clips',
          layout: 'tall',
        },
        {
          id: 'direct-communication',
          index: '06',
          title: 'პირდაპირი კომუნიკაცია',
          subtitle: 'შეკვეთების განხილვა და ჩატი',
          description:
            'ესაუბრე გამყიდველებს, შემქმნელებსა და სპეციალისტებს პირდაპირ PROTON-ის ჩატში პირობებისა და მიწოდების შესათანხმებლად.',
          actionLabel: 'შექმენი უფასო ანგარიში',
          actionTarget: 'signup',
          layout: 'band',
        },
      ],
    },
    audiencesSection: {
      eyebrow: 'შექმნილია სხვადასხვა მომხმარებლისთვის',
      title: 'აგებულია იმის მიხედვით, როგორ მუშაობენ შემქმნელები, ფრილანსერები და მყიდველები.',
      subtitle:
        'მიუხედავად იმისა, ციფრულ პროდუქტს ქმნი, სერვისს სთავაზობ თუ საჭირო რესურსს ეძებ, PROTON გზას პირდაპირს ტოვებს.',
      columns: [
        {
          role: 'შემქმნელები და ავტორები',
          summary: 'აქციე მზა ნამუშევრები და დემო ვიდეოები აღმოჩენად განცხადებებად.',
          bullets: [
            'წარადგინე ციფრული ნამუშევრები შესაბამის კატეგორიებში.',
            'გააზიარე შემოქმედებითი კონტენტი მოკლე ვიდეო კლიპებით.',
            'მიაწვდინე ხმა პოტენციურ მყიდველებს პლატფორმის საკომისიოს გარეშე.',
          ],
          actionLabel: 'დაიწყე გამოქვეყნება',
          actionTarget: 'signup',
        },
        {
          role: 'ფრილანსერები და სპეციალისტები',
          summary: 'წარადგინე შენი გამოცდილება მკაფიოდ და ესაუბრე დამკვეთებს პირისპირ.',
          bullets: [
            'წარადგინე სერვისები ნათელი აღწერითა და პირობებით.',
            'დაუკავშირდი პოტენციურ კლიენტებს პირდაპირი ჩატით.',
            'განიხილე პროექტები უშუალოდ შეთანხმებამდე.',
          ],
          actionLabel: 'შესთავაზე სერვისი',
          actionTarget: 'signup',
        },
        {
          role: 'მყიდველები და პარტნიორები',
          summary: 'დაათვალიერე ღიად სტუმრის რეჟიმში რეგისტრაციამდე.',
          bullets: [
            'აღმოაჩინე პროდუქტები და სერვისები სხვადასხვა კატეგორიაში.',
            'გაიცანი შემქმნელები პროდუქტის კლიპებითა და განცხადებებით.',
            'დაუკავშირდი პირდაპირ პირობების დასაზუსტებლად.',
          ],
          actionLabel: 'მარკეტის დათვალიერება',
          actionTarget: 'market',
        },
      ],
    },
    exploreSection: {
      eyebrow: 'გაიცანი პლატფორმა',
      title: 'სამი ძირითადი სივრცე ერთიან ეკოსისტემაში.',
      subtitle:
        'გადართე მოდულებს შორის, რათა ნახო, როგორ უკავშირდება კატალოგი, მოკლე ვიდეოები და პირდაპირი კომუნიკაცია ერთმანეთს.',
      surfaces: [
        {
          id: 'market',
          tabLabel: 'Market Hub',
          title: 'Market Hub',
          description:
            'გაფილტრე ციფრული პროდუქტები, სერვისები, პროექტები და ფიზიკური ნივთები ღია კატალოგში, რომელიც სტუმრისთვისაც ხელმისაწვდომია.',
          highlights: [
            'მკაფიო კატეგორიები: პროდუქტები, სერვისები, პროექტები, ქირავნობა',
            'ძებნა, ფასის ფილტრაცია და ბადის/რუკის ხედები',
            'საჯარო პროფილები და პირდაპირი შეკვეთის მოთხოვნა',
          ],
          actionLabel: 'მარკეტის დათვალიერება',
          actionTarget: 'market',
        },
        {
          id: 'clips',
          tabLabel: 'PROTON კლიპები',
          title: 'PROTON კლიპები',
          description:
            'უყურე მოკლე ვერტიკალურ ვიდეოებს პროდუქტების დემოებით და გადადი პირდაპირ მასთან დაკავშირებულ Market Hub-ის განცხადებაზე.',
          highlights: [
            'სტუმრისთვის ღია ვიდეო ფიდი ავტორის მითითებით',
            'პირდაპირი ბმული კლიპიდან შესაბამის განცხადებაზე',
            'მარტივი ატვირთვის ნაკადი რეგისტრირებული მომხმარებლისთვის',
          ],
          actionLabel: 'კლიპების ნახვა',
          actionTarget: 'clips',
        },
        {
          id: 'chat',
          tabLabel: 'პირდაპირი კომუნიკაცია',
          title: 'პირდაპირი კომუნიკაცია',
          description:
            'ყველა მოთხოვნა აკავშირებს მყიდველსა და გამყიდველს პირდაპირ PROTON-ის ჩატში — გამჭვირვალე მოლაპარაკებისთვის შუამავლის გარეშე.',
          highlights: [
            'რეალურ დროში შეტყობინებები განცხადებების ირგვლივ',
            'შეკვეთის სტატუსის თვალყურის დევნება ორივე მხარისთვის',
            'გადახდისა და მიწოდების პირობებზე უშუალო შეთანხმება',
          ],
          actionLabel: 'შექმენი უფასო ანგარიში',
          actionTarget: 'signup',
        },
      ],
    },
    howItWorksSection: {
      eyebrow: 'როგორ მუშაობს',
      title: 'პირველი ვიზიტიდან შეთანხმებამდე ოთხ მარტივ ნაბიჯში.',
      subtitle:
        'დახურული კედლებისა და შუამავლის საკომისიოს გარეშე — დაათვალიერე თავისუფლად და დაიწყე საუბარი მაშინ, როცა მზად იქნები.',
      steps: [
        {
          number: '01',
          title: 'შემოუერთდი PROTON-ს.',
          description:
            'დაათვალიერე Market Hub და კლიპები სტუმრის რეჟიმში, ან შექმენი უფასო ანგარიში ელფოსტით ან Google-ით.',
        },
        {
          number: '02',
          title: 'აღმოაჩინე ან გამოაქვეყნე.',
          description:
            'მოძებნე პროდუქტები, სერვისები და პროექტები — ან განათავსე საკუთარი შეთავაზებები და დაკავშირებული კლიპები.',
        },
        {
          number: '03',
          title: 'დაუკავშირდი პირდაპირ.',
          description:
            'გახსენი ჩატი ან შეკვეთის მოთხოვნა დეტალების დასაზუსტებლად და სამუშაო პირობებზე მოსალაპარაკებლად.',
        },
        {
          number: '04',
          title: 'განიხილეთ და დაასრულეთ გარიგება.',
          description:
            'მხარეები თავად თანხმდებიან გადახდისა და მიწოდების ფორმატზე, 0% პლატფორმის საკომისიოთი.',
        },
      ],
      disclosureTitle: 'პირდაპირი Peer-to-Peer მოდელი',
      disclosureText:
        'PROTON აკავშირებს მყიდველებსა და გამყიდველებს პირდაპირი peer-to-peer კომუნიკაციით. ამ ეტაპზე PROTON არ ამუშავებს ბარათით გადახდებს პლატფორმის შიგნით, PROTON არ ფლობს მომხმარებლის თანხებს და არ უზრუნველყოფს Escrow მომსახურებას — გადახდისა და მიწოდების პირობებზე მომხმარებლები ერთმანეთთან თანხმდებიან.',
    },
    faqSection: {
      eyebrow: 'ხშირად დასმული კითხვები',
      title: 'ზუსტი პასუხები იმაზე, თუ როგორ მუშაობს PROTON დღეს.',
      subtitle: 'ინფორმაცია ეფუძნება მხოლოდ პლატფორმაში რეალურად არსებულ ფუნქციონალს.',
      items: [
        {
          question: 'რა არის PROTON Digital Hub?',
          answer:
            'PROTON Digital Hub არის ვებ-პლატფორმა, რომელიც აერთიანებს peer-to-peer მარკეტს (Market Hub), მოკლე ვიდეო კლიპებს (PROTON Clips), პირდაპირ ჩატსა და სამუშაო სივრცის ხელსაწყოებს.',
        },
        {
          question: 'რისი აღმოჩენა შემიძლია PROTON-ზე?',
          answer:
            'შეგიძლიათ აღმოაჩინოთ ციფრული პროდუქტები და აქტივები, ფრილანს სერვისები, ერთობლივი პროექტები, ფიზიკური ნივთები და ქირავნობა, ასევე მოკლე ვიდეო კლიპები.',
        },
        {
          question: 'შემიძლია საკუთარი პროდუქტების ან სერვისების გამოქვეყნება?',
          answer:
            'დიახ. უფასო ანგარიშის შექმნისა და შესვლის შემდეგ შეგიძლიათ გამოაქვეყნოთ განცხადებები Market Hub-ში და ატვირთოთ დაკავშირებული მოკლე კლიპები.',
        },
        {
          question: 'უფასოა თუ არა PROTON-ზე რეგისტრაცია?',
          answer:
            'დიახ. ანგარიშის შექმნა, მარკეტისა და კლიპების დათვალიერება და განცხადებების გამოქვეყნება უფასოა (0% პლატფორმის საკომისიო).',
        },
        {
          question: 'როგორ მუშაობს გარიგებები?',
          answer:
            'მყიდველები და გამყიდველები ერთმანეთს უკავშირდებიან პირდაპირი peer-to-peer კომუნიკაციით PROTON-ის შიგნით, რათა შეათანხმონ სამუშაოს მოცულობა, ფასი, მიწოდება და გადახდა.',
        },
        {
          question: 'ამუშავებს თუ არა PROTON გადახდებს?',
          answer:
            'არა. PROTON ამ ეტაპზე არ ამუშავებს ბარათით გადახდებს პლატფორმის შიგნით, PROTON არ ფლობს მომხმარებლის თანხებს და არ უზრუნველყოფს Escrow მომსახურებას. გადახდასა და მიწოდებაზე მხარეები თავად თანხმდებიან.',
        },
        {
          question: 'შემიძლია დათვალიერება ანგარიშის შექმნის გარეშე?',
          answer:
            'დიახ. Market Hub და PROTON კლიპები ხელმისაწვდომია სტუმრის რეჟიმში რეგისტრაციის გარეშე. ანგარიში მხოლოდ განცხადების დამატების, კლიპის ატვირთვის, შეკვეთის ან მიწერის დროს გჭირდებათ.',
        },
      ],
    },
    finalCta: {
      eyebrow: 'დაწყება',
      title: 'შენი შემდეგი კავშირი აქ იწყება.',
      subtitle:
        'შემოუერთდი PROTON-ს განცხადებების გამოსაქვეყნებლად და პირდაპირი კომუნიკაციისთვის, ან დაათვალიერე Market Hub სტუმრის რეჟიმში.',
      primaryCta: 'შემოუერთდი PROTON-ს',
      secondaryCta: 'მარკეტის დათვალიერება',
    },
    footer: {
      brand: 'PROTON Digital Hub',
      tagline: 'ღია peer-to-peer ციფრული პროდუქტები, სერვისები, კლიპები და პირდაპირი თანამშრომლობა.',
      explore: 'აღმოჩენა',
      marketHub: 'Market Hub',
      clips: 'კლიპები',
      signIn: 'შესვლა',
      joinFree: 'უფასო რეგისტრაცია',
      privacy: 'კონფიდენციალურობის პოლიტიკა',
      terms: 'მომსახურების პირობები',
      copyright: '© 2026 PROTON Digital Hub. ყველა უფლება დაცულია.',
    },
    preview: {
      caption: 'კონცეპტუალური პროდუქტის პრევიუ Market Hub-ის, კლიპებისა და ჩატის ნაკადების ნიმუშით.',
      tabMarket: 'Market Hub',
      tabClips: 'კლიპები',
      tabChat: 'პირდაპირი ჩატი',
      marketHeading: 'კატალოგი და კატეგორიები',
      marketFilterAll: 'ყველა',
      marketFilterDigital: 'ციფრული',
      marketFilterServices: 'სერვისები',
      marketSampleItems: [
        {
          category: 'ციფრული აქტივი',
          title: 'მოდულური UI კომპონენტების ბიბლიოთეკა',
          meta: 'დიზაინ ფაილები · პირდაპირი გადაცემა',
          priceLabel: 'პირდაპირი P2P',
        },
        {
          category: 'სერვისი',
          title: 'Full-Stack API არქიტექტურის აუდიტი',
          meta: 'ტექნიკური მიმოხილვა · შეთანხმებით',
          priceLabel: 'ინდივიდუალური',
        },
        {
          category: 'პროექტი',
          title: 'ღია აუდიო პლაგინის კოლაბორაცია',
          meta: 'ერთობლივი პროექტი · UI პარტნიორის ძიება',
          priceLabel: 'ღია მოთხოვნა',
        },
      ],
      marketAction: 'Market Hub-ის გახსნა',
      clipsHeading: 'მოკლე ვიდეო დემოები',
      clipsBadge: '9:16 კლიპის ნიმუში',
      clipsSampleTitle: 'კომპონენტების ტოკენების დემო',
      clipsSampleMeta: 'შემქმნელის დემო · მიბმულია განცხადებაზე',
      clipsLinkedLabel: 'მიბმული განცხადება: მოდულური UI კომპონენტების ბიბლიოთეკა',
      clipsAction: 'კლიპების გახსნა',
      chatHeading: 'პირდაპირი მიმოწერა',
      chatMeta: 'Peer-to-peer საუბარი · 0% საკომისიო',
      chatMessages: [
        {
          sender: 'buyer',
          label: 'მყიდველის კითხვა',
          text: 'გამარჯობა, მოყვება თუ არა ნაკრებს Figma-ს ცვლადები და TypeScript ტოკენები?',
        },
        {
          sender: 'seller',
          label: 'ავტორის პასუხი',
          text: 'დიახ, ორივე შედის. შეგვიძლია აქვე შევათანხმოთ მიწოდების ფორმატი და გადახდის წესი.',
        },
      ],
      chatNotice: 'პირობები თანხმდება უშუალოდ მხარეებს შორის',
      chatAction: 'შექმენი უფასო ანგარიში',
    },
  },
};
