// Emoji, die erst ab Emoji 12 (Android 10) bzw. 13 (Android 11) dargestellt werden.
// Ältere Android-TV-Geräte (Android 9) zeigen dafür leere Kästchen – solche Rätsel vermeiden wir.
const NEW_RANGES = [
  // Emoji 12.0
  [0x1f7e0, 0x1f7eb], [0x1f90d, 0x1f90f], [0x1f93f, 0x1f93f], [0x1f971, 0x1f971], [0x1f97b, 0x1f97b],
  [0x1f9a5, 0x1f9aa], [0x1f9ae, 0x1f9af], [0x1f9ba, 0x1f9bf], [0x1f9c3, 0x1f9ca], [0x1f9cd, 0x1f9cf],
  [0x1fa70, 0x1fa73], [0x1fa78, 0x1fa7a], [0x1fa80, 0x1fa82], [0x1fa90, 0x1fa95], [0x1f6d5, 0x1f6d5], [0x1f6fa, 0x1f6fa],
  // Emoji 13.0
  [0x1f6d6, 0x1f6d7], [0x1f6fb, 0x1f6fc], [0x1f90c, 0x1f90c], [0x1f972, 0x1f972], [0x1f977, 0x1f978],
  [0x1f9a3, 0x1f9a4], [0x1f9ab, 0x1f9ad], [0x1f9cb, 0x1f9cb], [0x1fa74, 0x1fa74], [0x1fa83, 0x1fa86],
  [0x1fa96, 0x1faa8], [0x1fab0, 0x1fab6], [0x1fac0, 0x1fac2], [0x1fad0, 0x1fad6],
  // Emoji 13.1–15 (🥹 🧌 🛝 🛞 🛟 🛜 🟰 …)
  [0x1f979, 0x1f979], [0x1f9cc, 0x1f9cc], [0x1f6dc, 0x1f6df], [0x1f7f0, 0x1f7f0],
  // noch neuer
  [0x1fa75, 0x1fa77], [0x1fa87, 0x1fa8f], [0x1faa9, 0x1faaf], [0x1fab7, 0x1fabf], [0x1fac3, 0x1facf], [0x1fad7, 0x1faff],
];

/** true, wenn der Text Emoji enthält, die Android 9 nicht kennt (inkl. ZWJ-Kombis mit 🧑 aus Emoji 12.1/13). */
export function needsNewEmoji(text) {
  const cps = [...text].map((c) => c.codePointAt(0));
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    if (NEW_RANGES.some(([a, b]) => cp >= a && cp <= b)) return true;
    // ZWJ-Sequenzen: 🧑‍… (12.1), 🐻‍❄️, 🐈‍⬛, 🐦‍⬛ … (13+)
    if (cp === 0x200d) {
      const prev = cps[i - 1];
      const next = cps[i + 1];
      if (prev === 0x1f9d1) return true;
      if (next === 0x2744 || next === 0x2b1b) return true;
      if (prev === 0x1f415 && next === 0x1f9ba) return true;
      // 13.1+: ❤️‍🔥 🐦‍🔥 😮‍💨 😵‍💫 🏳️‍⚧️ 🧔‍♀️
      if (next === 0x1f525 || next === 0x26a7 || prev === 0x1f9d4) return true;
      if ((prev === 0x1f62e && next === 0x1f4a8) || (prev === 0x1f635 && next === 0x1f4ab)) return true;
    }
  }
  return false;
}
