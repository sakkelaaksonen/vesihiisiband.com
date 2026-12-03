/*
  URL flags. Each on/off flag takes 1 or 0; without it the default applies.
    ?reduced  reduced motion (default: the OS setting, prefers-reduced-motion)
    ?auto     auto-rotation   (default: on, unless reduced motion)
    ?faceid=1 face number badges (debugging)
    ?nologo=1 hide the social links
*/

export function readFlags(search, prefersReducedMotion) {
  const params = new URLSearchParams(search);
  const onOff = (name, fallback) => {
    const value = params.get(name);
    return value === '1' ? true : value === '0' ? false : fallback;
  };
  const reduced = onOff('reduced', prefersReducedMotion);
  return {
    reduced,
    auto: onOff('auto', !reduced),
    faceid: params.get('faceid') === '1',
    nologo: params.get('nologo') === '1',
  };
}

/** Classes on <html> that the CSS reacts to. */
export function applyFlags(root, flags) {
  root.classList.toggle('motion-reduced', flags.reduced);
  root.classList.toggle('auto-on', flags.auto);
  root.classList.toggle('show-faceid', flags.faceid);
  root.classList.toggle('hide-links', flags.nologo);
}

/** The same URL with one flag set (keeps the hash and the other flags). */
export function withFlag(href, name, value) {
  const url = new URL(href);
  url.searchParams.set(name, value);
  return url.href;
}
