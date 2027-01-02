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
    private static final String[] TENS = {"","","ven","trant","karant","senkant","swasant","swasanndis",
        "katreven","katrevendis"};
    // MD fused compounds, NO hyphen: venteyen ventde ventuit swasannonz katrevenen
    private static final String[] STEM = {"","","vent","trann","karann","senkann","swasann","","katreven",""};
    private static final String[] UNIT_SUFFIX = {"","en","de","twa","kat","senk","sis","set","tuit","nef"};
    private static final String[] TEEN_SUFFIX = {"dis","onz","douz","trez","katoz","kenz","sez","diset","dizuit","diznef"};

    public static String intWords(long n) {
        if (n < 0) return "mwens " + intWords(-n);
        if (n < 20) return ONES[(int) n];
        if (n < 100) {
            int t = (int) (n / 10), u = (int) (n % 10);
            if (u == 0) return TENS[t];
            if (t == 7 || t == 9) return (t == 7 ? "swasann" : "katreven") + TEEN_SUFFIX[u];
            if (u == 1) return t == 8 ? "katrevenen" : (t == 2 ? "vent" : TENS[t]) + "eyen";
            return (t==2&&u==8)?"ventuit":STEM[t]+UNIT_SUFFIX[u];
        }
        if (n < 1000) {
            long h = n / 100, r = n % 100;
            String hs = h == 1 ? "san" : elide(intWords(h)) + " san";
            return r == 0 ? hs : hs + " " + intWords(r);
        }
        if (n < 1000000) {
            long k = n / 1000, r = n % 1000;
            String ks = k == 1 ? "mil" : elide(intWords(k)) + " mil";
            return r == 0 ? ks : ks + " " + intWords(r);
        }
        if (n < 1000000000L) {
            long m = n / 1000000, r = n % 1000000;
            String ms = (m == 1 ? "yon" : elide(intWords(m))) + " milyon";
            return r == 0 ? ms : ms + " " + intWords(r);
        }
        long b = n / 1000000000L, r = n % 1000000000L;
        String bs = (b == 1 ? "yon" : elide(intWords(b))) + " milya";
        return r == 0 ? bs : bs + " " + intWords(r);
    }
    // bug23 year reading: unfused tens, no elision (2026 de mil vent sis,
    // 1804 mil uit san kat, 1492 mil kat san katrevendis de).
    private static String yearWords(int y) {
        String[] tens = {"","","vent","trant","karant","senkant","swasant","swasanndis","katreven","katrevendis"};
        StringBuilder b = new StringBuilder(y < 2000 ? "mil" : ONES[y / 1000] + " mil");
        int h = (y / 100) % 10, r = y % 100;
        if (h > 0) b.append(' ').append(h == 1 ? "san" : ONES[h] + " san");
        if (r > 0) b.append(' ').append(r < 20 ? ONES[r]
            : tens[r / 10] + (r % 10 > 0 ? " " + ONES[r % 10] : ""));
        return b.toString();
    }
    private static String pair(String p) {
        if (p.equals("00")) return "zewo zewo";
        if (p.charAt(0) == '0') return "zewo " + ONES[p.charAt(1) - '0'];
        return intWords(Integer.parseInt(p));
    }

    // --- Kreyòl normalizer bug-fix layer (bugs 1-14, lexicon v1.0.0) ---
    // Parity: worker = JS offline = python = native. Vectors: kreyol_test_vectors.json
    private static String ordinalWord(int n) {
        if (n == 1) return "premye";
        String w = intWords(n);
        if (w.endsWith("kat")) return w + "riyèm";
        if (w.endsWith("nèf") || w.endsWith("nef")) return w.substring(0, w.length() - 3) + "nevyèm";
        if (w.endsWith("de") || w.endsWith("twa")) return w + "zyèm";
        if (w.endsWith("dis")) return w.substring(0, w.length() - 1) + "zyèm";
        return w.endsWith("e") ? w.substring(0, w.length() - 1) + "yèm" : w + "yèm";
    }
    private static String elide(String s) {
        return (s.endsWith("sis") || s.endsWith("uit") || s.endsWith("dis"))
            ? s.substring(0, s.length() - 1) : s;
    }
    private static String digitsWord(String s) {
        StringBuilder b = new StringBuilder();
        for (char c : s.toCharArray()) { if (b.length() > 0) b.append(' '); b.append(c == '0' ? "zewo" : intWords(c - '0')); }
        return b.toString();
    }
    private static String clockWord(int hv, int mv, String mer) {
        if (hv > 24 || mv > 59 || (hv == 24 && mv != 0)) return null;
        String period = "";
        if (mer != null && !mer.isEmpty()) {
            boolean pm = mer.toLowerCase(Locale.ROOT).startsWith("p");
            period = pm ? (hv >= 6 && hv < 12 ? " aswè" : " apremidi") : " nan maten";
            if (pm && hv < 12) hv += 12;
            if (!pm && hv == 12) hv = 0;
        } else if (hv >= 13 && hv < 24) period = hv >= 18 ? " aswè" : " apremidi";
        if (hv == 24) hv = 0;
        if (mv == 45) {
            int nh = (hv + 1) % 24;
            String base = nh == 0 ? "minwi" : nh == 12 ? "midi" : vowelUnit(nh % 12 == 0 ? 12 : nh % 12, "è");
            return base + " mwens ka" + period;
        }
        String base = hv == 0 ? "minwi" : hv == 12 ? "midi" : vowelUnit(hv % 12 == 0 ? 12 : hv % 12, "è");
        if (mv == 0) return base + period;
        if (mv == 15) return base + " eka" + period;
        if (mv == 30) return base + " edmi" + period;
        return base + " " + intWords(mv) + period;
    }
    private interface Repl { String apply(Matcher m); }
    private static String sub(String in, String regex, Repl r) {
        Matcher m = Pattern.compile(regex, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE).matcher(in);
        StringBuffer sb = new StringBuffer();
        while (m.find()) m.appendReplacement(sb, Matcher.quoteReplacement(r.apply(m)));
        m.appendTail(sb); return sb.toString();
    }
    private static String moneyWords180(String raw, String unit) {
        String s = raw.replaceAll("[ ,](?=\\d{3}\\b)", "");
        long cents = 0; String whole = s;
        Matcher dm = Pattern.compile("^(\\d+)[.,](\\d{1,2})$").matcher(s);
        if (dm.matches()) { whole = dm.group(1); cents = Long.parseLong((dm.group(2) + "00").substring(0, 2)); }
        long v = Long.parseLong(whole);
        if (v == 0 && cents > 0) return elide(intWords(cents)) + " kòb";
        String w = v == 1 ? "yon" : elide(intWords(v));
        return cents > 0 ? w + " " + unit + " ak " + (cents == 1 ? "yon" : elide(intWords(cents))) + " kòb"
                         : w + " " + unit;
    }
    private static String preFix(String text, java.util.Map<String, String> map) {
        java.util.function.Function<String, String> protect = spoken -> {
            int i = map.size();
            String id = "zzpwoteksyon" + (char) ('a' + i % 26) + (char) ('a' + i / 26);
            map.put(id, spoken); return id;
        };
        String out = text;
        // --- 1.8.0 (bug18 money/large, bug19 loanwords, bug20 markup-skip) ---
        out = out.replaceAll("[\\u00A0\\u202F\\u2009]", " ");
        out = out.replaceAll("(?m)^\\s*\\[\\^\\d+\\]:.*$", " ")
            .replaceAll("!\\[[^\\]]*\\]\\([^)]*\\)", " ")
            .replaceAll("\\[([^\\]]+)\\]\\([^)]*\\)", "$1")
            .replaceAll("\\[\\d+(?:\\s*,\\s*\\d+)*\\]", " ")
            .replaceAll("\\[\\^\\d+\\]", " ")
            .replaceAll("(?i)https?://\\S+", " ").replaceAll("(?i)\\bwww\\.\\S+", " ")
            .replaceAll("[\\w.+-]+@[\\w-]+\\.[\\w.-]+", " ")
            .replaceAll("<[^>]+>", " ")
            .replaceAll("(?m)^\\s{0,3}#{1,6}\\s+", "").replaceAll("(?m)^\\s*>\\s?", "")
            .replaceAll("(?m)^\\s*[-*+\\u2022]\\s+", "")
            .replace("|", " ").replaceAll("\\*\\*|__|~~|`", "");
        String NUM = "(\\d{1,3}(?:[ ,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
        out = sub(out, "\\$\\s*(\\d+(?:[.,]\\d+)?)\\s*([kKmM])\\b", m ->
            moneyWords180(String.valueOf(Math.round(Double.parseDouble(m.group(1).replace(",", "."))
                * (m.group(2).equalsIgnoreCase("k") ? 1000 : 1000000))), "dola"));
        out = sub(out, "\\$\\s*" + NUM, m -> moneyWords180(m.group(1), "dola"));
        out = sub(out, NUM + "\\s*\\$", m -> moneyWords180(m.group(1), "dola"));
        out = sub(out, NUM + "\\s+(dollars?|dola ameriken|USD|dola|goud|HTG)\\b", m ->
            moneyWords180(m.group(1), m.group(2).matches("(?i).*ameriken.*|USD") ? "dola ameriken"
                : m.group(2).matches("(?i)goud|HTG") ? "goud" : "dola"));
        out = sub(out, "\\bUSD\\s*" + NUM, m -> moneyWords180(m.group(1), "dola ameriken"));
        out = sub(out, "\\bHTG\\s*" + NUM, m -> moneyWords180(m.group(1), "goud"));
        out = sub(out, "€\\s*" + NUM, m -> moneyWords180(m.group(1), "ewo"));
        out = sub(out, NUM + "\\s*%", m -> {
            String s = m.group(1).replaceAll("[ ,](?=\\d{3}\\b)", "");
            Matcher dm = Pattern.compile("^(\\d+)[.,](\\d+)$").matcher(s);
            return dm.matches() ? elide(intWords(Long.parseLong(dm.group(1)))) + " pwen " + digitsWord(dm.group(2)) + " pousan"
                                : elide(intWords(Long.parseLong(s))) + " pousan";
        });
        out = sub(out, "\\b(\\d+(?:[.,]\\d+)?)\\s*k\\b", m ->
            intWords(Math.round(Double.parseDouble(m.group(1).replace(",", ".")) * 1000)));
        out = sub(out, "\\b(\\d{1,3})((?: \\d{3})+)\\s*-\\s*(\\d{1,3})((?: \\d{3})+)\\b", m ->
            intWords(Long.parseLong(m.group(1) + m.group(2).replace(" ", ""))) + " a "
            + intWords(Long.parseLong(m.group(3) + m.group(4).replace(" ", ""))));
        out = sub(out, "\\b(\\d{1,3})((?: \\d{3})+)\\b", m ->
            intWords(Long.parseLong(m.group(1) + m.group(2).replace(" ", ""))));
        out = sub(out, "\\b(\\d+),(\\d{1,2})(?!\\d)", m ->
            intWords(Long.parseLong(m.group(1))) + " vigil " + digitsWord(m.group(2)));
        String[][] BRAND = {{"Jean-Jacques Dessalines","jan jak desalin"},{"Jean Jacques Dessalines","jan jak desalin"},{"Toussaint Louverture","tousen louvèti"},{"Cap-Haïtien","kap ayisyen"},{"Cap Haitien","kap ayisyen"},{"Dessalines","desalin"},{"Jean-Jacques","jan jak"},{"Toussaint","tousen"},{"Louverture","louvèti"},{"Pétion","pesyon"},{"Petion","pesyon"},{"Christophe","kristòf"},{"Deep Earth Charcoal","dip èrt tcharkol"},{"Subterra Navy","sabtera nevi"},{"Radiant Light Amber","redyant layt anmbè"},{"Electric Conduit Gold","elektrik kondwit gold"},{"Safety Industrial White","seyfti endistriyèl wayt"},{"Mockup","mokap"},{"ON","on"},{"Juno7","jino sèt"},{"Juno 7","jino sèt"},{"HaitiLibre","ayiti lib"},
            {"AlterPresse","altè près"},{"Le Nouvelliste","nouvèlis"},{"Haitian Times","ayichyen taymz"},
            {"Radio Métropole","radyo metwopòl"},{"Faces of Haiti","feyses òf ayiti"},{"VOA","ve o a"},
            {"compas","konnpa"},{"kompa","konnpa"},{"konpa","konnpa"},{"raboday","rabòday"},
            {"WhatsApp","watsap"},{"TikTok","tiktòk"},{"MonCash","monn kach"},{"Natcash","nat kach"},
            {"Facebook","fesbouk"},{"YouTube","youtoub"},{"Grenadiers","grenadye"},
            {"Port-au-Prince","pòtoprens"},{"Cap-Haïtien","kap ayisyen"},{"Gonaïves","gonayiv"},
            {"Les Cayes","okay"},{"Saint-Marc","sen mak"},{"Petit-Goâve","tigwav"},
            {"Croix-des-Bouquets","kwadèboukè"},{"Rezo Nodwes","rezo nòdwès"},
            {"Little Haiti","litèl ayiti"},{"Port Saint Lucie","pòt sen lisi"},{"Port St. Lucie","pòt sen lisi"}};
        for (String[] pair : BRAND)
            out = out.replaceAll("(?i)(?<![A-Za-zÀ-ÿ0-9])" + Pattern.quote(pair[0]) + "(?![A-Za-zÀ-ÿ0-9])",
                                 Matcher.quoteReplacement(pair[1]));
        String[][] LOAN = {{"used car","youzd ka"},{"real estate","riyel esteyt"},{"down payment","dawn peyman"},
            {"iCloud","Ay-Klawd"},{"southeast","Sawth-Is"},{"vibe","vayb"},{"Boulevard","boulva"},{"Blvd","boulva"},
            {"credit score","kredi skò"},{"merci beaucoup","mèsi anpil"},{"por favor","pò favò"},
            {"buenos días","bwenos diyas"},{"buenos dias","bwenos diyas"},{"rendez-vous","randevou"},
            {"used","youzd"},{"job","djòb"},{"boss","bòs"},{"store","stò"},{"phone","fòn"},{"text","tèks"},
            {"call","kòl"},{"ride","rayd"},{"deal","dil"},{"closing","klozing"},{"mortgage","mògèdj"},
            {"lease","lis"},{"insurance","inchourans"},{"appointment","apwentman"},{"meeting","miting"},
            {"online","onlayn"},{"website","websayt"},{"download","dawnlod"},{"upload","aplod"},
            {"password","paswòd"},{"account","akawnt"},{"business","biznis"},{"cash","kach"},{"check","tchèk"},
            {"loan","lòn"},{"offer","ofè"},{"buyer","bayè"},{"seller","selè"},{"money","mani"},
            {"thanks","tanks"},{"please","pliz"},{"sorry","sori"},{"hello","elo"},{"gracias","grasyas"},
            {"hola","ola"},{"trabajo","trabaho"},{"bonjour","bonjou"},{"merci","mèsi"},{"voilà","vwala"},
            {"toujours","toujou"},{"déjà","deja"}};
        out = out.replaceAll("\\bUSD\\b", "dola ameriken").replaceAll("\\bHTG\\b", "goud");
        for (String[] pair : LOAN)
            out = out.replaceAll("(?i)(?<![A-Za-zÀ-ÿ])" + Pattern.quote(pair[0]) + "(?![A-Za-zÀ-ÿ])",
                                 Matcher.quoteReplacement(pair[1]));
        out = out.replaceAll("\\+509(\\d{2})(\\d{2})(\\d{2})(\\d{2})\\b", "+509 $1 $2 $3 $4");
                out = out.replaceAll("\\(\\s*#[0-9A-Fa-f]{3,8}\\s*\\)", "");
        out = sub(out, "#([0-9A-Fa-f]{3,8})\\b", m -> { StringBuilder b=new StringBuilder("hash"); for(char c: m.group(1).toCharArray()) b.append(" ").append("0123456789".indexOf(c)>=0?new String[]{"zero","one","two","three","four","five","six","seven","eight","nine"}[c-'0']:String.valueOf(Character.toUpperCase(c))); return protect.apply(b.toString()); });
        out = sub(out, "(?m)^(\\d{1,2})\\.\\s+(?=[A-ZÀ-Þ])", m -> protect.apply(ordinalWord(Integer.parseInt(m.group(1)))) + ", ");
        out = sub(out, "\\b(?:Dezyèm|Dezyem|2yèm|2|De)\\s+Wa\\s+(\\d{1,3}):(\\d{1,3})\\b", m -> protect.apply("dezyèm wa chapit " + intWords(Integer.parseInt(m.group(1))) + ", vèsè " + intWords(Integer.parseInt(m.group(2)))));
        out = sub(out, "\\b(Jan|Matye|Mak|Lik|Travay|Wom|Galat|Efez|Filip|Kolos|Ebre|Jak|Pyè|Jid|Revelasyon|Jenèz|Egzòd|Levitik|Nonb|Detewonòm|Jozwe|Jij|Rit|Samwèl|Wa|Kwonik|Ezra|Neemi|Estè|Jòb|Sòm|Pwovèb|Eklezias|Ezayi|Jeremi|Ezekyèl|Danyèl|Oze|Jowèl|Amòs|Jonas|Miche|Abakik|Sofoni|Zakari|Malachi)\\s+(\\d{1,3}):(\\d{1,3})\\b",
            m -> protect.apply(m.group(1).toLowerCase(Locale.ROOT) + " chapit " + intWords(Integer.parseInt(m.group(2))) + ", vèsè " + intWords(Integer.parseInt(m.group(3)))));
        out = sub(out, "\\b(\\d+)\\.(\\d+)\\.(\\d+)\\b",
            m -> protect.apply(digitsWord(m.group(1)) + " pwen " + digitsWord(m.group(2)) + " pwen " + digitsWord(m.group(3))));
        out = sub(out, "\\b(ZIP|kòd postal)\\s*(\\d{5})\\b",
            m -> protect.apply(m.group(1).toLowerCase(Locale.ROOT) + " " + digitsWord(m.group(2))));
        java.util.Map<String, Integer> dim = new java.util.HashMap<>();
        dim.put("janvye",31); dim.put("fevriye",29); dim.put("mas",31); dim.put("avril",30);
        dim.put("me",31); dim.put("jen",30); dim.put("jiyè",31); dim.put("out",31);
        dim.put("septanm",30); dim.put("sektanm",30); dim.put("oktòb",31); dim.put("novanm",30); dim.put("desanm",31);
        out = sub(out, "\\b(\\d{1,2})(?:ye|yèm|èm|eme|er|e)?\\s+(janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|sektanm|oktòb|novanm|desanm)(?:\\s+(\\d{4}))?\\b", m -> {
            int dv = Integer.parseInt(m.group(1)); String mo = m.group(2).toLowerCase(Locale.ROOT);
            int mx = dim.get(mo);
            if (mo.equals("fevriye") && m.group(3) != null) { int y = Integer.parseInt(m.group(3)); mx = (y % 4 == 0 && (y % 100 != 0 || y % 400 == 0)) ? 29 : 28; }
            return (dv < 1 || dv > mx) ? protect.apply(m.group(0)) : m.group(0);
        });
        out = sub(out, "\\b(\\d{1,2}):(\\d{2})\\s*([ap]\\.?m\\.?)?\\b", m -> {
            String c = clockWord(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), m.group(3));
            return c != null ? c : protect.apply(m.group(0));
        });
        out = sub(out, "(?<![\\d.])(\\d{1,2})\\s*(?:è|h)(?![\\p{L}])(?:\\s*(\\d{1,2}))?(?![\\d])", m -> {
            int h = Integer.parseInt(m.group(1)); int mn = m.group(2) == null ? 0 : Integer.parseInt(m.group(2));
            if (h > 24 || mn > 59) return protect.apply(m.group(0));
            String c = clockWord(h, mn, null);
            return c != null ? c : protect.apply(m.group(0));
        });
        java.util.function.BiFunction<Integer, Integer, String> frac = (n, d) ->
            d == 2 ? (n == 1 ? "mwatye" : intWords(n) + " mwatye")
            : d == 3 ? (n == 1 ? "yon" : intWords(n)) + " tyè"
            : d == 4 ? (n == 1 ? "yon" : intWords(n)) + " ka"
            : (n == 1 ? "yon" : intWords(n)) + " " + ordinalWord(d);
        out = sub(out, "\\b(\\d+)\\s+(\\d+)/(\\d+)\\b(?!\\s*/\\d)", m -> {
            int d = Integer.parseInt(m.group(3));
            return (d > 0 && d <= 20) ? intWords(Integer.parseInt(m.group(1))) + " e " + frac.apply(Integer.parseInt(m.group(2)), d) : m.group(0);
        });
        out = sub(out, "\\b(\\d+)/(\\d+)\\b(?!\\s*/\\d)", m -> {
            int d = Integer.parseInt(m.group(2));
            return (d > 0 && d <= 20) ? frac.apply(Integer.parseInt(m.group(1)), d)
                : (d > 20 ? intWords(Long.parseLong(m.group(1))) + " divize pa " + intWords(d) : m.group(0));
        });
        // Math operators: ×/* -> fwa, ÷ and spaced / -> divize pa, + -> plis, − and spaced -/– -> mwens, = -> egal
        out = out.replaceAll("(?<=\\d)\\s*[×*]\\s*(?=\\d)", " fwa ")
            .replaceAll("\\s*×\\s*", " fwa ")
            .replaceAll("\\s*÷\\s*", " divize pa ")
            .replaceAll("(?<=\\d)\\s+/\\s+(?=\\d)", " divize pa ")
            .replaceAll("(?<=\\d)\\s*\\+\\s*(?=\\d)", " plis ")
            .replaceAll("(?<=\\d)\\s*\\u2212\\s*(?=\\d)", " mwens ")
            .replaceAll("(?<=\\d)\\s+[-\\u2013]\\s+(?=\\d)", " mwens ")
            .replaceAll("\\s*=\\s*", " egal ");
        out = sub(out, "\\b(\\d+)\\.(\\d+)\\s+(an|èdtan|òm|èktar)\\b",
            m -> intWords(Integer.parseInt(m.group(1))) + " pwen " + digitsWord(m.group(2)) + " " + m.group(3).toLowerCase(Locale.ROOT));
        out = sub(out, "[$€]\\s*0\\.(\\d{1,2})\\b",
            m -> elide(intWords(Integer.parseInt((m.group(1) + "00").substring(0, 2)))) + " kòb");
        out = sub(out, "€\\s*(\\d[\\d,]*(?:\\.\\d+)?)", m -> {
            double v = Double.parseDouble(m.group(1).replace(",", ""));
            return (v == 1 ? "yon" : elide(intWords((long) v))) + " ewo";
        });
        out = sub(out, "(?<![\\d\\w])[-\\u2212]\\s*(\\d[\\d,]*(?:\\.\\d+)?)",
            m -> "mwens " + intWords((long) Double.parseDouble(m.group(1).replace(",", ""))));
        out = sub(out, "(?<![\\d-])(1\\d{3}|2\\d{3})\\s*-\\s*(1\\d{3}|2\\d{3})(?![\\d-])",
            m -> yearWords(Integer.parseInt(m.group(1))) + " a " + yearWords(Integer.parseInt(m.group(2)))); // bug23 year range
        out = sub(out, "(?<![\\d-])\\b(\\d{1,4})\\s*-\\s*(\\d{1,4})\\b(?!\\s*-\\s*\\d)",
            m -> intWords(Integer.parseInt(m.group(1))) + " a " + intWords(Integer.parseInt(m.group(2))));
        out = out.replaceAll("\\bMme\\.?(?=\\s|$)", "madanm").replaceAll("\\bM\\.(?=\\s|$)", "mesye");
        // --- bug23: initials/acronyms + years (historic names in BRAND) ---
        // Known initials expand first, then letter-spell, never read as a
        // word. RRH = BRH garble -> BRH expansion + BRH letters. ESPN/FL
        // letter-spell. Headline guard counted before expansion.
        java.util.List<String> b23words = new java.util.ArrayList<>();
        Matcher b23wm = Pattern.compile("[A-Za-zÀ-ÿ]+").matcher(out);
        while (b23wm.find()) b23words.add(b23wm.group());
        long b23caps = b23words.stream().filter(w -> w.matches("[A-Z]{2,}")).count();
        boolean b23headline = b23caps >= 3 && (double) b23caps / Math.max(b23words.size(), 1) > 0.7;
        java.util.Map<String, String> INITIALS = new java.util.HashMap<>();
        INITIALS.put("IPN", "enstiti pedagojik nasyonal, i pe èn");
        INITIALS.put("CEP", "konsèy elektoral pwovizwa, se e pe");
        INITIALS.put("BRH", "bank repiblik dayiti, be èr ach");
        INITIALS.put("RRH", "bank repiblik dayiti, be èr ach");
        INITIALS.put("PNH", "polis nasyonal dayiti, pe èn ach");
        INITIALS.put("ESPN", "i ès pi èn"); INITIALS.put("FL", "èf èl");
        INITIALS.put("BAZ", "baz"); INITIALS.put("OK", "oke"); INITIALS.put("TV", "te ve");
        INITIALS.put("USA", "etazini"); INITIALS.put("ONU", "onu");
        INITIALS.put("CAD", "dola kanadyen"); INITIALS.put("EUR", "ewo"); INITIALS.put("BRL", "reyal");
        out = sub(out, "(?<![A-Za-zÀ-ÿ0-9])(?:[A-Za-z]\\.){1,4}[A-Za-z]\\.(?![A-Za-zÀ-ÿ0-9])",
            m -> INITIALS.getOrDefault(m.group().replace(".", "").toUpperCase(Locale.ROOT), m.group()));
        out = sub(out, "(?<![A-Za-zÀ-ÿ0-9])(IPN|CEP|BRH|RRH|PNH|ESPN|FL|BAZ|OK|TV|USA|ONU|CAD|EUR|BRL)(?![A-Za-zÀ-ÿ0-9])",
            m -> INITIALS.get(m.group().toUpperCase(Locale.ROOT)));
        // Years 1000-2999 unfused/no elision; quantity context keeps
        // counting form; money/percent consumed, invalid dates protected.
        out = sub(out, "(?<![\\d.,-])(1\\d{3}|2\\d{3})(?![\\d.,-])(?!\\s+(?:moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè|an|èdtan|òm|èktar|dola|goud|ewo|eur|cad|brl|pousan)\\b)",
            m -> yearWords(Integer.parseInt(m.group())));
        // Unknown all-caps 2-5 letters: French-style letter names; existing
        // lexicon + common words preserved. Case-SENSITIVE patterns here
        // (sub() is case-insensitive, would match lowercase words).
        String[] LETTER = {"a","be","se","de","e","èf","je","ach","i","ji","ka","èl","èm","èn","o","pe","ki","èr","ès","te","u","ve","doub ve","iks","i grèk","zèd"};
        java.util.Set<String> KEEP_CAPS = new java.util.HashSet<>(java.util.Arrays.asList(
            "ON AI UTC GMT EST EDT AM PM KM KG CM MIN SEC ZIP WIFI EMAIL FAQ AYITI HAITI RADIO POLIS MOUN FANM GASON DEMEN MATEN ASWE ANPIL POUKI BYEN FASIL NOUVO GRAN PITI TOUT KOTE PEYI LETA VIL NON WI LA LE DE AN AK POU SOU NAN KI SE PA GEN MWEN OU LI NOU YO SA TA TE AP FIN SOT VIN ALE RETE DI FE WE MACHE WOUT KAY LIV TAB MAS AVRIL ME JEN OUT LENDI MADI JEDI SAMDI NEWS LIVE FREE BEST SALE OPEN JUNO THE AND FOR WITH FROM THIS THAT YOUR YOU ARE NOT BUT ALL CAN WAS ONE OUR DAY HAS HIS HOW MAN NEW NOW OLD SEE TWO WAY WHO DID ITS LET PUT SAY SHE TOO USE LES DES UNE EST DANS POUR AVEC SUR PAR PLUS NOUS VOUS ILS ELLE DIRE VOIR VENIR ALLER TENIR AIMER VIVRE LIRE JOUER VILLE PAYS JOUR NUIT HOMME FEMME ECOLE TEMPS MONDE VIE MORT AMOUR PAIX TERRE CIEL LUNE EAU FEU AIR VENT PLUIE NEIGE FROID CHAUD GRAND PETIT BEAU JOLI BON JEUNE VIEUX AUTRE MEME TRES PEU TROP BIEN MAL VITE FORT FAIBLE PLEIN VIDE HAUT BAS LONG COURT LARGE CHER RICHE TRISTE LEKOL PALE MANJE BWE DORMI LEVE CHITA KANPE KOURI JWENN PRAN BAY METE WETE RIVE PATI ANTRE SOTI MONTE TONBE VOYE MANDE TANDE GADE KOUTE SONJE BLIYE PANSE KWE VLE KAPAB DWE SEL LOT MENM CHAK GWO TI KOUT WO BA CHO DOUS PWOP SAL NEF VEN SAN MIL DIS ONZ DOUZ TREZ KATOZ KENZ SEZ SI UI EN TWA KAT SENK SIS SET UIT OKAP OKAY BIB PASTE JEZI KRIS SEN GOL BALON EKIP MATCH JWE LAJAN KOB DOLA GOUD PRI VANN ACHTE PEYE YON ARETE".split(" ")));
        Matcher b23m = Pattern.compile(b23headline
            ? "(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,}(?![A-Za-zÀ-ÿ0-9])"
            : "(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,5}(?![A-Za-zÀ-ÿ0-9])").matcher(out);
        StringBuffer b23sb = new StringBuffer();
        while (b23m.find()) {
            String w = b23m.group(), r;
            if (KEEP_CAPS.contains(w)) r = w;
            else if (b23headline) r = w.toLowerCase(Locale.ROOT);
            else { StringBuilder lb = new StringBuilder();
                   for (char c : w.toCharArray()) { if (lb.length() > 0) lb.append(' '); lb.append(LETTER[c - 'A']); }
                   r = lb.toString(); }
            b23m.appendReplacement(b23sb, Matcher.quoteReplacement(r));
        }
        b23m.appendTail(b23sb); out = b23sb.toString();
        return out;
    }

    public static String normalize(String raw) {
        if (raw == null) return "";
        String out = Normalizer.normalize(raw, Normalizer.Form.NFC)
            .replaceAll("(?is)<think>.*?</think>", " ")
            .replaceAll("(?s)```.*?```", " men kòd la anba a. ")
            .replaceAll("!\\[[^\\]]*\\]\\([^)]*\\)", " ")
            .replaceAll("\\[([^\\]]+)\\]\\([^)]*\\)", "$1")
            .replaceAll("\\[\\d+(?:\\s*,\\s*\\d+)*\\]", " ")
            .replaceAll("\\[\\^\\d+\\]", " ")
            .replaceAll("https?://\\S+", " ")
            .replaceAll("[\\w.+-]+@[\\w-]+\\.[\\w.-]+", " ")
            .replaceAll("[\\u200B-\\u200D\\uFEFF]", "")
            .replaceAll("[\\u00A0\\u202F]", " ")
            .replaceAll("[‘’ʼ]", "'")
            .replace("œ", "oe").replace("Œ", "oe").replace("æ", "ae").replace("Æ", "ae");
        out = out.replaceAll("(?i)\\bU\\.S\\.A\\.?\\b", "etazini")
                 .replaceAll("(?i)\\bDr\\.", "doktè").replaceAll("(?i)\\bMr\\.", "misye")
                 .replaceAll("(?i)\\bMrs\\.", "madanm").replaceAll("(?i)\\betc\\.", "ak lòt ankò")
                 .replaceAll("(?i)\\bB[.\\-\\s]?A[.\\-\\s]?Z\\b", "baz");
        java.util.Map<String, String> preMap = new java.util.LinkedHashMap<>();
        out = preFix(out, preMap);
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
        // Unicode-letter lookahead: never eat the è of ordinal 2èm (-> dezèm
        // via ordinal rule below); \b alone fails since è is non-\w in Java.
        Matcher ck = Pattern.compile("\\b(\\d{1,2})\\s*(?:(?:è|h)(?![\\p{L}])|:)(?:\\s*(\\d{2}))?\\b").matcher(out);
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
        out = replaceMoney(out, "\\bHTG\\s*(\\d[\\d,]*(?:\\.\\d+)?)", "goud");
        out = out.replaceAll("(?i)\\bHTG\\b", "goud");
        // Vowel-initial units: 2 an -> dezan (fused age), but "de zan" already
        // written as words stays two words (plural) — never merged here.
        Matcher vu = Pattern.compile("\\b(\\d+)\\s+(an|èdtan|òm|èktar)\\b", Pattern.CASE_INSENSITIVE).matcher(out);
        sb = new StringBuffer();
        while (vu.find()) vu.appendReplacement(sb, Matcher.quoteReplacement(
            vowelUnit(Integer.parseInt(vu.group(1)), vu.group(2).toLowerCase(Locale.ROOT))));
        vu.appendTail(sb); out = sb.toString();
        // Ordinals incl. Frenchified suffixes (bug 5) + percent elision (bug 8)
        out = sub(out, "\\b(\\d+)\\s*(?:ye|yèm|èm|eme|er|e)\\b",
            m -> ordinalWord(Integer.parseInt(m.group(1))));
        out = sub(out, "(\\d[\\d,]*(?:\\.\\d+)?)\\s*%", m -> {
            String rawN = m.group(1).replace(",", "");
            if (rawN.contains(".")) {
                String[] pp = rawN.split("\\.");
                return elide(intWords(Long.parseLong(pp[0]))) + " pwen " + digitsWord(pp[1]) + " pousan";
            }
            return elide(intWords(Long.parseLong(rawN))) + " pousan";
        });
        out = sub(out, "\\b(\\d[\\d,]*)\\s+(moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè)\\b",
            m -> { long v = Long.parseLong(m.group(1).replace(",", ""));
                   return (v == 1 ? "yon" : elide(intWords(v))) + " " + m.group(2).toLowerCase(Locale.ROOT); });
        // US phone 3-3-4 digit-by-digit (parity JS/Python)
        out = sub(out, "(?<!\\d)(\\d{3})[-. ](\\d{3})[-. ](\\d{4})(?!\\d)",
            m -> digitsWord(m.group(1)) + ", " + digitsWord(m.group(2)) + ", " + digitsWord(m.group(3)));
        // Standalone decimal 21.5 -> venteyen pwen senk
        out = sub(out, "\\b(\\d+)\\.(\\d+)\\b",
            m -> intWords(Long.parseLong(m.group(1))) + " pwen " + digitsWord(m.group(2)));
        // Remaining integers
        Matcher num = Pattern.compile("\\b\\d[\\d,]*\\b").matcher(out);
        sb = new StringBuffer();
        while (num.find()) num.appendReplacement(sb, Matcher.quoteReplacement(
            intWords(Long.parseLong(num.group().replace(",", "")))));
        num.appendTail(sb); out = sb.toString();
        // P0.6: Preserve foreign/proper nouns from Kreyòl hard-g (ge/gi -> gue/gui) distortion
        String[] _pn = {"Wyclef Jean","Jean-Jacques Dessalines","Toussaint Louverture","Nemours Jean-Baptiste",
            "Jacques Roumain","Dany Laferrière","Edwidge Danticat","Alix Didier Fils-Aimé",
            "Scotiabank Arena","ClipperVision","Toronto Raptors","LA Clippers","New Jersey",
            "Los Angeles","San Francisco","Fort Lauderdale","Coral Gables","West Palm Beach",
            "Georges","Geraldine","Genevieve","Giselle","Gilbert","Geoffrey","Gideon",
            "Google","Gemini","ChatGPT","YouTube","Facebook","Cloudflare","OpenRouter","Microsoft","Netflix","Spotify","WhatsApp"};
        java.util.LinkedHashMap<String, String> _pnMap = new java.util.LinkedHashMap<>();
        for (int _i = 0; _i < _pn.length; _i++) {
            String _ph = "zzpn" + _i + "zz";
            Matcher _pm = Pattern.compile("(?i)\\b" + Pattern.quote(_pn[_i]) + "\\b").matcher(out);
            if (_pm.find()) { _pnMap.put(_ph, _pm.group()); out = _pm.replaceAll(_ph); }
        }
        // Hard g before front vowels: ge/gi/gè... -> gue/gui/guè (TTS only)
        out = out.replaceAll("([gG])(?=[eèéêiyEÈÉÊIY])", "$1u");
        for (java.util.Map.Entry<String, String> _e : _pnMap.entrySet())
            out = out.replace(_e.getKey(), _e.getValue());
        out = fuseHyphenCompounds(out) // MD fused, never hyphen-preserved
                 .replaceAll("([a-zA-Zà-ÿÀ-Ÿ])-([a-zA-Zà-ÿÀ-Ÿ])", "$1 $2")
                 .replace("\u0001", "-")
                 .replaceAll("&", " ak ").replaceAll("\\+", " plis ").replaceAll("=", " egal ")
                 .replaceAll("[^a-zA-Zà-ÿÀ-Ÿ0-9.,!?\\s'-]", " ")
                 .replaceAll("\\s+([.,!?])", "$1").replaceAll("([.,!?]){2,}", "$1")
                 .replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
        // Restore preFix-protected spans (bugs 6/10/12: invalid clock/date,
        // scripture ref, version) after cleanup so their literal digits
        // survive; placeholder ids must never leak into spoken output.
        for (java.util.Map.Entry<String, String> e : preMap.entrySet())
            out = out.replace(e.getKey(), e.getValue().toLowerCase(Locale.ROOT));
        out = out.replaceAll("\\bventeyen\\b","vanteyen").replaceAll("\\bventde\\b","vantde")
            .replaceAll("\\bventtwa\\b","vanttwa").replaceAll("\\bventkat\\b","vantkat")
            .replaceAll("\\bventsenk\\b","vantsenk").replaceAll("\\bventsis\\b","vantsis")
            .replaceAll("\\bventset\\b","vantset").replaceAll("\\bventuit\\b","vantuit")
            .replaceAll("\\bventnef\\b","vantnef");
        if (out.contains("zzpwoteksyon"))
            out = out.replaceAll("zzpwoteksyon[a-z]{2}", " ").replaceAll("\\s+", " ").trim();
        return out;
    }
    private static String fuseHyphenCompounds(String in) {
        java.util.Map<String, String> sufMap = new java.util.HashMap<>();
        sufMap.put("sèt","set"); sufMap.put("nèf","nef"); sufMap.put("trèz","trez");
        sufMap.put("katòz","katoz"); sufMap.put("sèz","sez"); sufMap.put("disèt","diset");
        sufMap.put("diznèf","diznef"); sufMap.put("uit","tuit");
        return sub(in, "\\b(venn|vent|trant|trann|karant|karann|senkant|senkann|swasann|swasant|katreven)-(en|de|twa|kat|senk|sis|sèt|set|uit|tuit|nèf|nef|dis|onz|douz|trèz|trez|katòz|katoz|kenz|sèz|sez|disèt|diset|dizuit|diznèf|diznef)\\b", m -> {
            String stem = m.group(1).toLowerCase(Locale.ROOT);
            String suf = sufMap.getOrDefault(m.group(2).toLowerCase(Locale.ROOT), m.group(2).toLowerCase(Locale.ROOT));
            if (stem.equals("vent") || stem.equals("venn")) return suf.equals("en")?"venteyen":(suf.equals("tuit")||suf.equals("uit"))?"ventuit":"vent"+suf;
            if (stem.equals("swasant")) return suf.equals("en") ? "swasanteyen" : "swasann" + suf;
            if (!suf.equals("en")) {
                if (stem.equals("trant")) stem = "trann";
                else if (stem.equals("karant")) stem = "karann";
                else if (stem.equals("senkant")) stem = "senkann";
            }
            if (suf.equals("en") && !stem.equals("katreven")) return stem + "eyen";
            return stem + suf;
        });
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
        if (lastOne == 9) return spoken.replaceAll("(nèf|nef)$", "$1").replaceAll("f$", "v") + unit;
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
