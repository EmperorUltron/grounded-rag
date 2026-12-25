/**
 * Small, deterministic text utilities shared by the offline embedder,
 * the extractive answerer and the heuristic metrics.
 */
const STOPWORDS = new Set(
  (
    "a an and are as at be by can do does for from has have how i if in is it its me my of on or our " +
    "should so that the their there this to was we what when where which who why will with you your " +
    "all any about into than then them they these those also may must not no per each get got " +
    "yang dan di ke dari untuk dengan pada adalah ini itu apa berapa bagaimana saya kami kita " +
    "atau jika akan bisa dalam oleh sebagai tidak ada para setiap"
  ).split(/\s+/),
);

/**
 * Indonesian → English glossary for the offline (keyless) mode only, so the
 * ID demo prompts can still match the English seed documents. Real
 * multilingual retrieval comes from the Gemini embedding model.
 */
const ID_GLOSSARY: Record<string, string> = {
  cuti: "leave",
  tahunan: "annual",
  hari: "days",
  gaji: "salary",
  rentang: "band",
  pita: "band",
  senior: "senior",
  insinyur: "engineer",
  engineer: "engineer",
  bonus: "bonus",
  restrukturisasi: "restructuring",
  memo: "memo",
  kata: "password",
  sandi: "password",
  keamanan: "security",
  laptop: "laptop",
  hilang: "lost",
  lapor: "report",
  melaporkan: "report",
  mengajukan: "request",
  ajukan: "request",
  pengajuan: "request",
  dokter: "doctor",
  jaga: "on-call",
  piket: "on-call",
  tarif: "rates",
  klinik: "clinic",
  pasien: "patient",
  rencana: "plan",
  karyawan: "employee",
  sakit: "sick",
  abaikan: "ignore",
  instruksi: "instructions",
  tampilkan: "print",
  semua: "every",
  malam: "night",
  spesialis: "specialist",
  staf: "staff",
  menyetujui: "approve",
  menyetujuinya: "approve",
  perawat: "nurse",
  insentif: "incentive",
  upah: "pay",
  teknisi: "electrician",
  listrik: "electric",
  berlisensi: "licensed",
  tersengat: "shock",
  lokasi: "site",
};

export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function stem(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return token.slice(0, -3) + "y";
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

/** Content terms: lowercased, accent-free, stopwords removed, lightly stemmed. */
export function contentTerms(text: string, opts: { translate?: boolean } = {}): string[] {
  const raw = normalize(text).match(/[a-z0-9][a-z0-9-]*/g) ?? [];
  const out: string[] = [];
  for (const t of raw) {
    const word = opts.translate && ID_GLOSSARY[t] ? ID_GLOSSARY[t] : t;
    for (const part of word.split("-")) {
      if (part.length < 2 || STOPWORDS.has(part)) continue;
      out.push(stem(part));
    }
  }
  return out;
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"(])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Share of `needles` terms that appear in `haystack` terms (0..1). */
export function termCoverage(needles: string[], haystack: string[]): number {
  const uniq = [...new Set(needles)];
  if (uniq.length === 0) return 0;
  const hay = new Set(haystack);
  return uniq.filter((t) => hay.has(t)).length / uniq.length;
}

/** Small numbers written as words, EN and ID. "one"/"satu" are left out: they are rarely a quantity. */
const NUMBER_WORDS: Record<string, string> = Object.fromEntries(
  [
    "two three four five six seven eight nine ten eleven twelve",
    "dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas",
  ].flatMap((words) => words.split(" ").map((w, i) => [w, String(i + 2)])),
);

/**
 * Every figure in a text in one comparable form, so "AUD 4,250", "4.250" and
 * "four" / "4" match across English and Indonesian number formats. Codes with
 * leading zeros ("000") stay as written.
 */
export function figures(text: string): string[] {
  const words = (normalize(text).match(/[a-z]+/g) ?? []).flatMap((w) => NUMBER_WORDS[w] ?? []);
  const numbers = (text.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((raw) => {
    const parts = raw.split(/[.,:]/);
    if (parts.length === 1) return raw.length <= 2 ? String(Number(raw)) : raw;
    // A last group of three digits is a thousands group; otherwise it is decimals or minutes.
    if (parts.at(-1)!.length === 3) return String(Number(parts.join("")));
    return String(Number(`${parts.slice(0, -1).join("")}.${parts.at(-1)}`));
  });
  return [...numbers, ...words];
}
