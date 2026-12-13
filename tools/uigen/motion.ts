// The motion layer (Sebin, 2026-12-13, group 6): CSS only, so exported pages stay script-free.
// - An entrance on load, short and staggered; nothing waits for scrolling (no scroll timelines, no observers).
// - Hover and press states on buttons, cards and text links; hover only where the device can hover.
// - One subtle hero motion per family.
// - All of it sits inside `prefers-reduced-motion: no-preference`, so it is off for anyone who asks for less motion.
// STILL turns it off where a frame is captured (the PNG export, the thumbnails), so no capture lands mid-fade.
import type { FamilyKey } from './recipes';

export type MotionKey = FamilyKey | 'clean';

/** The longest an entrance runs, delay included, in ms: content is fully there by then (tested). */
export const ENTRANCE_MS = 900;
const EASE = 'cubic-bezier(.2,.7,.2,1)';

/** One hero motion per family. Each acts on transform, filter, clip-path or border-radius; the ones that run long or
 * repeat never touch opacity, so text is never faint for longer than the entrance. None scales anything up or
 * tilts it, so nothing pokes past the page edge on a phone, even for a moment. */
export const HERO: Record<MotionKey, { name: string; css: string }> = {
  clean: { name: 'rise', css: '' },
  minimal: { name: 'slow rise', css: '.pg .hero h1{animation-duration:.8s}' },
  swiss: { name: 'wipe', css: '@keyframes lk-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}.pg .hero h1{animation:lk-wipe .7s .05s ' + EASE + ' backwards}' },
  editorial: { name: 'settle', css: '@keyframes lk-set{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}.pg .hero h1{animation:lk-set .8s ' + EASE + ' both}' },
  bold: { name: 'punch', css: '@keyframes lk-pun{from{transform:scale(.94);opacity:0}to{transform:none;opacity:1}}.pg .hero h1{animation:lk-pun .5s ' + EASE + ' both}' },
  playful: { name: 'float', css: '@keyframes lk-flt{50%{transform:translateY(-6px)}}.pg .hero :is(.im,.slot,.mk,.art){animation:lk-in .6s .2s ' + EASE + ' both,lk-flt 6s 1s ease-in-out infinite}' },
  boutique: { name: 'warm up', css: '@keyframes lk-wrm{from{filter:saturate(.6) sepia(.18)}to{filter:none}}.pg .hero :is(.im,.slot,.art){animation:lk-in .6s .2s ' + EASE + ' both,lk-wrm 2.4s .2s ease-out both}' },
  utility: { name: 'button nudge', css: '@keyframes lk-ndg{0%,100%{transform:none}40%{transform:translateY(-3px)}}.pg .hero .b1{animation:lk-in .5s .25s ' + EASE + ' both,lk-ndg .6s 1.1s ease-in-out 2}' },
  'elegant-dark': { name: 'focus', css: '@keyframes lk-foc{from{filter:blur(6px);opacity:0}to{filter:none;opacity:1}}.pg .hero h1{animation:lk-foc .9s ' + EASE + ' backwards}' },
  organic: { name: 'soft shape', css: '@keyframes lk-blb{from{border-radius:30% 70% 62% 38%/38% 30% 70% 62%}}.pg .hero :is(.im,.slot,.art){animation:lk-in .6s .2s ' + EASE + ' both,lk-blb 1.6s .2s ' + EASE + ' both}' },
  retro: { name: 'stamp', css: '@keyframes lk-stp{0%{transform:scale(.9) rotate(-1deg);opacity:0}60%{transform:scale(.98);opacity:1}100%{transform:none}}.pg .hero h1{animation:lk-stp .55s steps(6,end) both}' },
};

/** How the rest of the page comes in, set by the page's shape (group 7). All on load and within ENTRANCE_MS;
 * nothing waits for scrolling. Zoom only grows from just below full size, so nothing pokes past the page edge. */
export const REVEALS = ['rise', 'fade', 'cascade', 'zoom', 'wipe'] as const;
export type RevealKey = (typeof REVEALS)[number];
const REVEAL: Record<RevealKey, string> = {
  rise: `.pg>section:not(.hero),.pg>footer{animation:lk-in .5s .3s ${EASE} both}`,
  fade: `@keyframes lk-fd{from{opacity:0}}.pg>section:not(.hero),.pg>footer{animation:lk-fd .6s .25s ease-out both}`,
  cascade: `.pg>section:not(.hero),.pg>footer{animation:lk-in .45s .3s ${EASE} both}`
    + [1, 2, 3, 4, 5, 6, 7].map(i => `.pg>section.mid:nth-child(${i + 2}){animation-delay:${300 + Math.min(i, 3) * 50}ms}`).join(''),
  zoom: `@keyframes lk-zm{from{opacity:0;transform:scale(.97)}}.pg>section:not(.hero),.pg>footer{animation:lk-zm .55s .3s ${EASE} both}`,
  wipe: `@keyframes lk-wp{from{clip-path:inset(0 0 100% 0)}}.pg>section:not(.hero),.pg>footer{animation:lk-wp .55s .3s ${EASE} both}`,
};

/** The motion style sheet for a family, with the shape's reveal pattern. */
export function motionCss(k: MotionKey, reveal: RevealKey = 'rise'): string {
  // :where keeps the stagger below every family rule, so a family sets its own timing on the hero.
  const stagger = [0, 60, 120, 180, 240].map((d, i) => `.pg .hero>:where(:nth-child(${i + 1})){animation-delay:${d}ms}`).join('');
  return '@media (prefers-reduced-motion:no-preference){'
    + `@keyframes lk-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}`
    // Entrance: the hero's parts in order, then the rest of the page at once. All on load. :where keeps these
    // below the family rules, so a family's hero motion applies whatever the hero's layout.
    + `.pg :where(.hero>*,.hero.split>div>*){animation:lk-in .55s ${EASE} both}${stagger}`
    + REVEAL[reveal]
    // Hover and press.
    + `.pg .b1,.pg .b2,.pg .cd,.pg .ph,.pg .tl{transition:transform .18s ${EASE},box-shadow .18s ${EASE},border-color .18s,background-color .18s,color .18s}`
    + '.pg .b1:active,.pg .b2:active{transform:translateY(1px) scale(.98)}'
    + '@media (hover:hover){.pg .b1:hover{transform:translateY(-2px);box-shadow:0 8px 20px -10px var(--acc)}.pg .b2:hover{border-color:var(--ink)}'
    + '.pg .cd:hover{transform:translateY(-3px);border-color:color-mix(in oklch,var(--acc) 45%,var(--line))}.pg a.ph:hover,.pg .gl .ph:hover{transform:scale(1.015)}'
    + '.pg .tl:hover{text-decoration-thickness:2px}.pg .nl a:hover{color:var(--ink)}}'
    + HERO[k].css
    + '}'
    // Keyboard focus is always visible, motion or not.
    + '.pg a:focus-visible,.pg summary:focus-visible{outline:2px solid var(--acc);outline-offset:3px;border-radius:4px}';
}

/** Turns motion off inside a captured frame (PNG export, thumbnails). */
export const STILL = '.pg,.pg *{animation:none!important;transition:none!important}';
