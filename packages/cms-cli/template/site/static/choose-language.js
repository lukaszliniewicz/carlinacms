// `/` on the static tier: go to the language the visitor chose before (the
// cookie the language switcher writes), else the first of the browser's
// languages the site has, else the default. The page's <noscript> refresh
// covers browsers without scripts.
(() => {
  const script = document.currentScript;
  if (!script) return;
  const locales = (script.dataset.locales ?? '').split(',').filter(Boolean);
  const fallback = script.dataset.default ?? locales[0];
  const cookieName = script.dataset.cookie ?? '';
  const stored = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(`${cookieName}=`));
  const preferred = [
    stored ? decodeURIComponent(stored.slice(cookieName.length + 1)) : '',
    ...(navigator.languages?.length
      ? navigator.languages
      : [navigator.language])
  ].filter(Boolean);
  const match = (tag) => {
    const lower = tag.toLowerCase();
    return (
      locales.find((locale) => locale.toLowerCase() === lower) ??
      locales.find((locale) => locale.toLowerCase() === lower.split('-')[0])
    );
  };
  let chosen;
  for (const tag of preferred) {
    chosen = match(tag);
    if (chosen) break;
  }
  chosen ??= fallback;
  if (chosen) location.replace(`/${chosen}`);
})();
