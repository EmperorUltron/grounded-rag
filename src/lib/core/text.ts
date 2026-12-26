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

/** Content terms: lowercased, accent-free, stopwords removed, lightly stemmed unless `stem` is false. */
export function contentTerms(text: string, opts: { translate?: boolean; stem?: boolean } = {}): string[] {
  const raw = normalize(text).match(/[a-z0-9][a-z0-9-]*/g) ?? [];
  const out: string[] = [];
  for (const t of raw) {
    const word = opts.translate && ID_GLOSSARY[t] ? ID_GLOSSARY[t] : t;
    for (const part of word.split("-")) {
      if (part.length < 2 || STOPWORDS.has(part)) continue;
      out.push(opts.stem === false ? part : stem(part));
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

/** Small numbers written as words in a source, EN and ID. */
const NUMBER_WORDS: Record<string, string> = {
  both: "2",
  kedua: "2",
  ...Object.fromEntries(
    [
      "two three four five six seven eight nine ten eleven twelve",
      "dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas",
    ].flatMap((words) => words.split(" ").map((w, i) => [w, String(i + 2)])),
  ),
};
const SCALES: Record<string, number> = { ribu: 1e3, thousand: 1e3, juta: 1e6, million: 1e6, miliar: 1e9, billion: 1e9 };
/** A range that names its scale once: "23.5 to 31.75 million", "Rp23,5–31,75 juta". */
const SHARED_SCALE =
  /(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)(\s*(?:-|–|to|sampai|hingga)\s*(?:rp|idr|aud)?\s*\d+(?:[.,]\d+)?\s*)(ribu|thousand|juta|million|miliar|billion)\b/gi;

/**
 * Every figure written in digits, in one comparable form, so "AUD 4,250" and
 * "4.250" or "IDR 23,500,000" and "Rp23,5 juta" match across English and
 * Indonesian formats. Codes with leading zeros ("000") stay as written.
 */
export function figures(text: string): string[] {
  const spelledOut = text.replace(SHARED_SCALE, "$1 $3$2$3");
  return [...spelledOut.matchAll(/(\d+(?:[.,:]\d+)*)(?:\s*(ribu|thousand|juta|million|miliar|billion)\b)?/gi)].map(([, raw, scale]) => {
    const parts = raw.split(/[.,:]/);
    if (parts.length === 1 && raw.length > 2 && !scale) return raw;
    // A last group of three digits is a thousands group; otherwise it is decimals or minutes.
    const isGrouped = parts.length === 1 || parts.at(-1)!.length === 3;
    const value = Number(isGrouped ? parts.join("") : `${parts.slice(0, -1).join("")}.${parts.at(-1)}`);
    return String(scale ? Math.round(value * SCALES[scale.toLowerCase()]) : value);
  });
}

/**
 * Figures in a claim that its source does not contain. "1" and list numbers
 * ("2. Call 000", "Step 2") are skipped because they are rarely quantities.
 * Numbers a claim writes as words are left to the model check.
 */
export function unsupportedFigures(claim: string, source: string): string[] {
  const words = (normalize(source).match(/[a-z]+/g) ?? []).flatMap((w) => NUMBER_WORDS[w] ?? []);
  const known = new Set(["1", ...figures(source), ...words]);
  const withoutListNumbers = claim.replace(/(^|[.:;,(\n]\s*|\b(?:and|dan)\s+)\(?\d{1,2}[.)]\s/g, "$1").replace(/\b(step|langkah)\s+\d+/gi, "");
  return figures(withoutListNumbers).filter((f) => !known.has(f));
}
