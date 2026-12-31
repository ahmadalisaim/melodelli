// Offline transliteration for Hindi (Devanagari), Punjabi (Gurmukhi), and Urdu (Arabic/Shahmukhi)
// into Latin/Hinglish text. Ported from 1-wave's Latin.kt & Urdu.kt so lyrics can switch between
// Original, Hinglish, and Both with zero network calls.

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: "k",
  ख: "kh",
  ग: "g",
  घ: "gh",
  ङ: "ng",
  च: "ch",
  छ: "chh",
  ज: "j",
  झ: "jh",
  ञ: "ny",
  ट: "t",
  ठ: "th",
  ड: "d",
  ढ: "dh",
  ण: "n",
  त: "t",
  थ: "th",
  द: "d",
  ध: "dh",
  न: "n",
  प: "p",
  फ: "ph",
  ब: "b",
  भ: "bh",
  म: "m",
  य: "y",
  र: "r",
  ल: "l",
  ळ: "l",
  व: "v",
  श: "sh",
  ष: "sh",
  स: "s",
  ह: "h",
  क़: "q",
  ख़: "kh",
  ग़: "gh",
  ज़: "z",
  ड़: "r",
  ढ़: "rh",
  फ़: "f",
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  अ: "a",
  आ: "aa",
  इ: "i",
  ई: "ee",
  उ: "u",
  ऊ: "oo",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  ऑ: "o",
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  "ा": "a",
  "ि": "i",
  "ी": "ee",
  "ु": "u",
  "ू": "oo",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
};

const GURMUKHI_CONSONANTS: Record<string, string> = {
  ਕ: "k",
  ਖ: "kh",
  ਗ: "g",
  ਘ: "gh",
  ਙ: "ng",
  ਚ: "ch",
  ਛ: "chh",
  ਜ: "j",
  ਝ: "jh",
  ਞ: "ny",
  ਟ: "t",
  ਠ: "th",
  ਡ: "d",
  ਢ: "dh",
  ਣ: "n",
  ਤ: "t",
  ਥ: "th",
  ਦ: "d",
  ਧ: "dh",
  ਨ: "n",
  ਪ: "p",
  ਫ: "ph",
  ਬ: "b",
  ਭ: "bh",
  ਮ: "m",
  ਯ: "y",
  ਰ: "r",
  ਲ: "l",
  ਵ: "v",
  ੜ: "r",
  ਸ: "s",
  ਹ: "h",
  ਸ਼: "sh",
  ਖ਼: "kh",
  ਗ਼: "gh",
  ਜ਼: "z",
  ਫ਼: "f",
  ਲ਼: "l",
};

const GURMUKHI_VOWELS: Record<string, string> = {
  ਅ: "a",
  ਆ: "aa",
  ਇ: "i",
  ਈ: "ee",
  ਉ: "u",
  ਊ: "oo",
  ਏ: "e",
  ਐ: "ai",
  ਓ: "o",
  ਔ: "au",
};

const GURMUKHI_MATRAS: Record<string, string> = {
  "ਾ": "a",
  "ਿ": "i",
  "ੀ": "ee",
  "ੁ": "u",
  "ੂ": "oo",
  "ੇ": "e",
  "ੈ": "ai",
  "ੋ": "o",
  "ੌ": "au",
};

const URDU_MAP: Record<string, string> = {
  ا: "a",
  آ: "aa",
  ب: "b",
  پ: "p",
  ت: "t",
  ٹ: "t",
  ث: "s",
  ج: "j",
  چ: "ch",
  ح: "h",
  خ: "kh",
  د: "d",
  ڈ: "d",
  ذ: "z",
  ر: "r",
  ڑ: "r",
  ز: "z",
  ژ: "zh",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "z",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ک: "k",
  ك: "k",
  گ: "g",
  ل: "l",
  م: "m",
  ن: "n",
  ں: "n",
  و: "o",
  ہ: "h",
  ه: "h",
  ھ: "h",
  ء: "",
  ی: "y",
  ي: "y",
  ے: "e",
  ؤ: "o",
  ئ: "y",
  // Common diacritics
  "َ": "a",
  "ِ": "i",
  "ُ": "u",
  "ً": "an",
  "ٍ": "in",
  "ٌ": "un",
};

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const GURMUKHI_RE = /[\u0A00-\u0A7F]/;
const ARABIC_RE = /[\u0600-\u06FF]/;

/** True when a line contains Hindi (Devanagari), Punjabi (Gurmukhi), or Urdu/Arabic script. */
export function hasIndicOrUrduScript(text: string): boolean {
  return DEVANAGARI_RE.test(text) || GURMUKHI_RE.test(text) || ARABIC_RE.test(text);
}

function translitAbugida(
  text: string,
  consonants: Record<string, string>,
  vowels: Record<string, string>,
  matras: Record<string, string>,
  virama: string,
  nukta: string,
  nasals: Set<string>,
): string {
  const chars = Array.from(text);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i] ?? "";
    const next = chars[i + 1] ?? "";
    if (next === nukta && consonants[ch + nukta]) {
      ch = ch + nukta;
      i++;
    }
    if (vowels[ch]) {
      out += vowels[ch];
    } else if (consonants[ch]) {
      out += consonants[ch];
      const after = chars[i + 1] ?? "";
      if (after === virama) {
        i++;
      } else if (matras[after]) {
        out += matras[after];
        i++;
      } else if (after && after !== " " && !/[.,!?;:'"()-]/.test(after)) {
        out += "a";
      }
    } else if (matras[ch]) {
      out += matras[ch];
    } else if (nasals.has(ch)) {
      out += "n";
    } else if (ch === "।") {
      out += ".";
    } else {
      out += ch;
    }
  }
  return out;
}

/** Transliterate Hindi, Punjabi, or Urdu text into readable Latin/Hinglish. */
export function toHinglish(text: string): string {
  if (!hasIndicOrUrduScript(text)) return text;
  let result = text;
  if (DEVANAGARI_RE.test(result)) {
    result = translitAbugida(
      result,
      DEVANAGARI_CONSONANTS,
      DEVANAGARI_VOWELS,
      DEVANAGARI_MATRAS,
      "\u094D",
      "\u093C",
      new Set(["ं", "ँ"]),
    );
  }
  if (GURMUKHI_RE.test(result)) {
    result = translitAbugida(
      result,
      GURMUKHI_CONSONANTS,
      GURMUKHI_VOWELS,
      GURMUKHI_MATRAS,
      "\u0A4D",
      "\u0A3C",
      new Set(["ਂ", "ੰ"]),
    );
  }
  if (ARABIC_RE.test(result)) {
    let out = "";
    for (const ch of Array.from(result)) {
      out += ch in URDU_MAP ? URDU_MAP[ch] : ch;
    }
    result = out;
  }
  return result;
}
