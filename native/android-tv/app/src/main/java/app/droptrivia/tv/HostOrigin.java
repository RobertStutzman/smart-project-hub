package app.droptrivia.tv;

import java.net.URI;

public final class HostOrigin {
    public static final String START_URL = "https://droptrivia.app/host";

    private HostOrigin() {}

    public static boolean navigationAllowed(String target) {
        if (target == null) return false;
        try {
            URI uri = URI.create(target);
            return "https".equalsIgnoreCase(uri.getScheme())
                && "droptrivia.app".equalsIgnoreCase(uri.getHost())
                && uri.getRawUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443);
        } catch (IllegalArgumentException error) {
            return false;
        }
    }
}
