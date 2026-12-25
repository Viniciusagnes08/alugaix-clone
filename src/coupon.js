// A coupon that came in a link, on any page, or was typed by the visitor stays for this visit.
// How much it is worth is always worked out by the server.
const KEY = 'vemora-cupom';
const box = () => globalThis.sessionStorage;
const clean = (code) => String(code || '').trim().toUpperCase();

export function saveCoupon(code, store) {
  if (!/^[A-Z0-9]{3,20}$/.test(clean(code))) return;
  try {
    (store || box()).setItem(KEY, clean(code));
  } catch {}
}
export const keepCoupon = (search, store) => saveCoupon(new URLSearchParams(search).get('cupom'), store);
export function savedCoupon(store) {
  try {
    return (store || box()).getItem(KEY) || '';
  } catch {
    return '';
  }
}
export function forgetCoupon(store) {
  try {
    (store || box()).removeItem(KEY);
  } catch {}
}
