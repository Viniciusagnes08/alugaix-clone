// Country and clock of each place, shared by the site and the server.
import { homeZone, todayISO } from './rules.js';

export const countries = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN ' +
  'CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN ' +
  'HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM ' +
  'MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC ' +
  'SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');
// Listings from before the country field are all in Brazil.
export const countryOf = (stay) => stay.country || 'BR';
export const zoneOf = (stay) => stay?.timezone || homeZone;
export const todayAt = (stay, now = Date.now()) => todayISO(new Date(now), zoneOf(stay));
// The date on the visitor's own device, for searches that are not about one listing.
export const visitorToday = () => new Intl.DateTimeFormat('sv-SE').format(new Date());
const names = new Map();
export function countryName(code, locale = globalThis.__vemoraLocale || 'pt-BR') {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  if (!names.has(locale)) names.set(locale, new Intl.DisplayNames([locale], { type: 'region' }));
  return names.get(locale).of(code);
}
export const placeName = (stay, locale) => [stay.area, stay.city, countryName(countryOf(stay), locale)].filter(Boolean).join(', ');
