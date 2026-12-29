package com.baz.creole;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.*;

/**
 * Native subset of web/sdk/fatiman-onnx.js normalizeForOfflineTTS().
 * The WebView path still runs the full JS normalizer before the bridge;
 * this covers the system-TTS path and is idempotent on JS-normalized text:
 * hard-g (ge/gi -> gue/gui, g as in "guys"), de zan kept as two words
 * (plural), dezan/katran kept fused, +509 phone pairs, clock eka/edmi,
 * currency, integer words, lowercase (accented capitals have no tokens).
 */
public final class FatimanNormalize {
    private static final String[] ONES = {"zewo","en","de","twa","kat","senk","sis","sèt","uit","nèf",
        "dis","onz","douz","trèz","katòz","kenz","sèz","disèt","dizuit","diznèf"};
    private static final String[] TENS = {"","","ven","trant","karant","senkant","swasant","swasann dis",
        "katreven","katreven dis"};

    public static String intWords(long n) {
        if (n < 0) return "mwens " + intWords(-n);
        if (n < 20) return ONES[(int) n];
        if (n < 100) {
            int t = (int) (n / 10), u = (int) (n % 10);
            if (t == 7 || t == 9) return TENS[t] + (u == 0 ? "" : " " + ONES[10 + u]);
            return TENS[t] + (u == 0 ? "" : (u == 1 && t != 8 ? " e en" : " " + ONES[u]));
        }
        if (n < 1000) {
            long h = n / 100, r = n % 100;
            String hs = h == 1 ? "san" : intWords(h) + " san";
            return r == 0 ? hs : hs + " " + intWords(r);
        }
        if (n < 1000000) {
            long k = n / 1000, r = n % 1000;
            String ks = k == 1 ? "mil" : intWords(k) + " mil";
            return r == 0 ? ks : ks + " " + intWords(r);
        }
        long m = n / 1000000, r = n % 1000000;
        String ms = (m == 1 ? "yon" : intWords(m)) + " milyon";
        return r == 0 ? ms : ms + " " + intWords(r);
    }
    private static String pair(String p) {
        if (p.equals("00")) return "zewo zewo";
        if (p.charAt(0) == '0') return "zewo " + ONES[p.charAt(1) - '0'];
        return intWords(Integer.parseInt(p));
    }

    public static String normalize(String raw) {
        if (raw == null) return "";
        String out = Normalizer.normalize(raw, Normalizer.Form.NFC)
            .replaceAll("(?is)<think>.*?</think>", " ")
            .replaceAll("(?s)```.*?```", " men kòd la anba a. ")
            .replaceAll("\\[([^\\]]+)\\]\\([^)]+\\)", "$1")
            .replaceAll("https?://\\S+", " lyen an ")
            .replaceAll("[\\w.+-]+@[\\w-]+\\.[\\w.-]+", " imèl la ")
            .replaceAll("[\\u200B-\\u200D\\uFEFF]", "")
            .replaceAll("[\\u00A0\\u202F]", " ")
            .replaceAll("[‘’ʼ]", "'")
            .replace("œ", "oe").replace("Œ", "oe").replace("æ", "ae").replace("Æ", "ae");
        out = out.replaceAll("(?i)\\bU\\.S\\.A\\.?\\b", "etazini")
                 .replaceAll("(?i)\\bDr\\.", "doktè").replaceAll("(?i)\\bMr\\.", "misye")
                 .replaceAll("(?i)\\bMrs\\.", "madanm").replaceAll("(?i)\\betc\\.", "ak lòt ankò")
                 .replaceAll("\\bUSD\\b", "dola ameriken").replaceAll("\\bHTG\\b", "goud")
                 .replaceAll("(?i)\\bB[.\\-\\s]?A[.\\-\\s]?Z\\b", "baz");
        // Haitian phone: +509 XX XX XX XX spoken in pairs
        Matcher ph = Pattern.compile("(?<!\\d)(\\+?509[\\s.-]?)?\\b([2345]\\d)[\\s.-]?(\\d{2})[\\s.-]?(\\d{2})[\\s.-]?(\\d{2})\\b(?!\\d)").matcher(out);
        StringBuffer sb = new StringBuffer();
        while (ph.find()) {
            String rep = (ph.group(1) != null ? "plis senk san nèf, " : "")
                + pair(ph.group(2)) + ", " + pair(ph.group(3)) + ", " + pair(ph.group(4)) + ", " + pair(ph.group(5));
            ph.appendReplacement(sb, Matcher.quoteReplacement(rep));
        }
        ph.appendTail(sb); out = sb.toString();
        // Clock: 7:15 -> sètè eka ; 7:30 -> sètè edmi (JS vowel-unit fusion for è)
        Matcher ck = Pattern.compile("\\b(\\d{1,2})\\s*(?:è|h|:)(?:\\s*(\\d{2}))?\\b").matcher(out);
        sb = new StringBuffer();
        while (ck.find()) {
            int hr = Integer.parseInt(ck.group(1));
            String hs = hr == 0 ? "minwi" : hr == 12 ? "midi" : vowelUnit(hr, "è");
            String rep = hs;
            if (ck.group(2) != null) {
                int mv = Integer.parseInt(ck.group(2));
                if (mv == 15) rep = hs + " eka";
                else if (mv == 30) rep = hs + " edmi";
                else if (mv != 0) rep = hs + " " + intWords(mv);
            }
            ck.appendReplacement(sb, Matcher.quoteReplacement(rep));
        }
        ck.appendTail(sb); out = sb.toString();
        // Currency $ / HTG
        out = replaceMoney(out, "\\$\\s*(\\d[\\d,]*(?:\\.\\d+)?)", "dola");
        out = replaceMoney(out, "\\bG\\s*(\\d[\\d,]*(?:\\.\\d+)?)", "goud");
        // Vowel-initial units: 2 an -> dezan (fused age), but "de zan" already
        // written as words stays two words (plural) — never merged here.
        Matcher vu = Pattern.compile("\\b(\\d+)\\s+(an|èdtan|òm|èktar)\\b", Pattern.CASE_INSENSITIVE).matcher(out);
        sb = new StringBuffer();
        while (vu.find()) vu.appendReplacement(sb, Matcher.quoteReplacement(
            vowelUnit(Integer.parseInt(vu.group(1)), vu.group(2).toLowerCase(Locale.ROOT))));
        vu.appendTail(sb); out = sb.toString();
        // Remaining integers
        Matcher num = Pattern.compile("\\b\\d[\\d,]*\\b").matcher(out);
        sb = new StringBuffer();
        while (num.find()) num.appendReplacement(sb, Matcher.quoteReplacement(
            intWords(Long.parseLong(num.group().replace(",", "")))));
        num.appendTail(sb); out = sb.toString();
        // Hard g before front vowels: ge/gi/gè... -> gue/gui/guè (TTS only)
        out = out.replaceAll("([gG])(?=[eèéêiyEÈÉÊIY])", "$1u");
        out = out.replaceAll("([a-zA-Zà-ÿÀ-Ÿ])-([a-zA-Zà-ÿÀ-Ÿ])", "$1 $2")
                 .replaceAll("&", " ak ").replaceAll("\\+", " plis ").replaceAll("=", " egal ")
                 .replaceAll("[^a-zA-Zà-ÿÀ-Ÿ0-9.,!?\\s']", " ")
                 .replaceAll("\\s+([.,!?])", "$1").replaceAll("([.,!?]){2,}", "$1")
                 .replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
        return out;
    }
    static String vowelUnit(int n, String unit) {
        if (n == 1) return (unit.equals("è") || unit.equals("èdtan")) ? "in" + unit : "enn" + unit;
        String spoken = intWords(n);
        int lastOne = n % 10, lastTwo = n % 100;
        if (lastOne == 1 && lastTwo != 11) return spoken.replaceAll("en$", "in") + unit;
        if ((lastOne == 2 || lastOne == 3 || lastOne == 6) && lastTwo != 12 && lastTwo != 13 && lastTwo != 16
                || lastTwo == 10 || lastTwo == 70 || lastTwo == 90) {
            spoken = spoken.replaceAll("(sis|dis)$", "$1");
            if (spoken.endsWith("sis") || spoken.endsWith("dis")) spoken = spoken.substring(0, spoken.length() - 1);
            return spoken + "z" + unit; // de+an -> dezan, twa+an -> twazan
        }
        if (lastOne == 4 && lastTwo != 14) return spoken + "r" + unit; // kat+an -> katran
        if (lastOne == 9) return spoken.replaceAll("nèf$", "nèv") + unit;
        return spoken + unit;
    }
    private static String replaceMoney(String out, String regex, String unit) {
        Matcher m = Pattern.compile(regex).matcher(out);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String raw = m.group(1).replace(",", "");
            String rep;
            if (raw.contains(".")) {
                String[] p = raw.split("\\.");
                long w = p[0].isEmpty() ? 0 : Long.parseLong(p[0]);
                int f = Integer.parseInt((p[1] + "00").substring(0, 2));
                rep = (w == 1 ? "yon" : intWords(w)) + " " + unit
                    + (f > 0 ? " ak " + (f == 1 ? "yon" : intWords(f)) + " kòb" : "");
            } else {
                long v = Long.parseLong(raw);
                rep = (v == 1 ? "yon" : intWords(v)) + " " + unit;
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(rep));
        }
        m.appendTail(sb);
        return sb.toString();
    }
}
