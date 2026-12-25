// The site as an app on the phone: installation and notifications on this device.
import { request } from './Store';

let offer = null;
const watchers = new Set();
const tell = () => watchers.forEach((f) => f());
export const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const canInstall = () => !!offer;
export const watchInstall = (f) => {
  watchers.add(f);
  return () => watchers.delete(f);
};
export async function install() {
  const asked = offer;
  offer = null;
  await asked?.prompt();
  tell();
}
export function startApp() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    tell();
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const current = async () => {
  if (!pushSupported()) return null;
  const site = await navigator.serviceWorker.getRegistration();
  return (await site?.pushManager.getSubscription()) || null;
};
const same = (sub, key) => {
  const own = sub.options?.applicationServerKey;
  return !own || btoa(String.fromCharCode(...new Uint8Array(own))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key;
};
const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function pushState() {
  const server = await request('push');
  const sub = await current();
  return { ...server, here: !!sub && Notification.permission === 'granted' && server.devices > 0 };
}
export async function turnOn(key) {
  if ((await Notification.requestPermission()) !== 'granted') return false;
  const site = await navigator.serviceWorker.ready;
  let sub = await site.pushManager.getSubscription();
  if (sub && !same(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ||= await site.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await request('push', { action: 'add', subscription: sub.toJSON() });
  return true;
}
export async function turnOff() {
  const sub = await current();
  if (!sub) return;
  await request('push', { action: 'remove', endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}
// A device that already allowed notifications stays linked to whoever is signed in.
export async function keepPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted' || !(await current())) return;
    const { on, key } = await request('push');
    if (on) await turnOn(key);
  } catch {}
}
