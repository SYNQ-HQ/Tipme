/**
 * Open roles. One typed list, no database: a role is added, changed or closed by editing this file.
 * Candidates apply by email, so TipMe stores no applicant data.
 *
 * The wording is the owner's own (1 Dec 2026, updated the same day with pay, benefits and the KPI
 * line). Anything the owner has not settled yet (the location requirement, the closing date) is
 * left out rather than published as a placeholder; a guard test fails if a bracketed placeholder
 * is ever added.
 * Kept free of imports so a plain node test can load it.
 */
export type CareerList = {
  heading: string;
  intro?: string;
  items: string[];
};

export type CareerRole = {
  slug: string;
  title: string;
  team: string;
  reportsTo: string;
  employmentType: string;
  location: string;
  /** ISO date (YYYY-MM-DD). */
  interviewsBegin: string;
  /** ISO date (YYYY-MM-DD) of the last day to apply; omitted while there is no closing date. */
  closesOn?: string;
  /** ISO date (YYYY-MM-DD) the role was first posted. */
  datePosted: string;
  summary: string[];
  doing: CareerList;
  who: CareerList;
  nice: CareerList;
  success: {
    heading: string;
    intro: string;
    rows: { when: string; expect: string }[];
    /** Said after the table. */
    note?: string;
  };
  offer: CareerList;
  apply: {
    heading: string;
    intro: string;
    steps: string[];
    /** Said before the link to the home page. */
    learnMore: string;
    closing: string;
  };
  applyEmail: string;
  /** The start of the subject line; the candidate adds their name. */
  applySubject: string;
};

export const CAREER_ROLES: readonly CareerRole[] = [
  {
    slug: 'business-relationship-manager',
    title: 'Business Relationship Manager (BRM)',
    team: 'Growth and Partnerships',
    reportsTo: 'Head of Growth',
    employmentType: 'Contract, renewable every 3 months',
    location: 'Uyo, Nigeria / Remote',
    interviewsBegin: '2026-12-07',
    datePosted: '2026-12-01',
    summary: [
      'TipMe is hiring a Business Relationship Manager (BRM) to bring the right people and organisations onto the platform and keep them growing with us.',
      'TipMe is a giving and appreciation platform built for Africa: one page, unlimited possibilities. We are building the future of how people say thank you, support what they believe in and get recognised for it.',
      'As our BRM, you are the face of TipMe to the people and businesses who use it. You will find them, win them, onboard them and build lasting relationships that turn into active, loyal users and real revenue. You will also carry what you hear in the field back to our product and leadership team.',
    ],
    doing: {
      heading: 'What you will do',
      intro:
        "You own the relationship with TipMe's partners and key users, from first conversation to long-term growth.",
      items: [
        'Find and win. Identify and approach creators, businesses, communities, churches, NGOs and institutions that fit TipMe, and pitch the platform with confidence.',
        'Onboard. Walk new partners through setting up their TipMe page, so they are live and receiving support quickly.',
        'Build relationships. Be the named contact for your accounts: check in regularly, solve problems fast and understand what each partner needs to succeed.',
        'Drive activation and growth. Help partners promote their page, run campaigns and events, and grow the amount and frequency of giving they receive.',
        'Retain. Spot partners going quiet early, find out why and bring them back.',
        'Report and forecast. Keep your pipeline and accounts up to date, and report weekly on targets, wins, risks and revenue.',
        'Represent the market. Share partner feedback, objections and ideas with product and leadership, and help shape what we build next.',
        'Show up for TipMe. Attend events, speak at meetups and be present where our users are, online and in person.',
      ],
    },
    who: {
      heading: 'Who you are',
      intro:
        'You are a persuasive, organised relationship builder who is comfortable with targets and genuinely enjoys helping people succeed.',
      items: [
        'One to two years in business development, account management, partnerships, sales or customer success, ideally in fintech, payments, media, creator or digital products',
        'A track record of meeting or beating targets, with examples you can share',
        'Excellent spoken and written communication in English; additional Nigerian languages are a plus',
        'Confident presenting to individuals, small teams and senior decision-makers',
        'Strong follow-through: you keep a pipeline, log your work and never let a lead go cold',
        'Comfortable with digital tools: CRM, spreadsheets, WhatsApp and social platforms, and quick to learn new ones',
        'Resilient and self-driven, able to work with little structure in an early-stage company',
        "A degree or equivalent practical experience; a bachelor's degree is preferred but not required",
      ],
    },
    nice: {
      heading: 'Nice to have',
      items: [
        'Existing network among creators, church and community leaders, SMEs or NGOs',
        'Experience at a startup, or in a role where you built the process yourself',
        'Familiarity with tipping, crowdfunding, donations or social commerce',
        'Basic understanding of mobile payments and the African fintech landscape',
        'A portfolio of campaigns, partnerships or deals you have led',
      ],
    },
    success: {
      heading: 'What success looks like',
      intro:
        'In your first 90 days, you are expected to be fully ramped, closing partners and reporting with confidence.',
      rows: [
        {
          when: 'First 7 days',
          expect:
            'Learn the product end to end, shadow onboarding calls, and build your target list and pipeline',
        },
        {
          when: 'By day 15',
          expect:
            'Run your own outreach and onboarding, with your first partners live on TipMe',
        },
        {
          when: 'By day 30',
          expect:
            'Hit your agreed onboarding and activation targets, with a weekly report and clear feedback from the field',
        },
      ],
      note: 'KPIs for your role will be agreed with you in your first week.',
    },
    offer: {
      heading: 'What we offer',
      items: [
        'A competitive package: ₦70,000 – ₦100,000 plus commission / performance bonus',
        'Real ownership and visibility in an early-stage company, with direct access to the founders',
        'Room to grow into senior partnerships and growth roles as TipMe scales',
        'A mission you can be proud of: making giving and appreciation easier across Africa',
        'Benefits: Flexible work, data/transport allowance, equipment',
      ],
    },
    apply: {
      heading: 'How to apply',
      intro:
        'Email your resume to hr@usetipme.xyz. Interviews begin Monday, Dec 7, 2026.',
      steps: [
        'Send your resume and a portfolio of your work to hr@usetipme.xyz, with "BRM Application" and your name in the subject line.',
        'Tell us in a few lines why TipMe, and share one deal, partnership or campaign you are proud of.',
        'We review applications and invite shortlisted candidates to interview.',
        'Interviews begin on the date above, and we will contact you directly to schedule yours.',
      ],
      learnMore: 'Learn more about us at',
      closing: 'Together, we build bigger.',
    },
    applyEmail: 'hr@usetipme.xyz',
    applySubject: 'BRM Application – ',
  },
];
