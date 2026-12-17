package app.droptrivia.tv;

public final class HostOriginTest {
    public static void main(String[] args) {
        expect(HostOrigin.START_URL, true);
        expect("https://droptrivia.app/host?mode=practice", true);
        expect("https://droptrivia.app:443/join?code=ABCD", true);
        expect("https://droptrivia.app.other.test/host", false);
        expect("https://droptrivia.app@other.test/host", false);
        expect("https://abc@droptrivia.app/host", false);
        expect("https://droptrivia.app:8443/host", false);
        expect("http://droptrivia.app/host", false);
        expect("file:///tmp/example", false);
        expect(null, false);
        System.out.println("10 host URL checks passed");
    }
    private static void expect(String url, boolean valid) {
        if (HostOrigin.navigationAllowed(url) != valid) throw new AssertionError(url);
    }
}
