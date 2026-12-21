import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  adminPin: (process.env.ADMIN_PIN || '').trim(),

  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),

  fbPageId: (process.env.FB_PAGE_ID || '1546347901890482').trim(),
  fbPageAccessToken: (process.env.FB_PAGE_ACCESS_TOKEN || '').trim(),
  fbVerifyToken: (process.env.FB_VERIFY_TOKEN || 'campusfix_bd_verify_2026').trim(),
  fbAppSecret: (process.env.FB_APP_SECRET || '').trim(),
  fbGraphVersion: (process.env.FB_GRAPH_VERSION || 'v22.0').trim(),

  smsApiKey: (process.env.BULKSMSBD_API_KEY || '').trim(),
  smsSenderId: (process.env.BULKSMSBD_SENDER_ID || '').trim(),
  smsApiUrl: (process.env.BULKSMSBD_API_URL || 'http://bulksmsbd.net/api/smsapi').trim(),

  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
  telegramChatId: (process.env.TELEGRAM_CHAT_ID || '').trim(),

  dataFilePath: process.env.DATA_FILE_PATH
    ? path.resolve(process.env.DATA_FILE_PATH)
    : path.join(ROOT_DIR, 'data', 'store.json')
};

export const DEFAULT_STORE_DATA = {
  settings: {
    pageName: 'CampusFix BD',
    pageUrl: 'https://www.facebook.com/profile.php?id=61597622609915',
    pageId: '1546347901890482',
    portalUrl: 'https://campusfix-bd.vercel.app',
    architectureUrl: 'https://campusfix-bd.vercel.app/architecture',
    businessCategory: 'Software / Smart Campus Problem Management Platform',
    tagline: 'One Platform. Every Campus. Better Universities.',
    contactEmail: 'jannat091911@gmail.com',
    contactPhone: '',
    deliveryArea: 'ঢাকা, চট্টগ্রাম, রাজশাহী, খুলনা ও সিলেট (সারা বাংলাদেশের বিশ্ববিদ্যালয়)',
    deliveryCharge: 0,
    currency: 'টাকা',
    welcomeMessage:
      'আসসালামু আলাইকুম! CampusFix BD-তে স্বাগতম। আমরা বাংলাদেশের বিশ্ববিদ্যালয়গুলোর জন্য Privacy-focused Smart Campus Problem Management Platform (AI Triage + Live Tracking) প্রদান করি। আমাদের প্যাকেজ, ফ্রি পাইলট ডেমো বা যেকোনো তথ্য জানতে মেসেজ করুন!',
    commentAutoReply:
      'ধন্যবাদ কমেন্ট করার জন্য! CampusFix BD-এর বিস্তারিত তথ্য, প্যাকেজ ও ফ্রি পাইলট ডেমোর মেনু আপনার ইনবক্সে পাঠিয়ে দেওয়া হয়েছে। অনুগ্রহ করে ইনবক্স চেক করুন।',
    spamKeywords: [
      'বাজে',
      'ভুয়া',
      'ফ্রড',
      'স্ক্যাম',
      'চিটার',
      'fake',
      'scam',
      'fraud',
      'cheat',
      'spam',
      'nonsense',
      'ফালতু',
      'চোর',
      'ধোঁকাবাজ'
    ]
  },
  products: [
    {
      id: 'cf-pilot-demo',
      name: 'ফ্রি পাইলট ডেমো (Free Pilot Demo)',
      aliases: ['pilot', 'demo', 'free demo', 'পাইলট', 'ডেমো', 'ফ্রি ডেমো'],
      category: 'ডেমো ও পাইলট',
      price: 0,
      unit: '১৪ দিনের ট্রায়াল',
      inStock: true,
      alternativeId: 'cf-dept-starter',
      description: 'আপনার বিশ্ববিদ্যালয় বা ডিপার্টমেন্টের জন্য লাইভ পাইলট ডেমো, AI Triage ও অ্যানোনিমাস রিপোর্টিং টেস্ট।'
    },
    {
      id: 'cf-dept-starter',
      name: 'ডিপার্টমেন্টাল স্টার্টার প্ল্যান',
      aliases: ['starter', 'department', 'ডিপার্টমেন্ট', 'স্টার্টার'],
      category: 'ক্যাম্পাস প্যাকেজ',
      price: 5000,
      unit: 'মাসিক',
      inStock: true,
      alternativeId: 'cf-pilot-demo',
      description: 'একটি ফ্যাকাল্টি বা ডিপার্টমেন্টের জন্য স্টুডেন্ট পোর্টাল, অ্যানোনিমাস রিপোর্টিং ও লাইভ ট্র্যাকিং।'
    },
    {
      id: 'cf-standard-uni',
      name: 'স্ট্যান্ডার্ড ইউনিভার্সিটি প্ল্যান',
      aliases: ['standard', 'university', 'campus plan', 'স্ট্যান্ডার্ড', 'ইউনিভার্সিটি'],
      category: 'ক্যাম্পাস প্যাকেজ',
      price: 15000,
      unit: 'মাসিক',
      inStock: true,
      alternativeId: 'cf-dept-starter',
      description: 'সম্পূর্ণ বিশ্ববিদ্যালয়ের জন্য Role-based access (Student, Dept, Admin), AI Triage ও ডিপার্টমেন্ট রাউটিং।'
    },
    {
      id: 'cf-enterprise',
      name: 'এন্টারপ্রাইজ ন্যাশনাল প্ল্যান',
      aliases: ['enterprise', 'national', 'multi campus', 'এন্টারপ্রাইজ'],
      category: 'ক্যাম্পাস প্যাকেজ',
      price: 35000,
      unit: 'মাসিক',
      inStock: true,
      alternativeId: 'cf-standard-uni',
      description: 'মাল্টি-ক্যাম্পাস অ্যানালিটিক্স, কাস্টম ডোমেইন, ডেডিকেটেড সাপোর্ট ও ন্যাশনাল ইনসাইটস ড্যাশবোর্ড।'
    },
    {
      id: 'cf-ai-addon',
      name: 'AI ট্রায়াজ ও অ্যানালিটিক্স অ্যাড-অন',
      aliases: ['ai triage', 'analytics', 'addon', 'এআই', 'অ্যানালিটিক্স'],
      category: 'অ্যাড-অন ও সেটআপ',
      price: 4000,
      unit: 'এককালীন',
      inStock: true,
      alternativeId: 'cf-onboarding',
      description: 'অটোমেটিক ক্যাটাগরাইজেশন, প্রায়োরিটি স্কোরিং ও অ্যাডমিন ইনসাইটস রিপোর্ট সেটআপ।'
    },
    {
      id: 'cf-onboarding',
      name: 'অন-ক্যাম্পাস ট্রেনিং ও সেটআপ',
      aliases: ['training', 'onboarding', 'setup', 'ট্রেনিং', 'সেটআপ'],
      category: 'অ্যাড-অন ও সেটআপ',
      price: 8000,
      unit: 'এককালীন',
      inStock: false,
      alternativeId: 'cf-pilot-demo',
      description: 'বিশ্ববিদ্যালয়ে সরাসরি অ্যাডমিন ও ডিপার্টমেন্ট টিমকে ট্রেনিং এবং ফুল সিস্টেম সেটআপ।'
    }
  ],
  orders: [],
  conversations: {},
  notificationLogs: []
};
