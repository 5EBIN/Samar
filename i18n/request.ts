import { getRequestConfig } from 'next-intl/server';
import en from '@/messages/en.json';

// English only for now; no locale prefix in URLs (routes come from manifest/routes.json).
export default getRequestConfig(async () => ({ locale: 'en', messages: en }));
