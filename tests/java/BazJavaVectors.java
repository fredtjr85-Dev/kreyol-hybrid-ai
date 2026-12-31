// BAZ Java vectors harness (269): FatimanNormalize vs kreyol_test_vectors.json
// Usage: javac -d /tmp/baz-java android-app/.../FatimanNormalize.java tests/java/BazJavaVectors.java
//        java -cp /tmp/baz-java BazJavaVectors kreyol_test_vectors.json
import com.baz.creole.FatimanNormalize;
import java.nio.file.*;
import java.util.*;
import java.util.regex.*;
public class BazJavaVectors {
  static String unescape(String s) {
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '\\' && i + 1 < s.length()) {
        char e = s.charAt(++i);
        switch (e) {
          case 'n': out.append('\n'); break;
          case 't': out.append('\t'); break;
          case 'r': out.append('\r'); break;
          case 'u': out.append((char) Integer.parseInt(s.substring(i + 1, i + 5), 16)); i += 4; break;
          default: out.append(e);
        }
      } else out.append(c);
    }
    return out.toString();
  }
  static String norm(String s) { return s.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim(); }
  public static void main(String[] args) throws Exception {
    String json = Files.readString(Path.of(args.length > 0 ? args[0] : "kreyol_test_vectors.json"));
    Pattern p = Pattern.compile("\"input\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"\\s*,\\s*\"expected\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
    Matcher m = p.matcher(json);
    int total = 0, fails = 0, leaks = 0;
    while (m.find()) {
      total++;
      String input = unescape(m.group(1)), expected = unescape(m.group(2));
      String got = FatimanNormalize.normalize(input);
      String got2 = FatimanNormalize.normalize(got);
      if (got.contains("zzpwoteksyon") || got2.contains("zzpwoteksyon")) leaks++;
      boolean ok = norm(got).equals(norm(expected)) && norm(got2).equals(norm(got))
          && !got.contains("zzpwoteksyon");
      if (!ok) { fails++; System.out.println("FAIL " + input + " -> " + got + " expected " + expected); }
    }
    System.out.println("java: " + (total - fails) + "/" + total + " pass, leaks " + leaks);
    if (fails > 0 || total == 0) System.exit(1);
  }
}
