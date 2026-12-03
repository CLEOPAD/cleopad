// Generado por scripts/gen-avatars.mjs — avatares originales de CLEOPAD (SVG en /public/avatars).
export type Avatar = { id: string; label: string; src: string };
export const AVATARS: Avatar[] = [
  {"id":"01","label":"Robo Neón","src":"/avatars/01.svg"},
  {"id":"02","label":"Alien Neón","src":"/avatars/02.svg"},
  {"id":"03","label":"Gato Neón","src":"/avatars/03.svg"},
  {"id":"04","label":"Fantasma Neón","src":"/avatars/04.svg"},
  {"id":"05","label":"Faraón Neón","src":"/avatars/05.svg"},
  {"id":"06","label":"Rana Neón","src":"/avatars/06.svg"},
  {"id":"07","label":"Toro Neón","src":"/avatars/07.svg"},
  {"id":"08","label":"Gema Neón","src":"/avatars/08.svg"},
  {"id":"09","label":"Robo Magma","src":"/avatars/09.svg"},
  {"id":"10","label":"Alien Magma","src":"/avatars/10.svg"},
  {"id":"11","label":"Gato Magma","src":"/avatars/11.svg"},
  {"id":"12","label":"Fantasma Magma","src":"/avatars/12.svg"},
  {"id":"13","label":"Faraón Magma","src":"/avatars/13.svg"},
  {"id":"14","label":"Rana Magma","src":"/avatars/14.svg"},
  {"id":"15","label":"Toro Magma","src":"/avatars/15.svg"},
  {"id":"16","label":"Gema Magma","src":"/avatars/16.svg"},
  {"id":"17","label":"Robo Océano","src":"/avatars/17.svg"},
  {"id":"18","label":"Alien Océano","src":"/avatars/18.svg"},
  {"id":"19","label":"Gato Océano","src":"/avatars/19.svg"},
  {"id":"20","label":"Fantasma Océano","src":"/avatars/20.svg"},
  {"id":"21","label":"Faraón Océano","src":"/avatars/21.svg"},
  {"id":"22","label":"Rana Océano","src":"/avatars/22.svg"},
  {"id":"23","label":"Toro Océano","src":"/avatars/23.svg"},
  {"id":"24","label":"Gema Océano","src":"/avatars/24.svg"},
];
export const AVATAR_PATH = /^\/avatars\/(0[1-9]|1\d|2[0-4])\.svg$/;
export const isPresetAvatar = (url: string | null | undefined): url is string => Boolean(url && AVATAR_PATH.test(url));
/** Avatar por defecto: elegido de forma estable a partir del id de usuario. */
export function defaultAvatarFor(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return AVATARS[(h >>> 0) % AVATARS.length].src;
}
