#!/usr/bin/env node
/*
 * Generates the neutral "My Year in Data" profile card for the current day.
 *
 * - No categories, no legend, no year/counter captions — only month labels,
 *   the central title "My Year in Data" and the "Open" button.
 * - Days before today are filled with a silver gradient, today is bright white
 *   with brackets, future days stay dark. The card therefore changes every day.
 *
 * Usage:
 *   node scripts/profile-card.mjs
 *   PROFILE_CARD_DATE=2026-12-22 PROFILE_CARD_OUT=/tmp/card.svg node scripts/profile-card.mjs
 *
 * The date is taken in Europe/Moscow (override with PROFILE_TZ); on Jan 1 the
 * card automatically switches to the new year (365 or 366 days).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZE = 1600;
const SLOTS = 48;
const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const SVG_FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONTH_NAMES_EN = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
];

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getToday() {
  const fixed = process.env.PROFILE_CARD_DATE;
  if (fixed && /^\d{4}-\d{2}-\d{2}$/.test(fixed)) {
    const [y, m, d] = fixed.split('-').map(Number);
    return { year: y, month: m, day: d };
  }
  const tz = process.env.PROFILE_TZ || 'Europe/Moscow';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

function getMonthStarts(year) {
  const starts = [0];
  for (let m = 0; m < 12; m++) starts.push(starts[m] + new Date(Date.UTC(year, m + 1, 0)).getUTCDate());
  return starts;
}

function makeGeo(days) {
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const R_OUT = SIZE * 0.402;
  const R_IN = SIZE * 0.238;
  const ringW = R_OUT - R_IN;
  const rowH = ringW / SLOTS;
  const dayAngle = TAU / days;
  const chordFactor = 2 * Math.sin(dayAngle / 2);
  const gapR = Math.min(0.8, Math.max(0.34, rowH * 0.27));
  const gapT = Math.min(1.2, Math.max(0.42, SIZE * 0.00128));
  const cellH = Math.max(0.3, rowH - gapR);
  const slots = [];
  for (let s = 0; s < SLOTS; s++) {
    const r = R_IN + (s + 0.5) * rowH;
    slots.push({ r, h: cellH, w: Math.max(0.35, r * chordFactor - gapT) });
  }
  return {
    size: SIZE, cx, cy, R_OUT, R_IN, ringW, rowH, dayAngle, days,
    monthStarts: getMonthStarts(currentYear),
    slots,
    rInnerAccent: R_IN - SIZE * 0.021,
    rBracketIn: R_IN - SIZE * 0.043,
    rBracketOut: R_OUT + SIZE * 0.009,
    rArc: R_OUT + SIZE * 0.0225,
    rLabel: SIZE * 0.448,
    monthGap: dayAngle * 0.52,
    tickLen: SIZE * 0.006,
    line: Math.max(0.85, SIZE * 0.0011)
  };
}

function dayRotation(day, geo) {
  return -HALF_PI + (day + 0.5) * geo.dayAngle;
}

function polar(r, angle) {
  return { x: SIZE / 2 + r * Math.cos(angle), y: SIZE / 2 + r * Math.sin(angle) };
}

function svgArc(r, a0, a1) {
  const p0 = polar(r, a0);
  const p1 = polar(r, a1);
  return `M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
}

function rgbHex(r, g, b) {
  const to = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

// Детерминированный «шум» для текстурных оттенков нейтральных ячеек.
function cellNoise(day, slot, band) {
  let h = Math.imul(day + 1, 374761393) ^ Math.imul(slot + 1, 668265263) ^ Math.imul(band + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) % 5;
}

const today = getToday();
const currentYear = today.year;
const daysInYear = isLeapYear(currentYear) ? 366 : 365;
const todayIndex = clamp(
  Math.floor((Date.UTC(currentYear, today.month - 1, today.day) - Date.UTC(currentYear, 0, 1)) / 86400000),
  0,
  daysInYear - 1
);
const geo = makeGeo(daysInYear);

const PAST_BANDS = 10;
const PAST_TINTS = 3;
const FUTURE_BANDS = 3;

function pastColor(slot, band, tint) {
  const t = (slot + 0.5) / SLOTS;
  const eased = Math.pow(t, 0.9);
  const r0 = 78, g0 = 88, b0 = 110;
  const r1 = 220, g1 = 227, b1 = 241;
  const jitter = [-10, -4, 0, 5, 11][tint];
  return rgbHex(
    r0 + (r1 - r0) * eased + jitter,
    g0 + (g1 - g0) * eased + jitter,
    b0 + (b1 - b0) * eased + jitter * 0.9
  );
}

function futureColor(band) {
  return ['#1d212b', '#222734', '#29303f'][band] || '#222734';
}

const paths = new Map();
const todaySegments = [];

for (let day = 0; day < daysInYear; day++) {
  const angle = dayRotation(day, geo);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let slot = 0; slot < SLOTS; slot++) {
    const sr = geo.slots[slot];
    const xr0 = sr.r - sr.h / 2;
    const xr1 = sr.r + sr.h / 2;
    const yt0 = -sr.w / 2;
    const yt1 = sr.w / 2;
    const p = [
      [geo.cx + xr0 * cos - yt0 * sin, geo.cy + xr0 * sin + yt0 * cos],
      [geo.cx + xr1 * cos - yt0 * sin, geo.cy + xr1 * sin + yt0 * cos],
      [geo.cx + xr1 * cos - yt1 * sin, geo.cy + xr1 * sin + yt1 * cos],
      [geo.cx + xr0 * cos - yt1 * sin, geo.cy + xr0 * sin + yt1 * cos]
    ];
    const seg = 'M' + p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z';
    if (day === todayIndex) {
      todaySegments.push(seg);
      continue;
    }
    let color;
    if (day > todayIndex) {
      color = futureColor(Math.min(FUTURE_BANDS - 1, Math.floor((slot / SLOTS) * FUTURE_BANDS)));
    } else {
      const band = Math.min(PAST_BANDS - 1, Math.floor((slot / SLOTS) * PAST_BANDS));
      const tint = cellNoise(day, slot, band);
      color = pastColor((band + 0.5) * (SLOTS / PAST_BANDS), band, tint);
    }
    let list = paths.get(color);
    if (!list) { list = []; paths.set(color, list); }
    list.push(seg);
  }
}

const out = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-labelledby="title desc">`);
out.push(`<title id="title">My Year in Data</title>`);
out.push(`<desc id="desc">Круговая карта года на ${today.day}.${String(today.month).padStart(2, '0')}.${currentYear}: ${todayIndex + 1}-й день из ${daysInYear}. Нажмите Open, чтобы открыть интерактивную версию.</desc>`);
out.push('<defs><radialGradient id="bg" cx="55%" cy="46%" r="72%"><stop offset="0" stop-color="#0d0f13"/><stop offset=".48" stop-color="#08090b"/><stop offset="1" stop-color="#050607"/></radialGradient></defs>');
out.push(`<rect width="${SIZE}" height="${SIZE}" fill="url(#bg)"/>`);

// Направляющие дуги и разметка месяцев (как в приложении).
out.push('<g fill="none" stroke-linecap="butt">');
for (let m = 0; m < 12; m++) {
  const a0 = -HALF_PI + geo.monthStarts[m] * geo.dayAngle + geo.monthGap / 2;
  const a1 = -HALF_PI + geo.monthStarts[m + 1] * geo.dayAngle - geo.monthGap / 2;
  out.push(`<path d="${svgArc(geo.rInnerAccent, a0, a1)}" stroke="#eaeef6" stroke-opacity=".28" stroke-width="2.4"/>`);
}
out.push('<g stroke="#eaeef6" stroke-opacity=".2" stroke-width="1.8">');
for (let m = 0; m < 12; m++) {
  const a = -HALF_PI + geo.monthStarts[m] * geo.dayAngle;
  const p0 = polar(geo.R_IN - 6.4, a);
  const p1 = polar(geo.R_IN - 44.8, a);
  out.push(`<path d="M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}L${p1.x.toFixed(1)} ${p1.y.toFixed(1)}"/>`);
}
out.push('</g>');
for (let m = 0; m < 12; m++) {
  const a0 = -HALF_PI + geo.monthStarts[m] * geo.dayAngle + geo.monthGap / 2;
  const a1 = -HALF_PI + geo.monthStarts[m + 1] * geo.dayAngle - geo.monthGap / 2;
  out.push(`<path d="${svgArc(geo.rArc, a0, a1)}" stroke="#e2e7f1" stroke-opacity=".2" stroke-width="2.2"/>`);
}
out.push('<g stroke="#e2e7f1" stroke-opacity=".22" stroke-width="2.1">');
for (let m = 0; m < 12; m++) {
  const boundary = -HALF_PI + geo.monthStarts[m] * geo.dayAngle;
  for (const side of [-1, 1]) {
    const a = boundary + side * geo.monthGap / 2;
    const p0 = polar(geo.rArc - geo.tickLen, a);
    const p1 = polar(geo.rArc + geo.tickLen, a);
    out.push(`<path d="M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}L${p1.x.toFixed(1)} ${p1.y.toFixed(1)}"/>`);
  }
}
out.push('</g></g>');

// Ячейки: будущие дни — тёмные, прошедшие — серебристый градиент, сегодня — белый.
for (const [color, segments] of paths) {
  out.push(`<path fill="${color}" d="${segments.join('')}"/>`);
}
out.push(`<path fill="#f5f8ff" d="${todaySegments.join('')}"/>`);

// Скобки сегодняшнего дня.
{
  const expand = geo.dayAngle * 0.32;
  const a0 = -HALF_PI + todayIndex * geo.dayAngle - expand;
  const a1 = -HALF_PI + (todayIndex + 1) * geo.dayAngle + expand;
  out.push(`<g fill="none" stroke="#f5f8ff" stroke-width="3.2" stroke-linecap="round" stroke-opacity=".92">`);
  out.push(`<path d="${svgArc(geo.rBracketOut, a0, a1)}"/>`);
  out.push(`<path d="${svgArc(geo.rBracketIn, a0, a1)}"/>`);
  out.push('</g>');
}

// Названия месяцев.
const labelPx = 19.2;
out.push(`<g font-family="${SVG_FONT}" font-size="${labelPx}" font-weight="500" fill="#e6eaf2" fill-opacity=".5" text-anchor="middle" dominant-baseline="central" letter-spacing="2.1">`);
for (let m = 0; m < 12; m++) {
  const mid = (geo.monthStarts[m] + geo.monthStarts[m + 1]) / 2;
  const angleDeg = -90 + mid * (360 / daysInYear);
  out.push(`<text transform="translate(${geo.cx} ${geo.cy}) rotate(${(angleDeg + 90).toFixed(2)})" x="0" y="${(-geo.rLabel).toFixed(1)}">${MONTH_NAMES_EN[m]}</text>`);
}
out.push('</g>');

// Центральный заголовок — единственная надпись в центре.
out.push(`<text x="${geo.cx}" y="${geo.cy}" font-family="${SVG_FONT}" font-size="66" font-weight="400" fill="#eef1f6" text-anchor="middle" dominant-baseline="central" letter-spacing="-0.3">My Year in Data</text>`);

// Кнопка Open.
out.push('<g font-family="' + SVG_FONT + '" text-anchor="middle" dominant-baseline="central">');
out.push('<rect x="1264" y="1424" width="292" height="78" rx="39" fill="#eef0f3"/>');
out.push('<text x="1410" y="1464" font-size="31" font-weight="700" fill="#0a0c12" letter-spacing="0.6">Open</text>');
out.push('</g>');
out.push('</svg>');

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const outPath = process.env.PROFILE_CARD_OUT
  ? path.resolve(process.env.PROFILE_CARD_OUT)
  : path.resolve(scriptDir, '..', 'my-year-in-data.svg');
fs.writeFileSync(outPath, out.join('\n'), 'utf8');
console.log(`Profile card written: ${outPath} (${currentYear}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}, day ${todayIndex + 1}/${daysInYear})`);
