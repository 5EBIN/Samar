// Privacy policy 1.3 wording (Sebin, round 13 part B, 2026-12-16): the promises on the page, and the code facts they rest on.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers';

const page = fs.readFileSync(path.join(ROOT, 'content/legal/privacy.mdx'), 'utf8');
const text = page.replace(/<[^>]+>/g, '');

describe('privacy policy wording', () => {
  it('says no third-party or cross-site tracking scripts, not "no tracking scripts"', () => {
    expect(text).toContain('No cookies, session recording, or third-party or cross-site tracking scripts');
    expect(text).not.toMatch(/No cookies, session recording or tracking scripts/);
  });
  it('says forms in exported websites send messages to the owner\'s chosen email or form service, never to us', () => {
    expect(text).toContain('Forms on websites you export send messages to the email or form service the site owner chose, never to us.');
    expect(text).toContain('Forms on websites you export with Localkit send messages to the email address or form service the site owner chose, never to us.');
  });
  it('promises that Global Privacy Control stops page views, and the code checks it first', () => {
    expect(text).toContain('If your browser sends Global Privacy Control, no page views are sent.');
    const src = fs.readFileSync(path.join(ROOT, 'public/va-init.js'), 'utf8');
    const body = src.slice(src.indexOf("window.va('beforeSend'"));
    expect(body.split('\n')[1]).toContain('if (navigator.globalPrivacyControl === true) return null;');
  });
  it('a site\'s form can only send to a mailto: or https address the owner gives', async () => {
    const { FORM_ACTION } = await import('@/engines/sitegen/vdom');
    expect(FORM_ACTION.test('mailto:owner@example.com')).toBe(true);
    expect(FORM_ACTION.test('https://forms.example.com/f/abc')).toBe(true);
    for (const bad of ['http://forms.example.com/f', '/api/contact', 'javascript:alert(1)', '//evil.example/x', 'data:text/html,x']) expect(FORM_ACTION.test(bad)).toBe(false);
  });
});
